//! Static registration. Only the host supplies source capabilities.
use crate::{
    Error, Result, analysis, disasm,
    file::{Document, Source},
    jobs::{Control, Output},
    metrics, strings,
    yara::Ruleset,
};
use parking_lot::Mutex;
use serde_json::{Value, json};
use std::{sync::Arc, time::Duration};
pub struct Request<'a> {
    pub doc: &'a Document,
    pub other: Option<&'a Document>,
    pub options: &'a Value,
    pub limit: usize,
    pub control: &'a Control,
    pub rules: &'a Mutex<Ruleset>,
}
impl Request<'_> {
    fn check(&self) -> Result<()> {
        self.control.check()?;
        self.doc.check()?;
        if let Some(other) = self.other {
            other.check()?;
        }
        Ok(())
    }
    fn at(&self, key: &str, default: u64) -> Result<u64> {
        self.options[key]
            .as_str()
            .map(crate::offset)
            .transpose()
            .map(|v| v.unwrap_or(default))
    }
}
pub trait Provider: Sync + Send {
    fn id(&self) -> &'static str;
    fn info(&self) -> Value;
    fn supports(&self, _: &Document) -> bool {
        true
    }
    fn execute(&self, r: &Request<'_>) -> Result<Output>;
}
struct Builtin(
    &'static str,
    &'static str,
    &'static str,
    fn(&Request<'_>) -> Result<Output>,
);
impl Provider for Builtin {
    fn id(&self) -> &'static str {
        self.0
    }
    fn info(&self) -> Value {
        json!({"id":self.0,"name":self.1,"category":self.2,"version":env!("CARGO_PKG_VERSION"),"formats":"Any","capabilities":"Read-only · cancellable","status":"Available"})
    }
    fn execute(&self, r: &Request<'_>) -> Result<Output> {
        r.check()?;
        let out = (self.3)(r)?;
        r.check()?;
        Ok(out)
    }
}
pub struct Registry(Vec<Arc<dyn Provider>>);
impl Registry {
    pub fn builtins() -> Self {
        let mut reg = Self(vec![]);
        for p in [
            Builtin("search", "Byte search", "Analysis", |r| {
                analysis::search(
                    r.doc,
                    r.control,
                    r.options["text"].as_str().unwrap_or_default(),
                    r.options["hex"] == true,
                    r.limit,
                )
            }),
            Builtin(
                "hash",
                "RustCrypto · MD5 / SHA-1 / SHA-2",
                "Metadata",
                |r| metrics::hashes(r.doc, r.control),
            ),
            Builtin("strings", "ASCII / Unicode", "Analysis", |r| {
                strings::strings(r.doc, r.control, r.options, r.limit)
            }),
            Builtin("entropy", "Shannon entropy", "Visualization", |r| {
                metrics::entropy(
                    r.doc,
                    r.control,
                    r.at("start", 0)?,
                    r.at("end", r.doc.size())?,
                    r.options["block"].as_u64().unwrap_or(4096) as usize,
                )
            }),
            Builtin("diff", "Offset comparison", "Analysis", |r| {
                metrics::diff(
                    r.doc,
                    r.other.ok_or(Error::FileNotFound)?,
                    r.control,
                    r.limit,
                )
            }),
            Builtin("asm", "Capstone", "Analysis", |r| {
                disasm::decode(r.doc, r.control, r.at("start", 0)?, r.options)
            }),
            Builtin("yara", "YARA-X", "Analysis", |r| {
                r.rules
                    .try_lock()
                    .ok_or_else(|| Error::Limit("YARA busy".into()))?
                    .scan(r.doc, r.control, r.limit, Duration::from_secs(15))
            }),
            Builtin("sections", "Section entropy", "Analysis", |r| {
                let mut output = Output::default();
                let f = crate::formats::parse(r.doc)?;
                let sections = f["sections"]
                    .as_array()
                    .ok_or(Error::InvalidFormat("sections".into()))?;
                for section in sections {
                    r.control.check()?;
                    let mut s = section.clone();
                    if let Some(at) = s["offset"].as_str() {
                        let start = crate::offset(at)?;
                        let len = crate::offset(s["size"].as_str().unwrap_or_default())?;
                        let end = start.checked_add(len).ok_or(Error::InvalidRange)?;
                        let result = metrics::entropy(r.doc, r.control, start, end, 65536)?;
                        s["entropy"] = result.summary["Entropy"].clone()
                    }
                    output.rows.push(s)
                }
                Ok(output)
            }),
        ] {
            reg.register(Arc::new(p))
        }
        reg
    }
    pub fn register(&mut self, p: Arc<dyn Provider>) {
        if !self.0.iter().any(|x| x.id() == p.id()) {
            self.0.push(p)
        }
    }
    pub fn list(&self) -> Vec<Value> {
        self.0.iter().map(|p| p.info()).collect()
    }
    pub fn find(&self, kind: &str, d: &Document) -> Result<Arc<dyn Provider>> {
        self.0
            .iter()
            .find(|p| p.id() == kind && p.supports(d))
            .cloned()
            .ok_or_else(|| Error::UnsupportedFormat(kind.into()))
    }
}
