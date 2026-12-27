use crate::{
    Error, Result,
    analysis::CHUNK,
    file::Source,
    jobs::{Control, Output},
};
use serde_json::{Value, json};
#[derive(Default)]
struct Run {
    at: u64,
    count: usize,
    shown: String,
    tail: String,
    found: bool,
}
struct Extractor<'a> {
    encoding: &'a str,
    min: usize,
    max: usize,
    limit: usize,
    query: String,
    case: bool,
    run: Run,
    out: Output,
}
impl Extractor<'_> {
    fn push(&mut self, ch: Option<char>, offset: u64) {
        let r = &mut self.run;
        if let Some(ch) = ch.filter(|v| !v.is_control() && *v != '\u{fffd}') {
            if r.count == 0 {
                r.at = offset
            }
            if r.count < self.max {
                r.shown.push(ch)
            }
            r.count += 1;
            if !r.found && !self.query.is_empty() {
                if self.case {
                    r.tail.push(ch)
                } else {
                    r.tail.extend(ch.to_lowercase())
                }
                if r.tail.contains(&self.query) {
                    r.found = true
                }
                while r.tail.len() > self.query.len() + 4 {
                    r.tail.remove(0);
                }
            }
        } else if r.count > 0 {
            if r.count >= self.min && (self.query.is_empty() || r.found) {
                if self.out.rows.len() >= self.limit {
                    self.out.incomplete = true
                } else {
                    self.out.rows.push(json!({"offset":r.at.to_string(),"length":r.count.to_string(),"bytes":(offset-r.at).to_string(),"encoding":self.encoding,"value":r.shown,"truncated":r.count>self.max}))
                }
            }
            *r = Run::default()
        }
    }
}
pub fn strings(src: &dyn Source, c: &Control, opts: &Value, limit: usize) -> Result<Output> {
    let enc = opts["encoding"].as_str().unwrap_or("ASCII");
    let case = opts["case"].as_bool().unwrap_or(false);
    let query = opts["text"].as_str().unwrap_or("");
    if query.len() > 512 {
        return Err(Error::InvalidRange);
    }
    let max = opts["max"].as_u64().unwrap_or(256).clamp(1, 4096) as usize;
    let mut x = Extractor {
        encoding: enc,
        min: opts["min"].as_u64().unwrap_or(4).clamp(1, 65536) as usize,
        max,
        limit: limit.min(4 * 1024 * 1024 / (max * 4)),
        query: if case {
            query.into()
        } else {
            query.to_lowercase()
        },
        case,
        run: Run::default(),
        out: Output {
            summary: json!({"Encoding":enc}),
            ..Default::default()
        },
    };
    let mut at = 0;
    let mut data = vec![0u8; CHUNK + 4];
    while at < src.size() && !x.out.incomplete {
        c.tick(at, src.size())?;
        let n = (src.size() - at).min(data.len() as u64) as usize;
        src.fill(at, &mut data[..n])?;
        let mut i = 0;
        while i < n.min(CHUNK) && !x.out.incomplete {
            let b = data[i];
            let (ch, width) = match enc {
                "ASCII" => ((32..127).contains(&b).then_some(b as char), 1),
                "UTF-8" => {
                    let width = match b {
                        0..=127 => 1,
                        194..=223 => 2,
                        224..=239 => 3,
                        240..=244 => 4,
                        _ => 1,
                    };
                    let ch = data[..n]
                        .get(i..i + width)
                        .and_then(|s| std::str::from_utf8(s).ok())
                        .and_then(|s| s.chars().next());
                    (ch, if ch.is_some() { width } else { 1 })
                }
                "UTF-16 LE" | "UTF-16 BE" if i + 1 < n => {
                    let word = |j: usize| {
                        let bytes = [data[j], data[j + 1]];
                        if enc.ends_with("LE") {
                            u16::from_le_bytes(bytes)
                        } else {
                            u16::from_be_bytes(bytes)
                        }
                    };
                    let u = word(i);
                    if (0xd800..=0xdbff).contains(&u)
                        && i + 3 < n
                        && (0xdc00..=0xdfff).contains(&word(i + 2))
                    {
                        (
                            char::decode_utf16([u, word(i + 2)])
                                .next()
                                .and_then(|v| v.ok()),
                            4,
                        )
                    } else {
                        (char::from_u32(u as u32), 2)
                    }
                }
                "UTF-16 LE" | "UTF-16 BE" => (None, 1),
                _ => return Err(Error::InvalidFormat("encoding".into())),
            };
            x.push(ch, at + i as u64);
            i += width
        }
        at += i as u64;
    }
    x.push(None, at);
    Ok(x.out)
}
