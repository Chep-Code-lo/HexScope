use crate::{
    Error, Result,
    file::{Document, Source},
    jobs::Jobs,
    now,
};
use serde_json::{Value, json};
use std::{fs::OpenOptions, io::Write, path::Path};
pub fn collect(
    d: &Document,
    fields: &[String],
    jobs: &Jobs,
    ids: &[String],
    notes: Vec<Value>,
) -> Result<Value> {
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
        report[&j.kind] = json!({"durationMs":j.duration,"summary":out.summary,"rows":out.rows,"histogram":out.histogram,"incomplete":out.incomplete});
    }
    for k in ["hash", "strings", "entropy", "yara", "diff", "asm"] {
        if has(k) && report[k].is_null() && !partial.iter().any(|v| v == k) {
            partial.push(k.into())
        }
    }
    report["incomplete"] = json!(partial);
    d.check()?;
    Ok(report)
}
fn cell(v: &Value) -> String {
    match v {
        Value::String(s) => s.clone(),
        Value::Null => String::new(),
        v => v.to_string(),
    }
}
fn safe(v: String) -> String {
    if v.trim_start()
        .starts_with(['=', '+', '-', '@', '＝', '＋', '－', '＠'])
        || v.starts_with(['\t', '\r', '\n'])
    {
        format!("'{v}")
    } else {
        v
    }
}
/// Shared, human-readable sections for the two print formats.
pub(crate) fn printable(report: &Value) -> Result<Vec<(String, String)>> {
    let mut sections = vec![];
    let mut identity = String::new();
    let line =
        |k: &str, v: &Value| format!("{k:<18}  {}\n", cell(v).replace(char::is_control, " "));
    for (key, value) in report.as_object().ok_or(Error::InvalidRange)? {
        if !value.is_array() && !value.is_object() {
            identity.push_str(&line(key, value));
            continue;
        }
        let mut text = String::new();
        if let Some(obj) = value.as_object() {
            for (k, v) in obj {
                if k == "summary" {
                    if let Some(summary) = v.as_object() {
                        for (name, entry) in summary {
                            text.push_str(&line(name, entry));
                        }
                    }
                } else if !matches!(k.as_str(), "histogram" | "rows") {
                    text.push_str(&line(k, v));
                }
            }
        }
        if let Some(rows) = value.as_array().or_else(|| value["rows"].as_array()) {
            for row in rows {
                if let Some(object) = row.as_object() {
                    let cells = object
                        .iter()
                        .filter(|(_, v)| !v.is_null())
                        .map(|(k, v)| format!("{k}  {}", cell(v).replace(char::is_control, " ")))
                        .collect::<Vec<_>>();
                    text.push_str(&cells.join("   |   "));
                } else {
                    text.push_str(&cell(row));
                }
                text.push('\n');
            }
        }
        if let Some(hist) = value["histogram"].as_array().filter(|h| !h.is_empty()) {
            text.push_str("\nByte frequency (nonzero counts)\n");
            let counts = hist
                .iter()
                .enumerate()
                .filter(|(_, v)| v.as_u64().is_some_and(|v| v > 0))
                .map(|(i, v)| format!("{i:02X} = {v}"))
                .collect::<Vec<_>>();
            for row in counts.chunks(5) {
                text.push_str(&row.join("    "));
                text.push('\n');
            }
        }
        if text.is_empty() {
            text.push_str("None");
        }
        sections.push((key.to_uppercase(), text));
    }
    sections.insert(0, ("FILE IDENTIFICATION".into(), identity));
    Ok(sections)
}
pub fn render(report: &Value, format: &str, table: &str) -> Result<Vec<u8>> {
    let mut bytes = vec![];
    match format {
        "pdf" => bytes = crate::pdf::render(report)?,
        "json" => serde_json::to_writer_pretty(&mut bytes, report)?,
        "html" => {
            let escape = |s: String| {
                s.replace('&', "&amp;")
                    .replace('<', "&lt;")
                    .replace('>', "&gt;")
                    .replace('"', "&quot;")
                    .replace('\'', "&#39;")
            };
            let text = printable(report)?
                .into_iter()
                .map(|(key, body)| {
                    format!(
                        "<section><h2>{}</h2><pre>{}</pre></section>",
                        escape(key),
                        escape(body)
                    )
                })
                .collect::<String>();
            write!(
                bytes,
                "<!doctype html><html lang=en><meta charset=utf-8><meta http-equiv=Content-Security-Policy content=\"default-src 'none';style-src 'unsafe-inline'\"><title>HexScope report</title><style>body{{margin:3em auto;max-width:980px;color:#192539;font:15px system-ui}}pre{{white-space:pre-wrap;overflow-wrap:anywhere;line-height:1.55}}h1,h2{{color:#235792}}h2{{font-size:15px;border-bottom:1px solid #becde1;padding:8px 0;break-after:avoid}}</style><h1>HexScope · Analysis report</h1>{text}</html>"
            )?
        }
        "csv" | "txt" => {
            let data = &report[table];
            let rows = data
                .as_array()
                .or_else(|| data["rows"].as_array())
                .ok_or(Error::InvalidRange)?;
            if format == "txt" {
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
                w.write_record(&keys).map_err(err)?;
                for row in rows {
                    w.write_record(keys.iter().map(|k| safe(cell(&row[*k]))))
                        .map_err(err)?
                }
                w.flush()?
            }
        }
        _ => return Err(Error::UnsupportedFormat(format.into())),
    }
    if bytes.len() > 32 * 1024 * 1024 {
        return Err(Error::Limit("32 MiB report".into()));
    }
    Ok(bytes)
}
pub fn save(path: &Path, bytes: &[u8]) -> Result<()> {
    // Never follow an existing path, even if the save dialog allowed overwrite.
    let mut f = OpenOptions::new().create_new(true).write(true).open(path)?;
    f.write_all(bytes)?;
    f.sync_all()?;
    Ok(())
}
