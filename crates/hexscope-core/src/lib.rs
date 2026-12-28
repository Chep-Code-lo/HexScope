//! Bounded read-only analysis with no desktop dependencies.
pub mod analysis;
pub mod file;
pub mod jobs;
pub mod map;
pub mod ops;

use thiserror::Error;
pub type Result<T> = std::result::Result<T, Error>;
#[derive(Debug, Error)]
pub enum Error {
    #[error("FileNotFound: file was moved or removed")]
    FileNotFound,
    #[error("PermissionDenied: cannot access this file")]
    PermissionDenied,
    #[error("UnsupportedFormat: {0}")]
    UnsupportedFormat(String),
    #[error("InvalidFormat: {0}")]
    InvalidFormat(String),
    #[error("InvalidOffset")]
    InvalidOffset,
    #[error("InvalidRange")]
    InvalidRange,
    #[error("ParseFailed: {0}")]
    ParseFailed(String),
    #[error("Rule {dependent} depends on {rule}. Disable {dependent} first.")]
    RuleDependency { rule: String, dependent: String },
    #[error("FileChanged: reopen the file to refresh the snapshot")]
    FileChanged,
    #[error("ResourceLimitExceeded: {0}")]
    Limit(String),
    #[error("JobCancelled")]
    Cancelled,
    #[error("DatabaseError: {0}")]
    Database(#[from] rusqlite::Error),
    #[error("InternalError: {0}")]
    Internal(String),
    #[error("I/O: {0}")]
    Io(std::io::Error),
    #[error("Timeout")]
    Timeout,
}
impl From<std::io::Error> for Error {
    fn from(e: std::io::Error) -> Self {
        use std::io::ErrorKind::*;
        match e.kind() {
            NotFound => Self::FileNotFound,
            PermissionDenied => Self::PermissionDenied,
            _ => Self::Io(e),
        }
    }
}
impl From<serde_json::Error> for Error {
    fn from(e: serde_json::Error) -> Self {
        Self::InvalidFormat(e.to_string())
    }
}
pub fn offset(s: &str) -> Result<u64> {
    let t = s.trim();
    if let Some(h) = t.strip_prefix("0x").or_else(|| t.strip_prefix("0X")) {
        u64::from_str_radix(h, 16)
    } else {
        t.parse()
    }
    .map_err(|_| Error::InvalidOffset)
}
pub fn id() -> String {
    uuid::Uuid::new_v4().to_string()
}
pub fn now() -> String {
    timestamp(std::time::SystemTime::now())
}
pub fn timestamp(v: std::time::SystemTime) -> String {
    // Filesystems can represent timestamps beyond the calendar supported by time.
    let nanos = match v.duration_since(std::time::SystemTime::UNIX_EPOCH) {
        Ok(d) => d.as_nanos() as i128,
        Err(e) => -(e.duration().as_nanos() as i128),
    };
    time::OffsetDateTime::from_unix_timestamp_nanos(nanos)
        .ok()
        .and_then(|t| {
            t.format(&time::format_description::well_known::Rfc3339)
                .ok()
        })
        .unwrap_or_default()
}
pub mod disasm;
pub mod formats;
pub mod metrics;
pub mod modules;
mod pdf;
pub mod report;
pub mod resources;
pub mod signature;
pub mod storage;
pub mod strings;
pub mod yara;
