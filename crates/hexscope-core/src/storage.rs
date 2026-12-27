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

// Only the caller that explicitly opens a scope on this blocking worker pays
// for clock reads. No connection, statement, SQL text or row data is retained.
#[cfg(debug_assertions)]
pub mod profiling;

macro_rules! measure {
    ($part:ident, $body:expr) => {{
        #[cfg(debug_assertions)]
        {
            profiling::measure(profiling::Part::$part, || $body)
        }
        #[cfg(not(debug_assertions))]
        {
            $body
        }
    }};
}

// Older sessions may contain only file keys. All present fields must still
// have the wire types the renderer expects before it can restore or save them.
fn valid_session(value: &Value) -> bool {
    value["tabs"].as_array().is_some_and(|tabs| {
        tabs.iter().all(|tab| {
            tab["key"].as_str().is_some_and(|key| !key.is_empty())
                && tab.get("view").is_none_or(Value::is_string)
                && tab.get("offset").is_none_or(|v| {
                    v.as_str()
                        .is_some_and(|offset| crate::offset(offset).is_ok())
                })
        })
    }) && value.get("active").is_none_or(Value::is_string)
        && value.get("layout").is_none_or(|layout| {
            layout.is_object()
                && ["side", "right", "bottom", "ratio"]
                    .into_iter()
                    .all(|key| layout.get(key).is_none_or(Value::is_number))
                && layout.get("split").is_none_or(|split| {
                    matches!(split.as_str(), Some("none" | "horizontal" | "vertical"))
                })
        })
}

fn rows(db: &Connection, query: &str, args: impl Params) -> Result<Vec<Value>> {
    measure!(Sql, {
        let mut stmt = db.prepare_cached(query)?;
        let names: Vec<String> = measure!(
            Transform,
            stmt.column_names().iter().map(|s| s.to_string()).collect()
        );
        Ok(stmt
            .query_map(args, |r| {
                measure!(Json, {
                    let mut v = json!({});
                    for (i, name) in names.iter().enumerate() {
                        v[name] = Value::String(measure!(Transform, r.get(i))?)
                    }
                    Ok(v)
                })
            })?
            .collect::<rusqlite::Result<Vec<_>>>()?)
    })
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
        Self::settings_from(&self.db)
    }
    fn settings_from(db: &Connection) -> Result<Value> {
        let text: String = measure!(
            Sql,
            db.query_row(
                "SELECT value FROM application_settings WHERE key='prefs'",
                [],
                |r| measure!(Transform, r.get(0)),
            )
            .optional()
        )?
        .unwrap_or_else(|| "{}".into());
        Ok(measure!(Json, serde_json::from_str(&text))?)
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
        self.register_many(std::slice::from_mut(doc))
    }
    pub fn register_many(&mut self, docs: &mut [Document]) -> Result<()> {
        if docs.is_empty() {
            return Ok(());
        }
        let recent = self.settings()?["recent"] != false;
        let tx = self.db.transaction()?;
        // Do not expose newly resolved workspace keys before the whole batch commits.
        let mut resolved = Vec::with_capacity(docs.len());
        for doc in docs.iter() {
            let m = &doc.info;
            let old: Option<(String, String, String)> = tx
                .prepare_cached(
                    "SELECT id,size,modified FROM workspace_files WHERE workspace=? AND path=?",
                )?
                .query_row(params![self.workspace, m.path], |r| {
                    Ok((r.get(0)?, r.get(1)?, r.get(2)?))
                })
                .optional()?;
            let prior = if let Some((key, size, modified)) = old {
                let changed = size != m.size || modified != m.modified;
                if changed {
                    tx.prepare_cached("UPDATE workspace_files SET size=?, modified=? WHERE id=?")?
                        .execute(params![m.size, m.modified, key])?;
                }
                Some((key, changed))
            } else {
                tx.prepare_cached("INSERT INTO workspace_files VALUES(?,?,?,?,?,?)")?
                    .execute(params![
                        m.key,
                        self.workspace,
                        m.path,
                        m.name,
                        m.size,
                        m.modified
                    ])?;
                None
            };
            if recent {
                let key = prior.as_ref().map_or(&m.key, |(key, _)| key);
                tx.prepare_cached("INSERT OR REPLACE INTO recent_files VALUES(?,?)")?
                    .execute(params![key, now()])?;
            }
            resolved.push(prior);
        }
        if recent {
            tx.execute("DELETE FROM recent_files WHERE file IN (SELECT file FROM recent_files ORDER BY opened DESC LIMIT -1 OFFSET 100)",[])?;
        }
        tx.commit()?;
        for (doc, prior) in docs.iter_mut().zip(resolved) {
            if let Some((key, changed)) = prior {
                doc.info.key = key;
                doc.info.changed = changed;
            }
        }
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
        Self::boot_from(&self.db, &self.workspace)
    }
    pub fn list_recent_files(&self) -> Result<Vec<Value>> {
        Self::recent_from(&self.db, &self.workspace)
    }
    fn recent_from(db: &Connection, workspace: &str) -> Result<Vec<Value>> {
        rows(
            db,
            "SELECT id,name,path FROM workspace_files JOIN recent_files ON file=id WHERE workspace=? ORDER BY opened DESC LIMIT 24",
            [workspace],
        )
    }
    fn boot_from(db: &Connection, workspace: &str) -> Result<Value> {
        let recent = Self::recent_from(db, workspace)?;
        let spaces = rows(
            db,
            "SELECT id,name FROM workspaces WHERE id!='default' ORDER BY updated DESC LIMIT 100",
            [],
        )?;
        let name: String = measure!(
            Sql,
            db.query_row("SELECT name FROM workspaces WHERE id=?", [workspace], |r| {
                measure!(Transform, r.get(0))
            })
        )?;
        let s: Option<String> = measure!(
            Sql,
            db.query_row(
                "SELECT data FROM sessions WHERE workspace=?",
                [workspace],
                |r| measure!(Transform, r.get(0)),
            )
            .optional()
        )?;
        let session = measure!(
            Json,
            s.map(|v| serde_json::from_str::<Value>(&v)).transpose()
        )?;
        if measure!(
            Transform,
            session.as_ref().is_some_and(|v| !valid_session(v))
        ) {
            return Err(Error::InvalidFormat("invalid workspace session".into()));
        }
        let settings = Self::settings_from(db)?;
        Ok(measure!(
            Json,
            json!({"recent":recent,"spaces":spaces,"workspace":{"id":workspace,"name":name},"settings":settings,"session":session})
        ))
    }
    pub fn session(&self, workspace: &str, v: Value) -> Result<()> {
        if workspace != self.workspace || !valid_session(&v) {
            return Err(Error::InvalidRange);
        }
        let data = v.to_string();
        if data.len() > 65536 {
            return Err(Error::InvalidRange);
        }
        // Reject foreign file keys in one statement, without a query per tab.
        if self.db.execute(
            "INSERT OR REPLACE INTO sessions
             SELECT ?1, ?2 WHERE NOT EXISTS (
                SELECT 1 FROM json_each(?2, '$.tabs') AS tab
                LEFT JOIN workspace_files f ON f.id = tab.value ->> '$.key' AND f.workspace = ?1
                WHERE f.id IS NULL
             )",
            params![workspace, data],
        )? != 1
        {
            return Err(Error::InvalidRange);
        }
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
        // If the target session is unreadable, keep both the active workspace
        // and the persisted startup preference on their original value.
        let boot = Self::boot_from(&tx, &key)?;
        tx.commit()?;
        self.workspace = key;
        Ok(boot)
    }
    pub fn notes(
        &self,
        d: &Document,
        change: Option<Value>,
        remove: Option<String>,
    ) -> Result<Vec<Value>> {
        let key = &d.info.key;
        let stamp = format!("{}:{}", d.info.size, d.info.modified);
        if change.is_some() && remove.is_some() {
            return Err(Error::InvalidRange);
        }
        let tx = measure!(Transaction, self.db.unchecked_transaction())?;
        if !measure!(Sql,tx.query_row(
            "SELECT EXISTS(SELECT 1 FROM workspace_files WHERE id=? AND workspace=? AND size=? AND modified=?)",
            params![key, self.workspace, d.info.size, d.info.modified],
            |r| measure!(Transform,r.get::<_, bool>(0)),
        ))? {
            return Err(Error::FileChanged);
        }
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
                && measure!(
                    Sql,
                    tx.query_row(
                        "SELECT COUNT(*) FROM bookmarks WHERE file=? AND stamp=?",
                        params![key, stamp],
                        |r| measure!(Transform, r.get::<_, i64>(0)),
                    )
                )? >= 2000
            {
                return Err(Error::Limit("2,000 bookmarks per file version".into()));
            }
            if text("id").is_empty() {
                measure!(
                    Sql,
                    tx.execute(
                        "INSERT INTO bookmarks VALUES(?,?,?,?,?,?,?)",
                        params![
                            id(),
                            key,
                            stamp,
                            at.to_string(),
                            len.to_string(),
                            text("body"),
                            text("color")
                        ],
                    )
                )?;
            } else if measure!(
                Sql,
                tx.execute(
                    "UPDATE bookmarks SET body=?, color=? WHERE id=? AND file=? AND stamp=?",
                    params![text("body"), text("color"), text("id"), key, stamp],
                )
            )? != 1
            {
                return Err(Error::InvalidRange);
            }
        }
        if let Some(k) = remove
            && measure!(
                Sql,
                tx.execute(
                    "DELETE FROM bookmarks WHERE file=? AND stamp=? AND id=?",
                    params![key, stamp, k],
                )
            )? != 1
        {
            return Err(Error::InvalidRange);
        }
        let result = rows(
            &tx,
            "SELECT id,offset,length,body,color FROM bookmarks WHERE file=? AND stamp=? ORDER BY CAST(offset AS INTEGER) LIMIT 2000",
            params![key, stamp],
        )?;
        measure!(Transaction, tx.commit())?;
        Ok(result)
    }
}
