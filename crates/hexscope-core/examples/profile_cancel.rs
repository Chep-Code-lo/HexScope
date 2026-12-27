//! Exercise cancellation arriving between provider completion and publication.
//! All data is generated in memory. No input file or WebView is involved.
use hexscope_core::{
    Error, Result,
    jobs::{Jobs, Output},
};
use std::{
    sync::mpsc,
    time::{Duration, Instant},
};

const WAIT: Duration = Duration::from_secs(5);

fn peak_poll_us(jobs: &Jobs, rows: usize) -> Result<f64> {
    let (sent, ready) = mpsc::sync_channel(1);
    let (release, wait) = mpsc::sync_channel(1);
    let job = jobs.start("doc".into(), "strings".into(), None, move |_| {
        let result = Output {
            rows: (0..rows).map(|_| "x".repeat(192).into()).collect(),
            ..Output::default()
        };
        sent.send(()).map_err(|_| Error::Cancelled)?;
        wait.recv_timeout(WAIT).map_err(|_| Error::Timeout)?;
        Ok(result)
    })?;
    ready.recv_timeout(WAIT).map_err(|_| Error::Timeout)?;
    jobs.cancel(&job.id);
    release.send(()).map_err(|_| Error::Cancelled)?;
    let mut peak = Duration::ZERO;
    let deadline = Instant::now() + WAIT;
    loop {
        let entry = Instant::now();
        let status = jobs.poll(&job.id)?;
        peak = peak.max(entry.elapsed());
        if status.status == "Cancelled" {
            break;
        }
        if entry > deadline {
            return Err(Error::Timeout);
        }
        assert_eq!(status.status, "Running");
        std::thread::yield_now();
    }
    assert!(jobs.output(&job.id).is_err());
    Ok(peak.as_secs_f64() * 1e6)
}

fn main() -> Result<()> {
    let jobs = Jobs::new(1)?;
    let short = jobs.start("doc".into(), "hash".into(), None, |_| Ok(Output::default()))?;
    let deadline = Instant::now() + WAIT;
    while jobs.poll(&short.id)?.status != "Completed" {
        if Instant::now() > deadline {
            return Err(Error::Timeout);
        }
        std::thread::yield_now();
    }
    jobs.clear();
    assert!(matches!(jobs.poll(&short.id), Err(Error::Cancelled)));
    println!("rows,n,median_peak_poll_us,p95_peak_poll_us,max_peak_poll_us");
    for rows in [0, 10_000] {
        for _ in 0..5 {
            peak_poll_us(&jobs, rows)?;
        }
        let mut times = (0..100)
            .map(|_| peak_poll_us(&jobs, rows))
            .collect::<Result<Vec<_>>>()?;
        times.sort_by(f64::total_cmp);
        println!(
            "{rows},100,{:.3},{:.3},{:.3}",
            (times[49] + times[50]) / 2.,
            times[94],
            times[99]
        );
    }
    Ok(())
}
