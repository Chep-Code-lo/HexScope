use crate::{
    Error, Result,
    file::Source,
    jobs::{Control, Output},
};
use serde_json::json;
pub const CHUNK: usize = 256 * 1024;
pub fn search(
    src: &dyn Source,
    c: &Control,
    text: &str,
    hex: bool,
    limit: usize,
) -> Result<Output> {
    if text.len() > 8192 {
        return Err(Error::Limit("8192 characters".into()));
    }
    let bytes = if hex {
        let s = text.split_whitespace().collect::<String>();
        if !s.is_ascii() || !s.len().is_multiple_of(2) {
            return Err(Error::InvalidFormat("hex pairs required".into()));
        }
        (0..s.len())
            .step_by(2)
            .map(|i| {
                u8::from_str_radix(&s[i..i + 2], 16)
                    .map_err(|_| Error::InvalidFormat("hex pairs required".into()))
            })
            .collect::<Result<Vec<_>>>()?
    } else {
        text.as_bytes().to_vec()
    };
    if bytes.is_empty() {
        return Err(Error::InvalidRange);
    }
    let find = memchr::memmem::Finder::new(&bytes);
    let mut out = Output {
        summary: json!({"length":bytes.len()}),
        ..Default::default()
    };
    let mut base = 0;
    let mut buf = vec![0; CHUNK + bytes.len() - 1];
    while base < src.size() {
        c.tick(base, src.size())?;
        let n = (src.size() - base).min(buf.len() as u64) as usize;
        src.fill(base, &mut buf[..n])?;
        let mut i = 0;
        while let Some(j) = find.find(&buf[i..n]) {
            i += j;
            if i >= CHUNK {
                break;
            }
            if out.rows.len() >= limit {
                out.incomplete = true;
                return Ok(out);
            }
            out.rows.push(json!({"offset":(base+i as u64).to_string()}));
            i += 1;
        }
        base += n.min(CHUNK) as u64;
    }
    Ok(out)
}
