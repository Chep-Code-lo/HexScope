use crate::{Error, Result, file::Source, formats::u32le};
use serde_json::{Value, json};
use std::collections::HashSet;
pub fn parse(src: &dyn Source, sections: &[Value], base: u64) -> Result<Vec<Value>> {
    let Some(s) = sections.iter().find(|v| v["name"] == ".rsrc") else {
        return Ok(vec![]);
    };
    let get = |v: &Value| crate::offset(v.as_str().unwrap_or_default());
    let start = get(&s["offset"])?;
    let n = get(&s["size"])?.min(1024 * 1024) as usize;
    let bytes = src.read(start, n)?;
    let mut out = vec![];
    let mut stack = vec![(0usize, String::new(), 0)];
    let mut visited = HashSet::new();
    while let Some((pos, path, depth)) = stack.pop() {
        if depth > 4 || !visited.insert(pos) {
            return Err(Error::InvalidFormat("Resource tree".into()));
        }
        let counts = u32le(&bytes, pos + 12)?;
        let count = (counts & 65535) + (counts >> 16);
        if count as usize + stack.len() + visited.len() + out.len() > 2048 {
            return Err(Error::Limit("resource tree".into()));
        }
        for i in 0..count as usize {
            let p = pos + 16 + i * 8;
            let id = u32le(&bytes, p)?;
            let ptr = u32le(&bytes, p + 4)?;
            let label = if id >> 31 != 0 {
                let i = (id & 0x7fffffff) as usize;
                let n = u32le(&bytes, i)? as u16 as usize;
                let raw = bytes
                    .get(i + 2..i + 2 + 2 * n.min(128))
                    .ok_or(Error::InvalidRange)?;
                String::from_utf16_lossy(
                    &raw.as_chunks::<2>()
                        .0
                        .iter()
                        .map(|x| u16::from_le_bytes([x[0], x[1]]))
                        .collect::<Vec<_>>(),
                )
            } else if depth == 0 {
                match id {
                    3 => "Icon".into(),
                    6 => "String table".into(),
                    14 => "Icon group".into(),
                    16 => "Version".into(),
                    24 => "Manifest".into(),
                    _ => id.to_string(),
                }
            } else {
                id.to_string()
            };
            let name = if path.is_empty() {
                label
            } else {
                format!("{path} / {label}")
            };
            if ptr >> 31 != 0 {
                stack.push(((ptr & 0x7fffffff) as usize, name, depth + 1));
                continue;
            }
            let rva = u32le(&bytes, ptr as usize)? as u64;
            let size = u32le(&bytes, ptr as usize + 4)? as u64;
            let va = base.checked_add(rva).ok_or(Error::InvalidRange)?;
            let offset = sections.iter().find_map(|sec| {
                let addr =
                    u64::from_str_radix(sec["address"].as_str()?.trim_start_matches("0x"), 16)
                        .ok()?;
                let delta = va.checked_sub(addr)?;
                if delta.checked_add(size)? > get(&sec["size"]).ok()? {
                    return None;
                }
                get(&sec["offset"]).ok()?.checked_add(delta)
            });
            let mut preview = String::new();
            if let Some(o) = offset.filter(|_| out.len() < 128) {
                let data = src.read(o, size.min(512) as usize)?;
                preview = if name.starts_with("Manifest") {
                    String::from_utf8_lossy(&data).into_owned()
                } else if name.starts_with("Version") || name.starts_with("String table") {
                    String::from_utf16_lossy(
                        &data
                            .as_chunks::<2>()
                            .0
                            .iter()
                            .map(|x| u16::from_le_bytes([x[0], x[1]]))
                            .collect::<Vec<_>>(),
                    )
                    .replace(char::is_control, " ")
                } else {
                    crate::file::hex(&data[..data.len().min(32)])
                }
            }
            out.push(json!({"name":name,"offset":offset.map(|o|o.to_string()),"size":size.to_string(),"preview":preview}))
        }
    }
    Ok(out)
}
