//! Export local metadata and checksums without starting the desktop shell.
use hexscope_core::{file::Document, jobs::Jobs, metrics, report};
use std::{path::PathBuf, sync::Arc, time::Duration};
fn main() -> Result<(), Box<dyn std::error::Error>> {
    let mut args = std::env::args_os().skip(1);
    let input = PathBuf::from(args.next().ok_or("missing input")?);
    let output = PathBuf::from(args.next().ok_or("missing destination")?);
    let format = output
        .extension()
        .and_then(|v| v.to_str())
        .ok_or("expected .pdf, .json or .html")?;
    let d = Arc::new(Document::open(&input)?);
    let source = d.clone();
    let jobs = Jobs::new(1)?;
    let job = jobs.start(d.info.id.clone(), "hash".into(), None, move |c| {
        metrics::hashes(source.as_ref(), c)
    })?;
    loop {
        let status = jobs.poll(&job.id)?;
        match status.status.as_str() {
            "Completed" => break,
            "Queued" | "Running" => std::thread::sleep(Duration::from_millis(20)),
            _ => return Err(status.error.unwrap_or(status.status).into()),
        }
    }
    let data = report::collect(
        &d,
        &["metadata".into(), "hash".into()],
        &jobs,
        &[job.id],
        vec![],
    )?;
    let bytes = report::render(&data, format, "")?;
    report::save(&output, &bytes)?;
    Ok(())
}
