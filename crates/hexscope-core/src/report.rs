use crate::{
    Error, Result,
    file::{Document, Source},
    jobs::{Jobs, Output},
    now,
};
use serde::{Serialize, Serializer, ser::SerializeMap};
use serde_json::{Value, json};
use std::{
    borrow::Cow,
    collections::HashMap,
    fs::File,
    io::{self, BufWriter, Write},
    path::Path,
    sync::Arc,
};
const MAX_REPORT: usize = 32 * 1024 * 1024;
const BUFFER: usize = 64 * 1024;

struct Limited<W, F> {
    sink: W,
    check: F,
    written: usize,
    next_check: usize,
    failure: Option<Error>,
}
impl<W: Write, F: FnMut() -> Result<()>> Write for Limited<W, F> {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        if self.failure.is_some() {
            return Err(io::ErrorKind::Other.into());
        }
        if buf.len() > MAX_REPORT - self.written {
            self.failure = Some(Error::Limit("32 MiB report".into()));
            return Err(io::ErrorKind::FileTooLarge.into());
        }
        if self.written >= self.next_check {
            if let Err(e) = (self.check)() {
                self.failure = Some(e);
                return Err(io::ErrorKind::Other.into());
            }
            self.next_check = self.written + BUFFER * 4;
        }
        let n = match self.sink.write(&buf[..buf.len().min(BUFFER)]) {
            Ok(n) if n != 0 || buf.is_empty() => n,
            Err(e) if e.kind() == io::ErrorKind::Interrupted => return Err(e),
            result => {
                let err = result.err().unwrap_or(io::ErrorKind::WriteZero.into());
                let kind = err.kind();
                self.failure = Some(Error::Io(err));
                return Err(kind.into());
            }
        };
        self.written += n;
        Ok(n)
    }
    fn flush(&mut self) -> io::Result<()> {
        self.sink.flush()
    }
}

pub(crate) type Results = HashMap<String, Arc<Output>>;

/// Keep large job tables shared with the bounded result cache while exporting.
/// The small JSON envelope preserves the format's field order and redaction.
pub struct PreparedReport {
    data: Value,
    outputs: Results,
}

pub fn collect(
    d: &Document,
    fields: &[String],
    jobs: &Jobs,
    ids: &[String],
    notes: Vec<Value>,
) -> Result<Value> {
    Ok(prepare(d, fields, jobs, ids, notes)?.into_value())
}

pub fn prepare(
    d: &Document,
    fields: &[String],
    jobs: &Jobs,
    ids: &[String],
    notes: Vec<Value>,
) -> Result<PreparedReport> {
    d.check()?;
    if ids.len() > 16 || fields.len() > 32 {
        return Err(Error::InvalidRange);
    }
    let has = |v: &str| fields.iter().any(|s| s == v);
    let mut report = json!({"application":"HexScope","version":env!("CARGO_PKG_VERSION"),"timestamp":now(),"file":d.info.name,"size":d.info.size,"warnings":[],"incomplete":[]});
    if has("metadata") {
        let mut m = serde_json::to_value(&d.info)?;
        if let Some(obj) = m.as_object_mut() {
            for key in ["id", "key", "changed"] {
                obj.remove(key);
            }
            if !has("path") {
                obj.remove("path");
            }
        }
        report["metadata"] = m
    }
    if has("notes") {
        report["notes"] = Value::Array(notes)
    }
    let mut parsed = crate::formats::parse(d)?;
    for key in [
        "arch",
        "bits",
        "endian",
        "entry",
        "format",
        "warnings",
        "headers",
        "sections",
        "imports",
        "exports",
        "resources",
    ] {
        if has(key)
            || has("metadata") && matches!(key, "arch" | "bits" | "endian" | "entry" | "format")
            || key == "warnings"
        {
            report[key] = parsed[key].take()
        }
    }
    let mut partial = vec![];
    let mut outputs = Results::new();
    for id in ids {
        let j = jobs.poll(id)?;
        if j.doc != d.info.id {
            return Err(Error::PermissionDenied);
        }
        if !has(&j.kind) {
            continue;
        }
        if j.status != "Completed" {
            partial.push(j.kind);
            continue;
        }
        let out = jobs.output(id)?;
        if out.incomplete {
            partial.push(j.kind.clone())
        }
        report[&j.kind] = json!({"durationMs":j.duration,"summary":out.summary,"rows":[],"histogram":out.histogram,"incomplete":out.incomplete});
        outputs.insert(j.kind, out);
    }
    for k in ["hash", "strings", "entropy", "yara", "diff", "asm"] {
        if has(k) && report[k].is_null() && !partial.iter().any(|v| v == k) {
            partial.push(k.into())
        }
    }
    report["incomplete"] = json!(partial);
    d.check()?;
    Ok(PreparedReport {
        data: report,
        outputs,
    })
}

impl PreparedReport {
    /// Compatibility for callers that explicitly request a complete JSON tree.
    fn into_value(mut self) -> Value {
        for (name, output) in self.outputs {
            self.data[&name]["rows"] = Value::Array(output.rows.clone());
        }
        self.data
    }

    /// Check both live sources during long writes and again after fsync, before publishing.
    pub fn save_to(
        self,
        path: &Path,
        format: &str,
        table: &str,
        mut check: impl FnMut() -> Result<()>,
    ) -> Result<()> {
        check()?;
        let mut file = staging_file(path)?;
        {
            let mut sink = BufWriter::with_capacity(BUFFER, file.as_file_mut());
            encode(
                &self.data,
                &self.outputs,
                format,
                table,
                &mut sink,
                &mut check,
            )?;
            sink.flush()?;
        }
        publish(file, path, check)
    }
}

// Serialize borrowed row slices in the original "rows" position, even if the
// host enables serde_json's preserve_order feature via dependency unification.
enum JsonObject<'a> {
    Report(&'a Value, &'a Results),
    Job(&'a Value, &'a [Value]),
}
impl Serialize for JsonObject<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        let value = match self {
            Self::Report(v, _) | Self::Job(v, _) => v,
        };
        let Some(fields) = value.as_object() else {
            return value.serialize(serializer);
        };
        let mut map = serializer.serialize_map(Some(fields.len()))?;
        for (key, v) in fields {
            match self {
                Self::Report(_, outputs) => {
                    if let Some(out) = outputs.get(key) {
                        map.serialize_entry(key, &Self::Job(v, &out.rows))?
                    } else {
                        map.serialize_entry(key, v)?
                    }
                }
                Self::Job(_, rows) if key == "rows" => map.serialize_entry(key, rows)?,
                _ => map.serialize_entry(key, v)?,
            }
        }
        map.end()
    }
}
fn cell(v: &Value) -> Cow<'_, str> {
    match v {
        Value::String(s) => Cow::Borrowed(s),
        Value::Null => Cow::Borrowed(""),
        v => Cow::Owned(v.to_string()),
    }
}
fn safe(v: Cow<'_, str>) -> Cow<'_, str> {
    if v.trim_start()
        .starts_with(['=', '+', '-', '@', '＝', '＋', '－', '＠'])
        || v.starts_with(['\t', '\r', '\n'])
    {
        Cow::Owned(format!("'{v}"))
    } else {
        v
    }
}
fn rows<'a>(data: &'a Value, outputs: &'a Results, table: &str) -> Option<&'a [Value]> {
    outputs
        .get(table)
        .map(|out| out.rows.as_slice())
        .or_else(|| {
            data.as_array()
                .or_else(|| data["rows"].as_array())
                .map(Vec::as_slice)
        })
}

pub(crate) enum Part<'a> {
    Heading(&'a str),
    Body(&'a str),
    End,
}

/// HTML and PDF share a layout, but neither needs to own the entire printable text.
pub(crate) fn printable(
    report: &Value,
    outputs: &Results,
    mut emit: impl FnMut(Part<'_>) -> Result<()>,
) -> Result<()> {
    let fields = report.as_object().ok_or(Error::InvalidRange)?;
    let line =
        |k: &str, v: &Value| format!("{k:<18}  {}\n", cell(v).replace(char::is_control, " "));
    emit(Part::Heading("FILE IDENTIFICATION"))?;
    for (key, value) in fields {
        if !value.is_array() && !value.is_object() {
            emit(Part::Body(&line(key, value)))?;
        }
    }
    emit(Part::End)?;
    for (key, value) in fields {
        if !value.is_array() && !value.is_object() {
            continue;
        }
        emit(Part::Heading(&key.to_uppercase()))?;
        let mut empty = true;
        let mut body = |text: &str| {
            empty = false;
            emit(Part::Body(text))
        };
        if let Some(obj) = value.as_object() {
            for (k, v) in obj {
                if k == "summary" {
                    if let Some(summary) = v.as_object() {
                        for (name, entry) in summary {
                            body(&line(name, entry))?;
                        }
                    }
                } else if !matches!(k.as_str(), "histogram" | "rows") {
                    body(&line(k, v))?;
                }
            }
        }
        if let Some(rows) = rows(value, outputs, key) {
            let mut text = String::new();
            for row in rows {
                text.clear();
                if let Some(object) = row.as_object() {
                    for (k, v) in object.iter().filter(|(_, v)| !v.is_null()) {
                        if !text.is_empty() {
                            text.push_str("   |   ");
                        }
                        text.push_str(k);
                        text.push_str("  ");
                        let v = cell(v);
                        if v.contains(char::is_control) {
                            text.extend(v.chars().map(|ch| if ch.is_control() { ' ' } else { ch }));
                        } else {
                            text.push_str(&v);
                        }
                    }
                } else {
                    text.push_str(&cell(row));
                }
                text.push('\n');
                body(&text)?;
            }
        }
        if let Some(hist) = value["histogram"].as_array().filter(|h| !h.is_empty()) {
            body("\nByte frequency (nonzero counts)\n")?;
            let counts = hist
                .iter()
                .enumerate()
                .filter(|(_, v)| v.as_u64().is_some_and(|v| v > 0))
                .map(|(i, v)| format!("{i:02X} = {v}"))
                .collect::<Vec<_>>();
            for row in counts.chunks(5) {
                body(&format!("{}\n", row.join("    ")))?;
            }
        }
        if empty {
            emit(Part::Body("None"))?;
        }
        emit(Part::End)?;
    }
    Ok(())
}
pub fn render(report: &Value, format: &str, table: &str) -> Result<Vec<u8>> {
    if format == "pdf" {
        let bytes = crate::pdf::render(report, &Results::new(), &mut || Ok(()))?;
        if bytes.len() > MAX_REPORT {
            return Err(Error::Limit("32 MiB report".into()));
        }
        return Ok(bytes);
    }
    let mut bytes = Vec::new();
    encode(
        report,
        &Results::new(),
        format,
        table,
        &mut bytes,
        || Ok(()),
    )?;
    Ok(bytes)
}
fn encode(
    report: &Value,
    outputs: &Results,
    format: &str,
    table: &str,
    sink: impl Write,
    check: impl FnMut() -> Result<()>,
) -> Result<()> {
    let mut writer = Limited {
        sink,
        check,
        written: 0,
        next_check: 0,
        failure: None,
    };
    let result = write_report(report, outputs, format, table, &mut writer);
    match writer.failure {
        Some(error) => Err(error),
        None => result,
    }
}
fn write_report(
    report: &Value,
    outputs: &Results,
    format: &str,
    table: &str,
    mut bytes: &mut Limited<impl Write, impl FnMut() -> Result<()>>,
) -> Result<()> {
    match format {
        "pdf" => {
            let pdf = crate::pdf::render(report, outputs, &mut bytes.check)?;
            bytes.write_all(&pdf)?;
        }
        "json" => serde_json::to_writer_pretty(&mut bytes, &JsonObject::Report(report, outputs))?,
        "html" => {
            write!(
                bytes,
                "<!doctype html><html lang=en><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none';style-src 'unsafe-inline'\"><title>HexScope report</title><style>body{{margin:3em auto;max-width:980px;color:#192539;font:15px system-ui}}pre{{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55}}h1,h2{{color:#235792}}h2{{font-size:15px;border-bottom:1px solid #becde1;padding:8px 0;break-after:avoid}}</style><h1>HexScope · Analysis report</h1>"
            )?;
            printable(report, outputs, |part| {
                match part {
                    Part::Heading(key) => {
                        bytes.write_all(b"<section><h2>")?;
                        escape(bytes, key)?;
                        bytes.write_all(b"</h2><pre>")?;
                    }
                    Part::Body(text) => escape(bytes, text)?,
                    Part::End => bytes.write_all(b"</pre></section>")?,
                }
                Ok(())
            })?;
            bytes.write_all(b"</html>")?;
        }
        "csv" | "txt" => {
            let data = &report[table];
            let rows = rows(data, outputs, table).ok_or(Error::InvalidRange)?;
            let incomplete = data["incomplete"].as_bool() == Some(true);
            if format == "txt" {
                if incomplete {
                    writeln!(bytes, "[HexScope: incomplete results]")?;
                }
                for row in rows {
                    writeln!(bytes, "{}", cell(&row["value"]))?
                }
            } else {
                let mut w = csv::Writer::from_writer(&mut bytes);
                let mut keys = vec![];
                for row in rows {
                    if let Some(o) = row.as_object() {
                        for k in o.keys() {
                            if !keys.contains(&k) {
                                keys.push(k)
                            }
                        }
                    }
                }
                let err = |e: csv::Error| Error::Internal(e.to_string());
                w.write_record(
                    keys.iter()
                        .map(|k| k.as_str())
                        .chain(incomplete.then_some("HexScope_incomplete")),
                )
                .map_err(err)?;
                for row in rows {
                    for key in &keys {
                        w.write_field(safe(cell(&row[*key])).as_bytes())
                            .map_err(err)?;
                    }
                    if incomplete {
                        w.write_field("true").map_err(err)?;
                    }
                    w.write_record(None::<&[u8]>).map_err(err)?
                }
                w.flush()?
            }
        }
        _ => return Err(Error::UnsupportedFormat(format.into())),
    }
    Ok(())
}
fn escape(out: &mut impl Write, text: &str) -> io::Result<()> {
    let mut start = 0;
    for (i, c) in text.bytes().enumerate() {
        let escaped = match c {
            b'&' => "&amp;",
            b'<' => "&lt;",
            b'>' => "&gt;",
            b'"' => "&quot;",
            b'\'' => "&#39;",
            _ => continue,
        };
        out.write_all(&text.as_bytes()[start..i])?;
        out.write_all(escaped.as_bytes())?;
        start = i + 1;
    }
    out.write_all(&text.as_bytes()[start..])
}
pub fn save(path: &Path, bytes: &[u8]) -> Result<()> {
    stage(path, |file| file.write_all(bytes))
}
fn stage(path: &Path, write: impl FnOnce(&mut File) -> io::Result<()>) -> Result<()> {
    let mut staged = staging_file(path)?;
    write(staged.as_file_mut())?;
    publish(staged, path, || Ok(()))
}
fn staging_file(path: &Path) -> Result<tempfile::NamedTempFile> {
    // Publish only after a successful flush. No replacement even if another
    // process creates a file at the selected path while we write.
    let dir = path
        .parent()
        .filter(|p| !p.as_os_str().is_empty())
        .unwrap_or_else(|| Path::new("."));
    Ok(tempfile::NamedTempFile::new_in(dir)?)
}
fn publish(
    staged: tempfile::NamedTempFile,
    path: &Path,
    check: impl FnOnce() -> Result<()>,
) -> Result<()> {
    staged.as_file().sync_all()?;
    check()?;
    staged.persist_noclobber(path).map_err(|e| e.error)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::{
        fs,
        time::{Duration, Instant},
    };

    fn shared_example(rows: usize) -> PreparedReport {
        let output = Output {
            rows: vec![
                json!({"value":"=1+1, <Tiếng Việt> & \"x\"\n", "offset":"9007199254740993"});
                rows
            ],
            incomplete: true,
            ..Default::default()
        };
        PreparedReport {
            data: json!({
                "file": "Mẫu.bin", "incomplete": ["strings"],
                "strings":{"rows":[],"summary":{"Encoding":"UTF-8"},"histogram":[0,1],"incomplete":true}
            }),
            outputs: Results::from([("strings".into(), Arc::new(output))]),
        }
    }

    #[test]
    fn shared_rows_preserve_unicode_completeness_and_exact_encoding() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let expected = shared_example(3).into_value();
        for format in ["html", "json", "txt", "csv", "pdf"] {
            let path = dir.path().join(format!("Kết quả.{format}"));
            shared_example(3).save_to(&path, format, "strings", || Ok(()))?;
            let actual = fs::read(&path)?;
            assert_eq!(actual, render(&expected, format, "strings")?);
            match format {
                "json" => assert_eq!(actual, serde_json::to_vec_pretty(&expected)?),
                "html" => {
                    let html = String::from_utf8_lossy(&actual);
                    assert_eq!(
                        html.matches("&lt;Tiếng Việt&gt; &amp; &quot;x&quot;")
                            .count(),
                        3
                    );
                    assert!(html.contains("01 = 1\n"));
                    assert!(html.contains("<h2>INCOMPLETE</h2><pre>strings\n</pre>"));
                }
                "csv" => {
                    let mut reader = csv::Reader::from_reader(actual.as_slice());
                    let rows: Vec<HashMap<String, String>> = reader
                        .deserialize()
                        .collect::<std::result::Result<_, _>>()
                        .unwrap();
                    assert_eq!(rows.len(), 3);
                    assert_eq!(rows[0]["value"], "'=1+1, <Tiếng Việt> & \"x\"\n");
                    assert_eq!(rows[0]["HexScope_incomplete"], "true");
                }
                "txt" => assert!(actual.starts_with(b"[HexScope: incomplete results]\n")),
                _ => assert!(actual.starts_with(b"%PDF-")),
            }
        }
        Ok(())
    }

    #[test]
    fn prepared_report_shares_the_real_output_and_redacts_paths() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let source = dir.path().join("Mẫu.txt");
        fs::write(&source, "Tiếng Việt\0Hello\0")?;
        let doc = Arc::new(Document::open(&source)?);
        let jobs = Jobs::new(1)?;
        let input = doc.clone();
        let job = jobs.start(doc.info.id.clone(), "strings".into(), None, move |c| {
            crate::strings::strings(&*input, c, &json!({"encoding":"UTF-8"}), 1)
        })?;
        let start = Instant::now();
        while jobs.output(&job.id).is_err() {
            assert!(start.elapsed() < Duration::from_secs(5));
            std::thread::sleep(Duration::from_millis(1));
        }
        let fields = ["metadata".into(), "strings".into(), "hash".into()];
        let prepared = prepare(&doc, &fields, &jobs, std::slice::from_ref(&job.id), vec![])?;
        assert!(Arc::ptr_eq(
            &prepared.outputs["strings"],
            &jobs.output(&job.id)?
        ));
        let dest = dir.path().join("result.json");
        prepared.save_to(&dest, "json", "", || doc.check())?;
        let data: Value = serde_json::from_slice(&fs::read(&dest)?)?;
        assert!(data["metadata"].get("path").is_none());
        assert!(data["metadata"].get("id").is_none());
        assert_eq!(data["strings"]["rows"][0]["value"], "Tiếng Việt");
        assert_eq!(data["incomplete"], json!(["strings", "hash"]));
        assert!(data["strings"]["incomplete"].as_bool().unwrap());
        Ok(())
    }

    #[test]
    fn cancelled_or_closed_exports_do_not_publish() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let source = dir.path().join("source");
        fs::write(&source, "benign")?;
        for format in ["json", "html", "csv", "txt", "pdf"] {
            let doc = Document::open(&source)?;
            let dest = dir.path().join(format!("cancelled.{format}"));
            let mut checks = 0;
            let result = shared_example(10000).save_to(&dest, format, "strings", || {
                checks += 1;
                if checks == 3 {
                    doc.close();
                }
                doc.check()
            });
            assert!(
                matches!(result, Err(Error::Cancelled)),
                "{format}: {result:?}"
            );
            assert!(!dest.exists());
            assert_eq!(dir.path().read_dir()?.count(), 1);
        }
        let closed = dir.path().join("closed.json");
        let mut checks = 0;
        let result = shared_example(1).save_to(&closed, "json", "", || {
            checks += 1;
            if checks == 3 {
                Err(Error::FileChanged)
            } else {
                Ok(())
            }
        });
        assert!(matches!(result, Err(Error::FileChanged)));
        assert!(!closed.exists());
        Ok(())
    }

    #[test]
    fn size_limit_and_destination_collision_leave_old_bytes_intact() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let dest = dir.path().join("existing.txt");
        fs::write(&dest, b"old")?;
        assert!(
            shared_example(4)
                .save_to(&dest, "txt", "strings", || Ok(()))
                .is_err()
        );
        let body = "a".repeat(4095);
        let mut output = Output {
            rows: vec![json!({"value":body}); MAX_REPORT / 4096],
            ..Default::default()
        };
        let mut bytes = io::sink();
        let mut limited = Limited {
            sink: &mut bytes,
            check: || Ok(()),
            written: 0,
            next_check: 0,
            failure: None,
        };
        let block = [0_u8; BUFFER];
        for _ in 0..MAX_REPORT / BUFFER {
            limited.write_all(&block)?;
        }
        assert_eq!(limited.written, MAX_REPORT);
        assert!(limited.write_all(b"x").is_err());
        assert!(matches!(limited.failure, Some(Error::Limit(_))));
        output.rows.push(json!({"value":"one more"}));
        let oversized = PreparedReport {
            data: json!({"strings":{"rows":[]}}),
            outputs: Results::from([("strings".into(), Arc::new(output))]),
        };
        let result = oversized.save_to(&dest, "txt", "strings", || Ok(()));
        assert!(matches!(result, Err(Error::Limit(_))));
        assert_eq!(fs::read(&dest)?, b"old");
        assert_eq!(dir.path().read_dir()?.count(), 1);
        Ok(())
    }

    #[test]
    fn io_failure_is_not_misreported_as_a_serialization_failure() {
        struct Full;
        impl Write for Full {
            fn write(&mut self, _: &[u8]) -> io::Result<usize> {
                Err(io::ErrorKind::StorageFull.into())
            }
            fn flush(&mut self) -> io::Result<()> {
                Ok(())
            }
        }
        let data = shared_example(10);
        for format in ["json", "html", "csv", "txt"] {
            let result = encode(
                &data.data,
                &data.outputs,
                format,
                "strings",
                Full,
                || Ok(()),
            );
            assert!(matches!(result,Err(Error::Io(e)) if e.kind()==io::ErrorKind::StorageFull));
        }
    }

    #[test]
    fn output_created_during_final_check_wins_without_replacement() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let dest = dir.path().join("late.json");
        let mut count = 0;
        let outcome = shared_example(1).save_to(&dest, "json", "", || {
            count += 1;
            if count == 3 {
                fs::write(&dest, b"external")?;
            }
            Ok(())
        });
        assert!(matches!(outcome, Err(Error::Io(e)) if e.kind() == io::ErrorKind::AlreadyExists));
        assert_eq!(fs::read(&dest)?, b"external");
        assert_eq!(dir.path().read_dir()?.count(), 1);
        Ok(())
    }

    #[test]
    fn oversized_pdf_is_rejected_before_publication() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let dest = dir.path().join("large.pdf");
        let report = PreparedReport {
            data: json!({"notes":vec!["X".repeat(4096); 550]}),
            outputs: Results::new(),
        };
        assert!(matches!(
            report.save_to(&dest, "pdf", "", || Ok(())),
            Err(Error::Limit(_))
        ));
        assert_eq!(dir.path().read_dir()?.count(), 0);
        Ok(())
    }
    #[test]
    fn failed_write_never_publishes_partial_report() -> Result<()> {
        let dir = tempfile::tempdir()?;
        let path = dir.path().join("kết quả.json");
        let result = stage(&path, |file| {
            file.write_all(b"partial")?;
            Err(io::ErrorKind::StorageFull.into())
        });
        assert!(matches!(result,Err(Error::Io(e)) if e.kind()==io::ErrorKind::StorageFull));
        assert_eq!(dir.path().read_dir()?.count(), 0);
        save(&path, b"original")?;
        assert!(save(&path, b"replace").is_err());
        assert_eq!(std::fs::read(&path)?, b"original");
        assert_eq!(dir.path().read_dir()?.count(), 1);
        Ok(())
    }
    #[test]
    fn partial_tables_are_identified_and_safe() -> Result<()> {
        let report = json!({"strings":{"incomplete":true,"rows":[{"value":"=1+1"}]}});
        assert_eq!(
            render(&report, "csv", "strings")?,
            b"value,HexScope_incomplete\n'=1+1,true\n"
        );
        assert!(render(&report, "txt", "strings")?.starts_with(b"[HexScope: incomplete"));
        Ok(())
    }
    #[test]
    fn html_escaping_stops_at_byte_limit() {
        let report = json!({"strings":[{"value":"&".repeat(MAX_REPORT/5+1)}]});
        assert!(matches!(render(&report, "html", ""), Err(Error::Limit(_))));
    }
}
