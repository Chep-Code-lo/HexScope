use crate::{
    Error, Result,
    file::{Document, Source, hex},
};
use object::{
    BinaryFormat, Object, ObjectSection, ObjectSegment, ReadCache, ReadRef, SectionFlags,
};
use serde_json::{Value, json};
use std::{cell::Cell, fs::File, ops::Range};

#[derive(Clone, Copy)]
struct Reader<'a> {
    cache: &'a ReadCache<File>,
    left: &'a Cell<u64>,
}
impl Reader<'_> {
    fn charge(self, n: u64) -> std::result::Result<(), ()> {
        self.left
            .set(self.left.get().checked_sub(n.max(32)).ok_or(())?);
        Ok(())
    }
}
impl<'a> ReadRef<'a> for Reader<'a> {
    fn len(self) -> std::result::Result<u64, ()> {
        self.cache.len()
    }
    fn read_bytes_at(self, o: u64, n: u64) -> std::result::Result<&'a [u8], ()> {
        self.charge(n)?;
        self.cache.read_bytes_at(o, n)
    }
    fn read_bytes_at_until(self, r: Range<u64>, d: u8) -> std::result::Result<&'a [u8], ()> {
        self.charge(4096)?;
        self.cache.read_bytes_at_until(r, d)
    }
}
fn text(b: &[u8]) -> String {
    String::from_utf8_lossy(&b[..b.len().min(512)]).into_owned()
}
fn field(rows: &mut Vec<Value>, group: &str, name: &str, base: u64, raw: &[u8], le: bool) {
    let mut v = 0u64;
    for (i, b) in raw.iter().take(8).enumerate() {
        if le {
            v |= (*b as u64) << (i * 8)
        } else {
            v = (v << 8) | *b as u64
        }
    }
    let interpreted = match (name, v) {
        ("e_magic", 0x5a4d) => "MZ",
        ("Signature", 0x4550) => "PE",
        ("Machine", 0x8664) | ("e_machine", 62) => "x86-64",
        ("Machine", 0x14c) | ("e_machine", 3) => "x86",
        ("Machine", 0xaa64) | ("e_machine", 183) => "AArch64",
        ("Magic", 0x10b) => "PE32",
        ("Magic", 0x20b) => "PE32+",
        ("EI_CLASS", 1) => "ELF32",
        ("EI_CLASS", 2) => "ELF64",
        ("EI_DATA", 1) => "Little endian",
        ("EI_DATA", 2) => "Big endian",
        ("Subsystem", 2) => "Windows GUI",
        ("Subsystem", 3) => "Windows console",
        _ => "",
    };
    rows.push(json!({"group":group,"field":name,"offset":base.to_string(),"size":raw.len(),"raw":hex(raw),"value":format!("0x{v:X}"),"type":format!("u{}",raw.len()*8),"interpretation":if interpreted.is_empty(){v.to_string()}else{interpreted.into()}}))
}
fn headers(d: &Document, format: BinaryFormat, wide: bool, le: bool) -> Result<Vec<Value>> {
    let mut rows = vec![];
    let h = d.read(0, d.size().min(64) as usize)?;
    let w = if wide { 8 } else { 4 };
    let mut add = |g: &str, b: u64, x: &[u8], fields: &[(&str, usize, usize)]| {
        for &(name, i, n) in fields {
            if let Some(raw) = x.get(i..i + n) {
                field(&mut rows, g, name, b + i as u64, raw, le)
            }
        }
    };
    match format {
        BinaryFormat::Pe => {
            add(
                "DOS",
                0,
                &h,
                &[
                    ("e_magic", 0, 2),
                    ("e_cblp", 2, 2),
                    ("e_cp", 4, 2),
                    ("e_lfanew", 60, 4),
                ],
            );
            let off = u32le(&h, 60)? as u64;
            let coff = d.read(off, 24)?;
            add(
                "COFF",
                off,
                &coff,
                &[
                    ("Signature", 0, 4),
                    ("Machine", 4, 2),
                    ("NumberOfSections", 6, 2),
                    ("TimeDateStamp", 8, 4),
                    ("PointerToSymbolTable", 12, 4),
                    ("NumberOfSymbols", 16, 4),
                    ("SizeOfOptionalHeader", 20, 2),
                    ("Characteristics", 22, 2),
                ],
            );
            let len = u16::from_le_bytes([coff[20], coff[21]]) as usize;
            let opt = d.read(off + 24, len)?;
            let dir = if wide { 112 } else { 96 };
            add(
                "Optional",
                off + 24,
                &opt,
                &[
                    ("Magic", 0, 2),
                    ("SizeOfCode", 4, 4),
                    ("AddressOfEntryPoint", 16, 4),
                    ("BaseOfCode", 20, 4),
                    ("ImageBase", 32 - w, w),
                    ("SectionAlignment", 32, 4),
                    ("FileAlignment", 36, 4),
                    ("SizeOfImage", 56, 4),
                    ("SizeOfHeaders", 60, 4),
                    ("Subsystem", 68, 2),
                    ("DllCharacteristics", 70, 2),
                    ("NumberOfRvaAndSizes", dir - 4, 4),
                ],
            );
            let count = u32le(&opt, dir - 4)?.min(16) as usize;
            for (i, name) in [
                "Export",
                "Import",
                "Resource",
                "Exception",
                "Certificate",
                "Relocation",
                "Debug",
                "Architecture",
                "GlobalPtr",
                "TLS",
                "LoadConfig",
                "BoundImport",
                "IAT",
                "DelayImport",
                "CLR",
                "Reserved",
            ]
            .iter()
            .enumerate()
            .take(count)
            {
                let j = dir + i * 8;
                add(
                    "Data directories",
                    off + 24,
                    &opt,
                    &[
                        (
                            &format!("{name} {}", if i == 4 { "file offset" } else { "RVA" }),
                            j,
                            4,
                        ),
                        (&format!("{name} size"), j + 4, 4),
                    ],
                )
            }
            let n = u16::from_le_bytes([coff[6], coff[7]]).min(256) as usize;
            let table = off + 24 + len as u64;
            let section = d.read(table, n * 40)?;
            for i in 0..n {
                let j = i * 40;
                add(
                    "Section table",
                    table,
                    &section,
                    &[
                        (&format!("#{i} VirtualAddress"), j + 12, 4),
                        (&format!("#{i} SizeOfRawData"), j + 16, 4),
                        (&format!("#{i} PointerToRawData"), j + 20, 4),
                    ],
                )
            }
        }
        BinaryFormat::Elf => {
            let tail = 24 + 3 * w;
            add(
                "ELF",
                0,
                &h,
                &[
                    ("Magic", 0, 4),
                    ("EI_CLASS", 4, 1),
                    ("EI_DATA", 5, 1),
                    ("EI_OSABI", 7, 1),
                    ("e_type", 16, 2),
                    ("e_machine", 18, 2),
                    ("e_version", 20, 4),
                    ("e_entry", 24, w),
                    ("e_phoff", 24 + w, w),
                    ("e_shoff", 24 + 2 * w, w),
                    ("e_flags", tail, 4),
                    ("e_ehsize", tail + 4, 2),
                    ("e_phentsize", tail + 6, 2),
                    ("e_phnum", tail + 8, 2),
                    ("e_shentsize", tail + 10, 2),
                    ("e_shnum", tail + 12, 2),
                    ("e_shstrndx", tail + 14, 2),
                ],
            );
            for (group, pos, info, fields) in [
                (
                    "Program headers",
                    24 + w,
                    tail + 6,
                    [("p_type", 0, 4), ("p_offset", w, w), ("p_vaddr", w * 2, w)],
                ),
                (
                    "Section headers",
                    24 + 2 * w,
                    tail + 10,
                    [
                        ("sh_type", 4, 4),
                        ("sh_offset", 8 + 2 * w, w),
                        ("sh_size", 8 + 3 * w, w),
                    ],
                ),
            ] {
                let read = |p: usize, n: usize| -> Result<u64> {
                    let raw = h.get(p..p + n).ok_or(Error::InvalidRange)?;
                    Ok(raw.iter().enumerate().fold(0, |acc, (i, v)| {
                        acc | ((*v as u64) << (8 * if le { i } else { n - i - 1 }))
                    }))
                };
                let base = read(pos, w)?;
                let stride = read(info, 2)?;
                let count = read(info + 2, 2)?.min(256);
                if stride > 256 || stride == 0 {
                    continue;
                }
                for i in 0..count {
                    let off = base.checked_add(i * stride).ok_or(Error::InvalidRange)?;
                    let x = d.read(off, stride as usize)?;
                    for (name, j, n) in fields {
                        add(group, off, &x, &[(&format!("#{i} {name}"), j, n)])
                    }
                }
            }
        }
        BinaryFormat::MachO => add(
            "Mach-O",
            0,
            &h,
            &[
                ("magic", 0, 4),
                ("cputype", 4, 4),
                ("cpusubtype", 8, 4),
                ("filetype", 12, 4),
                ("ncmds", 16, 4),
                ("sizeofcmds", 20, 4),
                ("flags", 24, 4),
            ],
        ),
        _ => {}
    }
    Ok(rows)
}
pub fn u32le(raw: &[u8], i: usize) -> Result<u32> {
    Ok(u32::from_le_bytes(
        raw.get(i..i + 4)
            .and_then(|x| x.try_into().ok())
            .ok_or(Error::InvalidRange)?,
    ))
}
fn permissions(flags: SectionFlags) -> String {
    let (read, write, exec) = match flags {
        SectionFlags::Coff { characteristics: f } => (
            f.0 & 0x40000000 != 0,
            f.0 & 0x80000000 != 0,
            f.0 & 0x20000000 != 0,
        ),
        SectionFlags::Elf { sh_flags: f, .. } => {
            return format!(
                "{}{}",
                if f.0 & 1 != 0 { "W" } else { "-" },
                if f.0 & 4 != 0 { "X" } else { "-" }
            );
        }
        _ => return "N/A".into(),
    };
    format!(
        "{}{}{}",
        if read { "R" } else { "-" },
        if write { "W" } else { "-" },
        if exec { "X" } else { "-" }
    )
}
pub fn parse(d: &Document) -> Result<Value> {
    d.check()?;
    let mut data = json!({"format":"Binary","arch":"Unknown","bits":0,"endian":"N/A","entry":"","sections":[],"headers":[],"imports":[],"exports":[],"resources":[],"warnings":[]});
    if !matches!(
        d.info.format.as_str(),
        "ELF" | "Mach-O" | "MZ / PE candidate"
    ) {
        return Ok(data);
    }
    let cache = ReadCache::new(File::open(&d.path)?);
    let left = Cell::new(32 * 1024 * 1024);
    let reader = Reader {
        cache: &cache,
        left: &left,
    };
    let f = match object::File::parse(reader) {
        Ok(f) => f,
        Err(e) => {
            data["warnings"] = json!([format!("Parser: {e} · generic view")]);
            return Ok(data);
        }
    };
    let mut warnings = vec![];
    let wide = f.is_64();
    let le = f.is_little_endian();
    data["format"] = json!(match (f.format(), wide) {
        (BinaryFormat::Pe, true) => "PE32+",
        (BinaryFormat::Pe, false) => "PE32",
        (BinaryFormat::Elf, true) => "ELF64",
        (BinaryFormat::Elf, false) => "ELF32",
        (BinaryFormat::MachO, _) => "Mach-O",
        _ => "Binary",
    });
    data["bits"] = json!(if wide { 64 } else { 32 });
    data["arch"] = json!(format!("{:?}", f.architecture()));
    data["entry"] = json!(format!("0x{:X}", f.entry()));
    data["endian"] = json!(if le { "Little" } else { "Big" });
    match headers(d, f.format(), wide, le) {
        Ok(h) => data["headers"] = json!(h),
        Err(e) => warnings.push(e.to_string()),
    }
    let mut sections = vec![];
    let mut ranges = vec![];
    let mut overlap = false;
    // PE's generic ObjectSection::file_range excludes alignment padding.
    // Use the declared on-disk span for the map and section statistics.
    let pe_table = if f.format() == BinaryFormat::Pe {
        let pe = u64::from(u32le(&d.read(60, 4)?, 0)?);
        let coff = d.read(pe, 24)?;
        let count = usize::from(u16::from_le_bytes([coff[6], coff[7]])).min(1024);
        let optional = u64::from(u16::from_le_bytes([coff[20], coff[21]]));
        Some(d.read(pe + 24 + optional, count * 40)?)
    } else {
        None
    };
    for (index, s) in f.sections().take(1025).enumerate() {
        if sections.len() == 1024 {
            warnings.push("Section limit".into());
            break;
        }
        let (off, len) = if let Some(table) = &pe_table {
            (
                u64::from(u32le(table, index * 40 + 20)?),
                u64::from(u32le(table, index * 40 + 16)?),
            )
        } else {
            s.file_range().unwrap_or_default()
        };
        let valid = off.checked_add(len).is_some_and(|e| e <= d.size());
        if !valid {
            warnings.push("Invalid section range".into());
            overlap = true
        }
        if valid && len > 0 {
            ranges.push((off, off + len))
        }
        let name = text(s.name_bytes().unwrap_or_default());
        let flags = s.flags();
        let row = json!({"name":name,"offset":(valid&&len>0).then(||off.to_string()),"size":len.to_string(),"virtualSize":s.size().to_string(),"address":format!("0x{:X}",s.address()),"flags":format!("{flags:?}"),"permissions":permissions(flags),"percent":if d.size()>0{Some(format!("{:.3}",len as f64*100./d.size() as f64))}else{None}});
        sections.push(row)
    }
    ranges.sort_unstable();
    if ranges.windows(2).any(|w| w[0].1 > w[1].0) {
        warnings.push("Overlapping sections".into());
        overlap = true
    }
    if overlap {
        for s in &mut sections {
            s["percent"] = Value::Null
        }
    }
    if f.format() == BinaryFormat::Pe {
        match crate::resources::parse(d, &sections, f.relative_address_base()) {
            Ok(r) => data["resources"] = Value::Array(r),
            Err(e) => warnings.push(e.to_string()),
        }
    }
    data["regions"] = Value::Array(crate::map::regions(d, &data, &sections)?);
    data["sections"] = Value::Array(sections);
    let mut imports = vec![];
    let mut exports = vec![];
    match f.imports() {
        Ok(iter) => {
            for x in iter.take(4097) {
                if imports.len() == 4096 {
                    warnings.push("Import limit".into());
                    break;
                }
                match x{Ok(x)=>imports.push(json!({"library":text(x.library()),"symbol":x.name().name().map(text),"ordinal":x.name().ordinal()})),Err(e)=>{warnings.push(e.to_string());break}}
            }
        }
        Err(e) => warnings.push(e.to_string()),
    }
    match f.exports() {
        Ok(iter) => {
            for x in iter.take(4097) {
                if exports.len() == 4096 {
                    warnings.push("Export limit".into());
                    break;
                }
                match x{Ok(x)=>exports.push(json!({"symbol":x.name().name().map(text),"ordinal":x.name().ordinal(),"target":format!("{:?}",x.target()).chars().take(300).collect::<String>()})),Err(e)=>{warnings.push(e.to_string());break}}
            }
        }
        Err(e) => warnings.push(e.to_string()),
    }
    data["imports"] = Value::Array(imports);
    data["exports"] = Value::Array(exports);
    data["segments"]=Value::Array(f.segments().take(256).map(|v|{let (o,n)=v.file_range();json!({"offset":o.to_string(),"size":n.to_string(),"address":format!("0x{:X}",v.address())})}).collect());
    data["warnings"] = json!(warnings);
    d.check()?;
    Ok(data)
}
