use crate::{Result, file::Source, offset};
use serde_json::{Value, json};
/// Split only file-backed, declared PE alignment slack verified to be zero.
/// Unexplained gaps remain unclassified and overlapping regions stay separate.
pub fn regions(d: &dyn Source, meta: &Value, sections: &[Value]) -> Result<Vec<Value>> {
    let mut regions = vec![];
    let pe = meta["format"].as_str().is_some_and(|s| s.starts_with("PE"));
    if let Some(headers) = meta["headers"].as_array() {
        let end = if pe {
            headers
                .iter()
                .find(|v| v["field"] == "SizeOfHeaders")
                .and_then(|v| v["value"].as_str())
                .and_then(|v| u64::from_str_radix(v.trim_start_matches("0x"), 16).ok())
        } else {
            headers
                .iter()
                .filter(|h| h["group"] == "ELF" || h["group"] == "Mach-O")
                .filter_map(|h| {
                    h["offset"]
                        .as_str()?
                        .parse::<u64>()
                        .ok()?
                        .checked_add(h["size"].as_u64()?)
                })
                .max()
        };
        if let Some(n) = end.filter(|n| *n > 0 && *n <= d.size()) {
            regions
                .push(json!({"name":"Headers","kind":"header","offset":"0","size":n.to_string()}))
        }
    }
    let mut remaining = 1024 * 1024u64;
    for s in sections {
        let Some(raw) = s["offset"].as_str() else {
            continue;
        };
        let start = offset(raw)?;
        let size = offset(s["size"].as_str().unwrap_or_default())?;
        let vs = offset(s["virtualSize"].as_str().unwrap_or_default())?;
        let mut visible = size;
        if pe && vs > 0 && vs < size && size - vs <= remaining && size - vs <= 65536 {
            let n = size - vs;
            remaining -= n;
            let at = start.checked_add(vs).ok_or(crate::Error::InvalidRange)?;
            if d.read(at, n as usize)?.iter().all(|b| *b == 0) {
                visible = vs;
                regions.push(json!({"name":"Padding","kind":"padding","offset":at.to_string(),"size":n.to_string()}))
            }
        }
        regions.push(json!({"offset":raw,"size":visible.to_string(),"name":s["name"],"kind":if s["name"]==".rsrc"{"resource"}else{"section"}}));
    }
    regions.sort_by_key(|v| v["offset"].as_str().and_then(|s| s.parse::<u64>().ok()));
    Ok(regions)
}
