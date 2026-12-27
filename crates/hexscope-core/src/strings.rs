use crate::{
    Error, Result,
    analysis::CHUNK,
    file::Source,
    jobs::{Control, Output},
};
use serde_json::{Value, json};
use std::cmp::Reverse;
#[derive(Default)]
struct Run {
    at: u64,
    count: usize,
    text_units: usize,
    zero_low_bytes: usize,
    shown: String,
    tail: String,
    found: bool,
}
impl Run {
    // A one-byte shift can turn every Latin character into a printable
    // U+xx00. Rank only competing interpretations, never reject a script.
    fn rank(&self, dangling: bool) -> (usize, Reverse<usize>, bool, Reverse<u64>) {
        (
            // One zero padding byte can manufacture a single Latin letter.
            self.text_units.saturating_sub(1),
            Reverse(self.zero_low_bytes),
            !dangling,
            Reverse(self.at),
        )
    }
}
struct Extractor<'a> {
    encoding: &'a str,
    wide: bool,
    min: usize,
    max: usize,
    limit: usize,
    query: String,
    case: bool,
    runs: [Run; 2],
    emitted_end: u64,
    out: Output,
}
impl Extractor<'_> {
    fn push(&mut self, lane: usize, ch: Option<char>, offset: u64) {
        let r = &mut self.runs[lane];
        if let Some(ch) = ch.filter(|v| !v.is_control() && *v != '\u{fffd}') {
            if r.count == 0 {
                r.at = offset
            }
            if r.count < self.max {
                r.shown.push(ch)
            }
            r.count += 1;
            if self.wide {
                let code = ch as u32;
                if code <= 0xff || code > 0xffff {
                    r.text_units += ch.len_utf16();
                }
                r.zero_low_bytes += usize::from(code & 0xff == 0);
            }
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
        } else if r.count != 0 {
            self.finish(lane, offset, false);
        }
    }

    fn finish(&mut self, lane: usize, end: u64, dangling: bool) {
        let r = std::mem::take(&mut self.runs[lane]);
        let eligible = |run: &Run| {
            run.at >= self.emitted_end
                && run.count >= self.min
                && (self.query.is_empty() || run.found)
        };
        if !eligible(&r) {
            return;
        }
        // Both lanes advance together. Only the other live run can overlap
        // this one. Resolve that overlap before spending a result slot.
        let other = &self.runs[1 - lane];
        if eligible(other) && other.at < end && other.rank(false) > r.rank(dangling) {
            return;
        }
        if self.out.rows.len() >= self.limit {
            self.out.incomplete = true;
            return;
        }
        self.emitted_end = end;
        self.out.rows.push(json!({
            "offset":r.at.to_string(), "length":r.count.to_string(),
            "bytes":(end-r.at).to_string(), "encoding":self.encoding,
            "value":r.shown, "truncated":r.count>self.max
        }));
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
    let wide = matches!(enc, "UTF-16 LE" | "UTF-16 BE");
    let mut x = Extractor {
        encoding: enc,
        wide,
        min: opts["min"].as_u64().unwrap_or(4).clamp(1, 65536) as usize,
        max,
        limit: limit.min(4 * 1024 * 1024 / (max * 4)),
        query: if case {
            query.into()
        } else {
            query.to_lowercase()
        },
        case,
        runs: Default::default(),
        emitted_end: 0,
        out: Output {
            summary: json!({"Encoding":enc}),
            ..Default::default()
        },
    };
    let mut at = 0;
    let mut skip_low = [false; 2];
    let mut data = vec![0u8; CHUNK + 4];
    while at < src.size() && !x.out.incomplete {
        c.tick(at, src.size())?;
        let n = (src.size() - at).min(data.len() as u64) as usize;
        src.fill(at, &mut data[..n])?;
        let mut i = 0;
        while i < n.min(CHUNK) && !x.out.incomplete {
            let offset = at + i as u64;
            let lane = if wide { (offset & 1) as usize } else { 0 };
            // A surrogate pair consumes two words in its own alignment
            // only. Keep this state when its low word is in the next chunk.
            if wide && std::mem::take(&mut skip_low[lane]) {
                i += 1;
                continue;
            }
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
                "UTF-16 LE" | "UTF-16 BE" => {
                    x.finish(lane, offset, true);
                    i += 1;
                    continue;
                }
                _ => return Err(Error::InvalidFormat("encoding".into())),
            };
            x.push(lane, ch, offset);
            if wide {
                skip_low[lane] = width == 4;
                i += 1;
            } else {
                i += width;
            }
        }
        at += i as u64;
    }
    if !x.out.incomplete {
        // The dangling final byte has already ended the opposite lane.
        x.finish(if wide { (at & 1) as usize } else { 0 }, at, false);
    }
    Ok(x.out)
}
