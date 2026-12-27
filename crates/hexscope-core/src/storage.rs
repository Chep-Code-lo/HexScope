use crate::{Error, Result, file::Document, id, now};
use rusqlite::{Connection, OptionalExtension, Params, params};
use serde_json::{Value, json};
use std::{
    path::{Path, PathBuf},
    time::Duration,
};

pub struct Store {
    pub db: Connection,
    pub workspace: String,
}
fn rows(db: &Connection, query: &str, args: impl Params) -> Result<Vec<Value>> {
    let mut stmt = db.prepare_cached(query)?;
    let names: Vec<String> = stmt.column_names().iter().map(|s| s.to_string()).collect();
    Ok(stmt
        .query_map(args, |r| {
            let mut v = json!({});
            for (i, name) in names.iter().enumerate() {
                v[name] = Value::String(r.get(i)?)
            }
            Ok(v)
        })?
        .collect::<rusqlite::Result<Vec<_>>>()?)
}
impl Store {
    pub fn open(path: &Path) -> Result<Self> {
        let mut db = Connection::open(path)?;
        db.busy_timeout(Duration::from_secs(2))?;
        db.execute_batch(
            "PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA cache_size=-2048;",
        )?;
        let version: u32 = db.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if version > 1 {
            return Err(Error::InvalidFormat("newer database".into()));
        }
        if version == 0 {
            let tx = db.transaction()?;
            tx.execute_batch(include_str!("schema.sql"))?;
            tx.commit()?
        }
        let workspace = db
            .query_row(
                "SELECT value FROM application_settings WHERE key='workspace'",
                [],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or_else(|| "default".into());
        Ok(Self { db, workspace })
    }
    pub fn settings(&self) -> Result<Value> {
        let text: String = self
            .db
            .query_row(
                "SELECT value FROM application_settings WHERE key='prefs'",
                [],
                |r| r.get(0),
            )
            .optional()?
            .unwrap_or_else(|| "{}".into());
        Ok(serde_json::from_str(&text)?)
    }
    pub fn save_settings(&self, p: &Value) -> Result<()> {
        let text = p.to_string();
        if !p.is_object() || text.len() > 8192 {
            return Err(Error::InvalidRange);
        }
        for (key, low, high) in [
            ("workers", 1, 8),
            ("cache", 1, 64),
            ("limit", 1, 10000),
            ("fontSize", 10, 24),
        ] {
            if let Some(v) = p.get(key)
                && !v.as_u64().is_some_and(|n| (low..=high).contains(&n))
            {
                return Err(Error::InvalidRange);
            }
        }
        if let Some(v) = p.get("bpr")
            && !matches!(v.as_u64(), Some(8 | 16 | 32))
        {
            return Err(Error::InvalidRange);
        }
        self.db.execute(
            "INSERT OR REPLACE INTO application_settings VALUES('prefs',?1)",
            [text],
        )?;
        Ok(())
    }
    pub fn register(&mut self, doc: &mut Document) -> Result<()> {
        let recent = self.settings()?["recent"] != false;
        let tx = self.db.transaction()?;
        let m = &mut doc.info;
        let old: Option<(String, String, String)> = tx
            .query_row(
                "SELECT id,size,modified FROM workspace_files WHERE workspace=? AND path=?",
                params![self.workspace, m.path],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .optional()?;
        if let Some((key, size, modified)) = old {
            m.key = key;
            m.changed = size != m.size || modified != m.modified
        }
        tx.execute("INSERT INTO workspace_files VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET size=excluded.size,modified=excluded.modified",params![m.key,self.workspace,m.path,m.name,m.size,m.modified])?;
        if recent {
            tx.execute(
                "INSERT OR REPLACE INTO recent_files VALUES(?,?)",
                params![m.key, now()],
            )?;
            tx.execute("DELETE FROM recent_files WHERE file IN (SELECT file FROM recent_files ORDER BY opened DESC LIMIT -1 OFFSET 100)",[])?;
        }
        tx.commit()?;
        Ok(())
    }
    pub fn path(&self, key: &str) -> Result<PathBuf> {
        self.db
            .query_row(
                "SELECT path FROM workspace_files WHERE id=? AND workspace=?",
                params![key, self.workspace],
                |r| r.get::<_, String>(0),
            )
            .optional()?
            .map(PathBuf::from)
            .ok_or(Error::FileNotFound)
    }
    pub fn boot(&self) -> Result<Value> {
        let recent = rows(
            &self.db,
            "SELECT id,name,path FROM workspace_files JOIN recent_files ON file=id WHERE workspace=? ORDER BY opened DESC LIMIT 24",
            [&self.workspace],
        )?;
        let spaces = rows(
            &self.db,
            "SELECT id,name FROM workspaces WHERE id!='default' ORDER BY updated DESC LIMIT 100",
            [],
        )?;
        let name: String = self.db.query_row(
            "SELECT name FROM workspaces WHERE id=?",
            [&self.workspace],
            |r| r.get(0),
        )?;
        let s: Option<String> = self
            .db
            .query_row(
                "SELECT data FROM sessions WHERE workspace=?",
                [&self.workspace],
                |r| r.get(0),
            )
            .optional()?;
        let session = s.map(|v| serde_json::from_str::<Value>(&v)).transpose()?;
        Ok(
            json!({"recent":recent,"spaces":spaces,"workspace":{"id":self.workspace,"name":name},"settings":self.settings()?,"session":session}),
        )
    }
    pub fn session(&self, workspace: &str, v: Value) -> Result<()> {
        if workspace != self.workspace || v.to_string().len() > 65536 {
            return Err(Error::InvalidRange);
        }
        self.db.execute(
            "INSERT OR REPLACE INTO sessions VALUES(?,?)",
            params![workspace, v.to_string()],
        )?;
        Ok(())
    }
    pub fn action(&mut self, action: &str, v: &str) -> Result<Value> {
        let v = v.trim();
        if v.len() > 400 || v.is_empty() && matches!(action, "create" | "rename") {
            return Err(Error::InvalidRange);
        }
        let tx = self.db.transaction()?;
        let mut key = self.workspace.clone();
        match action {
            "create" => {
                key = id();
                tx.execute(
                    "INSERT INTO workspaces VALUES(?,?,?)",
                    params![key, v, now()],
                )?;
            }
            "rename" => {
                tx.execute(
                    "UPDATE workspaces SET name=? WHERE id=? AND id!='default'",
                    params![v, key],
                )?;
            }
            "open" | "close" => {
                key = if action == "close" { "default" } else { v }.into();
                if tx.execute(
                    "UPDATE workspaces SET updated=? WHERE id=?",
                    params![now(), key],
                )? != 1
                {
                    return Err(Error::FileNotFound);
                }
            }
            "clear" => {
                tx.execute("DELETE FROM recent_files", [])?;
            }
            _ => return Err(Error::InvalidRange),
        }
        tx.execute(
            "INSERT OR REPLACE INTO application_settings VALUES('workspace',?)",
            [&key],
        )?;
        tx.commit()?;
        self.workspace = key;
        self.boot()
    }
    pub fn notes(
        &self,
        d: &Document,
        change: Option<Value>,
        remove: Option<String>,
    ) -> Result<Vec<Value>> {
        let key = &d.info.key;
        let stamp = format!("{}:{}", d.info.size, d.info.modified);
        if let Some(n) = change {
            let text = |k: &str| n[k].as_str().unwrap_or_default();
            let at = crate::offset(text("offset"))?;
            let len = crate::offset(text("length"))?;
            if len == 0
                || at
                    .checked_add(len)
                    .is_none_or(|x| x > crate::file::Source::size(d))
                || text("body").len() > 4096
                || text("color").len() > 16
            {
                return Err(Error::InvalidRange);
            }
            if text("id").is_empty()
                && self.db.query_row(
                    "SELECT COUNT(*) FROM bookmarks WHERE file=? AND stamp=?",
                    params![key, stamp],
                    |r| r.get::<_, i64>(0),
                )? >= 2000
            {
                return Err(Error::Limit("2,000 bookmarks per file version".into()));
            }
            let k = if text("id").is_empty() {
                id()
            } else {
                text("id").into()
            };
            self.db.execute("INSERT INTO bookmarks VALUES(?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET body=excluded.body,color=excluded.color WHERE file=excluded.file AND stamp=excluded.stamp",params![k,key,stamp,at.to_string(),len.to_string(),text("body"),text("color")])?;
        }
        if let Some(k) = remove {
            self.db.execute(
                "DELETE FROM bookmarks WHERE file=? AND id=?",
                params![key, k],
            )?;
        }
        rows(
            &self.db,
            "SELECT id,offset,length,body,color FROM bookmarks WHERE file=? AND stamp=? ORDER BY CAST(offset AS INTEGER) LIMIT 2000",
            params![key, stamp],
        )
    }
}
