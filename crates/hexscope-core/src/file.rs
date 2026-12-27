use crate::{Error, Result, id, timestamp};
use parking_lot::Mutex;
use serde::Serialize;
use serde_json::{Value, json};
use std::{
    fs::{self, File},
    io::{Read, Seek, SeekFrom},
    path::{Path, PathBuf},
    sync::atomic::{AtomicBool, Ordering},
    time::SystemTime,
};
pub const MAX_READ: usize = 1024 * 1024;
pub trait Source: Sync {
    fn size(&self) -> u64;
    fn fill(&self, offset: u64, out: &mut [u8]) -> Result<()>;
    fn check(&self) -> Result<()>;
    fn read(&self, offset: u64, length: usize) -> Result<Vec<u8>> {
        if length > MAX_READ {
            return Err(Error::Limit("1 MiB per range".into()));
        }
        if offset
            .checked_add(length as u64)
            .is_none_or(|n| n > self.size())
        {
            return Err(Error::InvalidRange);
        }
        let mut data = vec![0; length];
        self.fill(offset, &mut data)?;
        Ok(data)
    }
}
#[derive(Serialize, Clone, Debug)]
pub struct Metadata {
    pub id: String,
    pub key: String,
    pub path: String,
    pub name: String,
    pub size: String,
    pub modified: String,
    pub created: String,
    pub permissions: String,
    pub format: String,
    pub magic: String,
    pub changed: bool,
}
pub struct Document {
    pub info: Metadata,
    pub path: PathBuf,
    handle: Mutex<File>,
    len: u64,
    modified: Option<SystemTime>,
    created: Option<SystemTime>,
    #[cfg(unix)]
    identity: (u64, u64),
    pub closed: AtomicBool,
}
#[cfg(unix)]
fn identity(meta: &fs::Metadata) -> (u64, u64) {
    use std::os::unix::fs::MetadataExt;
    (meta.dev(), meta.ino())
}
pub fn hex(data: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789ABCDEF";
    let mut text = String::with_capacity(data.len().saturating_mul(3));
    for &byte in data {
        if !text.is_empty() {
            text.push(' ');
        }
        text.push(DIGITS[usize::from(byte >> 4)] as char);
        text.push(DIGITS[usize::from(byte & 15)] as char);
    }
    text
}
impl Document {
    pub fn open(path: &Path) -> Result<Self> {
        if !path.metadata()?.is_file() {
            return Err(Error::InvalidFormat("regular files only".into()));
        }
        let path = path.canonicalize()?;
        let mut handle = File::open(&path)?;
        let meta = handle.metadata()?;
        if !meta.is_file() {
            return Err(Error::InvalidFormat("regular files only".into()));
        }
        let len = meta.len();
        let modified = meta.modified().ok();
        let created = meta.created().ok();
        let mut head = vec![0; len.min(64) as usize];
        handle.read_exact(&mut head)?;
        let format = match head.as_slice() {
            [0x4d, 0x5a, ..] => "MZ / PE candidate",
            [127, 69, 76, 70, ..] => "ELF",
            [0xfe, 0xed, 0xfa, 0xce | 0xcf, ..] | [0xce | 0xcf, 0xfa, 0xed, 0xfe, ..] => "Mach-O",
            [137, 80, 78, 71, 13, 10, 26, 10, ..] => "PNG",
            [37, 80, 68, 70, 45, ..] => "PDF",
            [80, 75, 3, 4, ..] => "ZIP",
            [] => "Empty",
            _ => "Binary",
        };
        let info = Metadata {
            id: id(),
            key: id(),
            path: path.to_string_lossy().into_owned(),
            name: path
                .file_name()
                .unwrap_or_default()
                .to_string_lossy()
                .into_owned(),
            size: len.to_string(),
            modified: modified.map(timestamp).unwrap_or_default(),
            created: created.map(timestamp).unwrap_or_default(),
            permissions: if meta.permissions().readonly() {
                "Read-only"
            } else {
                "Writable attribute"
            }
            .into(),
            format: format.into(),
            magic: hex(&head[..head.len().min(16)]),
            changed: false,
        };
        let doc = Self {
            handle: Mutex::new(handle),
            path,
            len,
            modified,
            created,
            #[cfg(unix)]
            identity: identity(&meta),
            info,
            closed: AtomicBool::new(false),
        };
        doc.check()?;
        Ok(doc)
    }
    pub fn close(&self) {
        self.closed.store(true, Ordering::Release)
    }
}
impl Source for Document {
    fn size(&self) -> u64 {
        self.len
    }
    fn check(&self) -> Result<()> {
        if self.closed.load(Ordering::Acquire) {
            return Err(Error::Cancelled);
        }
        let m = fs::metadata(&self.path).map_err(|_| Error::FileChanged)?;
        if !m.is_file()
            || m.len() != self.len
            || m.modified().ok() != self.modified
            || m.created().ok() != self.created
        {
            return Err(Error::FileChanged);
        }
        #[cfg(unix)]
        if identity(&m) != self.identity {
            return Err(Error::FileChanged);
        }
        Ok(())
    }
    fn fill(&self, offset: u64, out: &mut [u8]) -> Result<()> {
        if offset
            .checked_add(out.len() as u64)
            .is_none_or(|n| n > self.len)
        {
            return Err(Error::InvalidRange);
        }
        self.check()?;
        let mut f = self.handle.lock();
        f.seek(SeekFrom::Start(offset))?;
        f.read_exact(out)?;
        drop(f);
        self.check()
    }
}
pub fn inspect(src: &dyn Source, at: u64, little: bool) -> Result<Value> {
    let data = src.read(
        at,
        src.size()
            .checked_sub(at)
            .ok_or(Error::InvalidOffset)?
            .min(8) as usize,
    )?;
    macro_rules! val {
        ($t:ty) => {
            data.get(..size_of::<$t>())
                .and_then(|x| x.try_into().ok())
                .map(|a| {
                    if little {
                        <$t>::from_le_bytes(a)
                    } else {
                        <$t>::from_be_bytes(a)
                    }
                })
                .map(|v| format!("{v:?}"))
        };
    }
    Ok(
        json!({"Binary":data.first().map(|v|format!("{v:08b}")),"ASCII":data.first().filter(|&&b|(32..127).contains(&b)).map(|&b|char::from(b)),"UInt8":val!(u8),"Int8":val!(i8),"UInt16":val!(u16),"Int16":val!(i16),"UInt32":val!(u32),"Int32":val!(i32),"UInt64":val!(u64),"Int64":val!(i64),"Float32":val!(f32),"Float64":val!(f64)}),
    )
}
