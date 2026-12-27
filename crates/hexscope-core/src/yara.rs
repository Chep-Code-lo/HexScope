use crate::{
    Error, Result,
    file::Source,
    id,
    jobs::{Control, Output},
    now,
};
use rusqlite::{Connection, OptionalExtension, params};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::{
    io::Read,
    path::{Path, PathBuf},
    sync::Arc,
    time::{Duration, Instant},
};
use yara_x::{Compiler, Rules, ScanError, Scanner};
use yara_x_parser::{
    Parser,
    ast::AST,
    cst::{CST, SyntaxKind},
};
const MAX_RULE: u64 = 256 * 1024;
pub const MAX_SCAN: u64 = 64 * 1024 * 1024;
#[derive(Clone)]
struct Collection {
    info: Value,
    path: PathBuf,
    compiled: Arc<Rules>,
}
#[derive(Clone, Default)]
pub struct Ruleset {
    items: Vec<Collection>,
    loaded: bool,
}
fn compile(source: &str) -> Result<Rules> {
    let mut compiler = Compiler::new();
    compiler.enable_includes(false);
    compiler
        .add_source(source)
        .map_err(|e| Error::ParseFailed(e.to_string().chars().take(8192).collect()))?;
    Ok(compiler.build())
}
fn filtered(src: &str, disabled: &[String]) -> Result<String> {
    let tree: CST = Parser::new(src.as_bytes())
        .try_into()
        .map_err(|_| Error::InvalidFormat("rule syntax".into()))?;
    let ast = AST::from(src);
    let mut filtered = src.to_string();
    let mut ranges = vec![];
    for (node, rule) in tree
        .root()
        .children()
        .filter(|n| n.kind() == SyntaxKind::RULE_DECL)
        .zip(ast.rules())
    {
        if disabled.iter().any(|d| d == rule.identifier.name) {
            ranges.push(node.span().range())
        }
    }
    for range in ranges.into_iter().rev() {
        if filtered.get(range.clone()).is_none() {
            return Err(Error::InvalidRange);
        }
        filtered.replace_range(range, "")
    }
    Ok(filtered)
}
fn build(mut info: Value, path: PathBuf) -> Result<Collection> {
    let src = info["source"]
        .as_str()
        .ok_or(Error::InvalidFormat("rule".into()))?;
    if src.len() as u64 > MAX_RULE {
        return Err(Error::Limit("256 KiB per collection".into()));
    }
    let full = compile(src)?;
    let mut names = vec![];
    for r in full.iter().take(513) {
        let mut row = json!({"name":r.identifier(),"namespace":r.namespace(),"tags":r.tags().map(|t|t.identifier()).collect::<Vec<_>>().join(", "),"private":r.is_private()});
        for (k, v) in r.metadata() {
            if matches!(k, "author" | "description") {
                row[k] = json!(v)
            }
        }
        names.push(row)
    }
    if names.is_empty() || names.len() > 512 {
        return Err(Error::Limit("1–512 rules per collection".into()));
    }
    let disabled: Vec<String> = serde_json::from_value(info["disabled"].clone())?;
    let warnings: Vec<_> = full
        .warnings()
        .iter()
        .take(40)
        .map(|w| w.to_string().chars().take(1024).collect::<String>())
        .collect();
    let compiled = if disabled.is_empty() {
        full
    } else {
        compile(&filtered(src, &disabled)?)?
    };
    info["rules"] = Value::Array(names);
    info["warnings"] = json!(warnings);
    Ok(Collection {
        info,
        path,
        compiled: Arc::new(compiled),
    })
}
impl Ruleset {
    pub fn load(&mut self, db: &Connection) -> Result<()> {
        if self.loaded {
            return Ok(());
        }
        let mut stmt=db.prepare("SELECT id,path,name,source,checksum,updated,enabled,disabled FROM collections ORDER BY updated DESC LIMIT 16")?;
        let mut rows = stmt.query([])?;
        let mut items = vec![];
        while let Some(r) = rows.next()? {
            let s = |i| r.get::<_, String>(i);
            let v = json!({"id":s(0)?,"name":s(2)?,"source":s(3)?,"checksum":s(4)?,"updated":s(5)?,"enabled":r.get::<_,bool>(6)?,"disabled":serde_json::from_str::<Value>(&s(7)?)?});
            items.push(build(v, PathBuf::from(s(1)?))?)
        }
        self.items = items;
        self.loaded = true;
        Ok(())
    }
    pub fn list(&self) -> Vec<Value> {
        self.items.iter().map(|x| x.info.clone()).collect()
    }
    pub fn import(&mut self, db: &Connection, path: &Path) -> Result<()> {
        self.load(db)?;
        let path = path.canonicalize()?;
        if !path.is_file()
            || !matches!(
                path.extension()
                    .and_then(|v| v.to_str())
                    .map(str::to_lowercase)
                    .as_deref(),
                Some("yar" | "yara")
            )
        {
            return Err(Error::InvalidFormat(".yar / .yara".into()));
        }
        let mut src = String::new();
        std::fs::File::open(&path)?
            .take(MAX_RULE + 1)
            .read_to_string(&mut src)?;
        if src.len() as u64 > MAX_RULE {
            return Err(Error::Limit("256 KiB per collection".into()));
        }
        let checksum = format!("{:x}", Sha256::digest(src.as_bytes()));
        let p = path.to_string_lossy().to_string();
        let key = db
            .query_row("SELECT id FROM collections WHERE path=?", [&p], |r| {
                r.get::<_, String>(0)
            })
            .optional()?;
        if key.is_none() && self.items.len() >= 16 {
            return Err(Error::Limit("16 collections".into()));
        }
        let key = key.unwrap_or_else(id);
        let name = path
            .file_name()
            .unwrap_or_default()
            .to_string_lossy()
            .into_owned();
        let updated = now();
        let old = self.items.iter().find(|x| x.info["id"] == key);
        let enabled = old.is_none_or(|x| x.info["enabled"] == true);
        let disabled = old.map(|x| x.info["disabled"].clone()).unwrap_or(json!([]));
        let info = json!({"id":key,"name":name,"source":src,"checksum":checksum,"updated":updated,"enabled":enabled,"disabled":disabled});
        let item = build(info, path)?;
        db.execute(
            "INSERT OR REPLACE INTO collections VALUES(?,?,?,?,?,?,?,?)",
            params![
                key,
                p,
                name,
                src,
                checksum,
                updated,
                enabled,
                disabled.to_string()
            ],
        )?;
        self.items.retain(|x| x.info["id"] != key);
        self.items.insert(0, item);
        Ok(())
    }
    pub fn action(
        &mut self,
        db: &Connection,
        action: &str,
        key: &str,
        rule: Option<String>,
    ) -> Result<()> {
        self.load(db)?;
        if action == "list" {
            return Ok(());
        }
        let i = self
            .items
            .iter()
            .position(|x| x.info["id"] == key)
            .ok_or(Error::FileNotFound)?;
        match action {
            "refresh" => {
                let path = self.items[i].path.clone();
                self.import(db, &path)?
            }
            "remove" => {
                db.execute("DELETE FROM collections WHERE id=?", [key])?;
                self.items.remove(i);
            }
            "toggle" => {
                let on = self.items[i].info["enabled"] != true;
                db.execute(
                    "UPDATE collections SET enabled=? WHERE id=?",
                    params![on, key],
                )?;
                self.items[i].info["enabled"] = json!(on)
            }
            "rule" => {
                let mut info = self.items[i].info.clone();
                let mut disabled: Vec<String> = serde_json::from_value(info["disabled"].clone())?;
                let rule = rule.ok_or(Error::InvalidRange)?;
                if !info["rules"]
                    .as_array()
                    .is_some_and(|rows| rows.iter().any(|r| r["name"] == rule))
                {
                    return Err(Error::InvalidRange);
                }
                if let Some(n) = disabled.iter().position(|r| r == &rule) {
                    disabled.remove(n);
                } else {
                    disabled.push(rule)
                }
                info["disabled"] = json!(disabled);
                let item = build(info, self.items[i].path.clone())?;
                db.execute(
                    "UPDATE collections SET disabled=? WHERE id=?",
                    params![serde_json::to_string(&disabled)?, key],
                )?;
                self.items[i] = item;
            }
            _ => return Err(Error::InvalidRange),
        }
        Ok(())
    }
    pub fn scan(
        &self,
        src: &dyn Source,
        c: &Control,
        limit: usize,
        timeout: Duration,
    ) -> Result<Output> {
        c.check()?;
        if src.size() > MAX_SCAN {
            return Err(Error::Limit("YARA-X · 64 MiB".into()));
        }
        if !self.items.iter().any(|x| x.info["enabled"] == true) {
            return Err(Error::InvalidRange);
        }
        let mut data = vec![0; src.size() as usize];
        for (i, part) in data.chunks_mut(1024 * 1024).enumerate() {
            c.check()?;
            src.fill(i as u64 * 1024 * 1024, part)?
        }
        let start = Instant::now();
        let mut out = Output::default();
        for item in self.items.iter().filter(|x| x.info["enabled"] == true) {
            c.check()?;
            let remaining = timeout
                .checked_sub(start.elapsed())
                .filter(|d| !d.is_zero())
                .ok_or(Error::Timeout)?;
            let mut scanner = Scanner::new(&item.compiled);
            scanner.set_timeout(remaining);
            let results = scanner.scan(&data).map_err(|e| match e {
                ScanError::Timeout => Error::Timeout,
                _ => Error::Internal(e.to_string()),
            })?;
            for m in results.matching_rules() {
                if out.rows.len() >= limit {
                    out.incomplete = true;
                    break;
                }
                let mut v = json!({"name":m.identifier(),"namespace":m.namespace(),"collection":item.info["name"],"checksum":item.info["checksum"],"tags":m.tags().map(|t|t.identifier()).collect::<Vec<_>>().join(", "),"matches":m.patterns().map(|p|p.matches().count()).sum::<usize>()});
                for (k, value) in m.metadata() {
                    if k == "description" {
                        v[k] = json!(value)
                    }
                }
                out.rows.push(v)
            }
            c.check()?;
            src.check()?;
        }
        out.summary =
            json!({"Matches":out.rows.len(),"DurationMs":start.elapsed().as_millis() as u64});
        Ok(out)
    }
}
