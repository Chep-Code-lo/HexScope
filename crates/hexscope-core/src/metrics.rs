use crate::{
    Error, Result,
    analysis::CHUNK,
    file::Source,
    jobs::{Control, Output},
};
use md5::Md5;
use serde_json::json;
use sha1::Sha1;
use sha2::{Digest, Sha256, Sha512};
pub fn shannon(freq: &[u64], n: u64) -> f64 {
    if n == 0 {
        return 0.0;
    }
    freq.iter()
        .filter(|&&v| v != 0)
        .map(|&v| {
            let p = v as f64 / n as f64;
            -p * p.log2()
        })
        .sum()
}
pub fn hashes(src: &dyn Source, c: &Control) -> Result<Output> {
    let (mut md, mut sha, mut a, mut b) = (Md5::new(), Sha1::new(), Sha256::new(), Sha512::new());
    let mut counts = [0; 256];
    let mut data = vec![0; CHUNK];
    let mut at = 0;
    while at < src.size() {
        c.tick(at, src.size())?;
        let n = (src.size() - at).min(CHUNK as u64) as usize;
        let part = &mut data[..n];
        src.fill(at, part)?;
        md.update(&*part);
        sha.update(&*part);
        a.update(&*part);
        b.update(&*part);
        for &x in part.iter() {
            counts[x as usize] += 1
        }
        at += n as u64
    }
    Ok(Output {
        summary: json!({"MD5":format!("{:x}",md.finalize()),"SHA-1":format!("{:x}",sha.finalize()),"SHA-256":format!("{:x}",a.finalize()),"SHA-512":format!("{:x}",b.finalize()),"Entropy":shannon(&counts,src.size())}),
        histogram: counts.to_vec(),
        ..Default::default()
    })
}
pub fn entropy(
    src: &dyn Source,
    c: &Control,
    start: u64,
    end: u64,
    block: usize,
) -> Result<Output> {
    if start >= end || end > src.size() || ![256, 1024, 4096, 16384, 65536].contains(&block) {
        return Err(Error::InvalidRange);
    }
    let len = end - start;
    let bins = len.div_ceil(block as u64).div_ceil(512);
    let mut at = start;
    let (mut total, mut low, mut high, mut sum, mut samples) = (0., 8f64, 0f64, 0., 0u64);
    let mut rows = vec![];
    let mut all = [0; 256];
    let mut data = vec![0; CHUNK];
    let mut anchor = at;
    let mut count = 0;
    while at < end {
        c.tick(at - start, len)?;
        let n = (end - at).min(CHUNK as u64) as usize;
        src.fill(at, &mut data[..n])?;
        for part in data[..n].chunks(block) {
            let mut freq = [0; 256];
            for &b in part {
                freq[b as usize] += 1;
                all[b as usize] += 1
            }
            let value = shannon(&freq, part.len() as u64);
            low = low.min(value);
            high = high.max(value);
            total += value;
            sum += value;
            samples += 1;
            count += 1;
            at += part.len() as u64;
            if count == bins || at == end {
                rows.push(json!({"offset":anchor.to_string(),"end":at.to_string(),"value":sum/count as f64}));
                anchor = at;
                sum = 0.;
                count = 0
            }
        }
    }
    Ok(Output {
        summary: json!({"Entropy":shannon(&all,len),"Average":total/samples as f64,"Minimum":low,"Maximum":high,"Blocks":samples.to_string(),"Block":block,"Start":start.to_string(),"End":end.to_string()}),
        histogram: all.to_vec(),
        rows,
        incomplete: false,
    })
}
/// Navigate the retained ranges in file order, independently of the visible table page.
pub fn adjacent_change(out: &Output, at: u64, forward: bool) -> Result<Option<(usize, String)>> {
    let mut first = None;
    let mut last = None;
    let mut previous = None;
    for (index, row) in out.rows.iter().enumerate() {
        if row["kind"] == "Equal" {
            continue;
        }
        let offset = crate::offset(row["offset"].as_str().ok_or(Error::InvalidRange)?)?;
        let item = (index, offset);
        first.get_or_insert(item);
        last = Some(item);
        if forward && offset > at {
            return Ok(Some((index, offset.to_string())));
        }
        if offset < at {
            previous = Some(item);
        }
    }
    let selected = if forward { first } else { previous.or(last) };
    Ok(selected.map(|(i, offset)| (i, offset.to_string())))
}

pub fn diff(a: &dyn Source, b: &dyn Source, c: &Control, limit: usize) -> Result<Output> {
    let common = a.size().min(b.size());
    let mut x = vec![0; CHUNK];
    let mut y = vec![0; CHUNK];
    let mut at = 0;
    let mut start = 0;
    let mut equal = true;
    let mut changed = 0u64;
    let mut out = Output::default();
    let mut range = |from: u64, to: u64, kind: &str| {
        if to > from {
            if out.rows.len() < limit {
                out.rows.push(json!({"offset":from.to_string(),"end":to.to_string(),"length":(to-from).to_string(),"kind":kind}))
            } else {
                out.incomplete = true
            }
        }
    };
    while at < common {
        c.tick(at, common)?;
        let n = (common - at).min(CHUNK as u64) as usize;
        a.fill(at, &mut x[..n])?;
        b.fill(at, &mut y[..n])?;
        for i in 0..n {
            let same = x[i] == y[i];
            if same != equal {
                range(start, at, if equal { "Equal" } else { "Changed" });
                start = at;
                equal = same
            }
            if !same {
                changed += 1
            }
            at += 1
        }
    }
    range(start, common, if equal { "Equal" } else { "Changed" });
    range(
        common,
        a.size().max(b.size()),
        if a.size() < b.size() {
            "Added"
        } else {
            "Removed"
        },
    );
    out.summary = json!({"Equal":(common-changed).to_string(),"Changed":changed.to_string(),"Added":b.size().saturating_sub(a.size()).to_string(),"Removed":a.size().saturating_sub(b.size()).to_string()});
    Ok(out)
}
