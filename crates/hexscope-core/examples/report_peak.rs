//! Isolated export probe. scripts/report-peak.ps1 samples the process at its two barriers.
use hexscope_core::{
    Error, Result,
    file::{Document, Source},
    jobs::Jobs,
    report, strings,
};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::{
    io::{self, BufWriter, Write},
    sync::Arc,
    time::{Duration, Instant},
};

fn barrier(message: &str) -> Result<()> {
    println!("{message}");
    io::stdout().flush()?;
    let mut line = String::new();
    if io::stdin().read_line(&mut line)? == 0 {
        return Err(Error::Cancelled);
    }
    Ok(())
}

fn main() -> Result<()> {
    let args: Vec<_> = std::env::args().skip(1).collect();
    if args == ["--check-format"] {
        let data = json!({
            "file":"Tiếng Việt & <tên>", "size":"9007199254740993",
            "metadata":{"format":"Binary","modified":"2026-12-27T00:00:00Z"},
            "strings":{
                "summary":{"Encoding":"UTF-8"},"histogram":[0, 2, 3, 4, 5, 6, 7],
                "incomplete":true, "rows":[
                    {"value":"=SUM(1,2)\n","bytes":"19","offset":"0"},
                    {"value":"<chú thích> & \"Unicode\"","bytes":"26","offset":"20"}
                ]
            },
            "sections":[],"warnings":["Test"],"incomplete":["strings"]
        });
        for format in ["json", "csv", "txt", "html", "pdf"] {
            let bytes = report::render(&data, format, "strings")?;
            println!("{format} {} {:x}", bytes.len(), Sha256::digest(&bytes));
        }
        return Ok(());
    }
    let [size, format] = &args[..] else {
        return Err(Error::InvalidRange);
    };
    let (rows, notes, width) = match size.as_str() {
        "small" => (16, 4, 128),
        "medium" => (1024, 256, 1024),
        "large" => (10000, 2000, 4096),
        _ => return Err(Error::InvalidRange),
    };
    let dir = tempfile::tempdir_in(".")?;
    let source = dir.path().join("Dữ liệu.bin");
    {
        let mut input = BufWriter::new(std::fs::File::create(&source)?);
        for i in 0..rows {
            writeln!(input, "Mẫu {i:05} · {}", "abc&<12345".repeat(9))?;
        }
        input.flush()?;
    }
    let d = Arc::new(Document::open(&source)?);
    let jobs = Jobs::new(1)?;
    let source = d.clone();
    let job = jobs.start(d.info.id.clone(), "strings".into(), None, move |control| {
        strings::strings(
            &*source,
            control,
            &json!({"encoding":"UTF-8","max":104}),
            10000,
        )
    })?;
    let start = Instant::now();
    while jobs.output(&job.id).is_err() {
        if start.elapsed() > Duration::from_secs(10) {
            return Err(Error::Timeout);
        }
        std::thread::sleep(Duration::from_millis(1));
    }
    assert_eq!(jobs.output(&job.id)?.rows.len(), rows);
    let mut body = String::from("=1+1, <ghi chú> & \"báo cáo\"\n");
    body.push_str(&"a".repeat(width - body.len()));
    let notes = (0..notes)
        .map(|i| {
            json!({
                "id":i.to_string(),"offset":i.to_string(),"length":"1","body":body,"color":"#123456"
            })
        })
        .collect();
    let (fields, ids) = if format == "csv" {
        (vec!["notes".to_owned()], vec![])
    } else {
        (vec!["strings".to_owned(), "notes".to_owned()], vec![job.id])
    };
    let dest = dir.path().join(format!("report.{format}"));
    barrier("ready")?;
    let started = Instant::now();
    {
        let data = report::prepare(&d, &fields, &jobs, &ids, notes)?;
        data.save_to(&dest, format, "notes", || d.check())?;
    }
    let ms = started.elapsed().as_secs_f64() * 1000.;
    let bytes = dest.metadata()?.len();
    barrier(&json!({"ms":ms,"bytes":bytes,"strings":rows}).to_string())?;
    Ok(())
}
