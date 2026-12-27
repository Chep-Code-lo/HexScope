use hexscope_core::{file::Document, formats};
use serde_json::Value;
use std::io::Write;

fn inspect(bytes: &[u8]) -> Value {
    let mut input = tempfile::NamedTempFile::new().unwrap();
    input.write_all(bytes).unwrap();
    let d = Document::open(input.path()).unwrap();
    formats::parse(&d).unwrap()
}

#[test]
fn elf32_big_endian_and_thin_macho() {
    let mut elf = [0u8; 52];
    elf[..7].copy_from_slice(b"\x7fELF\x01\x02\x01");
    elf[16..20].copy_from_slice(&[0, 1, 0, 20]); // relocatable PowerPC object
    elf[23] = 1;
    elf[41] = 52;
    elf[47] = 40;
    let parsed = inspect(&elf);
    assert_eq!(parsed["format"], "ELF32");
    assert_eq!(parsed["endian"], "Big");
    assert_eq!(parsed["bits"], 32);
    let mut mach = [0u8; 32];
    mach[..8].copy_from_slice(&[0xcf, 0xfa, 0xed, 0xfe, 7, 0, 0, 1]);
    mach[8] = 3;
    mach[12] = 1;
    let parsed = inspect(&mach);
    assert_eq!(parsed["format"], "Mach-O");
    assert_eq!(parsed["arch"], "X86_64");
    assert_eq!(parsed["bits"], 64);
    assert_eq!(parsed["endian"], "Little");
}

// Synthetic file with one read-only data section and no entry point.
// It is inspected as bytes only and never passed to a loader.
fn pe32() -> Vec<u8> {
    let mut f = vec![0; 1024];
    f[..2].copy_from_slice(b"MZ");
    f[60] = 0x80;
    let coff = &mut f[128..152];
    coff[..8].copy_from_slice(b"PE\0\0\x4c\x01\x01\x00");
    coff[20] = 224;
    coff[22..].copy_from_slice(&[2, 1]);
    let opt = &mut f[152..376];
    opt[..2].copy_from_slice(&[11, 1]);
    for (i, x) in [
        (28, 0x400000u32),
        (32, 4096),
        (36, 512),
        (56, 8192),
        (60, 512),
        (68, 3),
        (92, 16),
    ] {
        opt[i..i + 4].copy_from_slice(&x.to_le_bytes());
    }
    let section = &mut f[376..416];
    section[..6].copy_from_slice(b".rdata");
    for (i, x) in [
        (8, 4u32),
        (12, 4096),
        (16, 512),
        (20, 512),
        (36, 0x40000040),
    ] {
        section[i..i + 4].copy_from_slice(&x.to_le_bytes());
    }
    f[512..516].copy_from_slice(b"DATA");
    f
}

#[test]
fn pe_raw_span_and_only_confirmed_zero_slack() {
    let mut bytes = pe32();
    let parsed = inspect(&bytes);
    assert_eq!(parsed["format"], "PE32");
    let section = &parsed["sections"][0];
    assert_eq!(section["size"], "512");
    assert_eq!(section["virtualSize"], "4");
    assert_eq!(section["offset"], "512");
    assert_eq!(section["percent"], "50.000");
    assert_eq!(parsed["regions"][0]["size"], "512");
    assert_eq!(parsed["regions"][2]["kind"], "padding");
    assert_eq!(parsed["regions"][2]["size"], "508");
    bytes[900] = 1;
    let parsed = inspect(&bytes);
    assert_eq!(parsed["regions"].as_array().unwrap().len(), 2);
    assert_eq!(parsed["regions"][1]["size"], "512");
}
#[test]
fn damaged_pe_preserves_generic_access_and_suppresses_invalid_percentages() {
    let mut bytes = pe32();
    for n in [2, 63, 64, 131, 280] {
        let parsed = inspect(&bytes[..n]);
        assert_eq!(parsed["format"], "Binary");
        assert!(!parsed["warnings"].as_array().unwrap().is_empty());
    }
    bytes[396..400].copy_from_slice(&u32::MAX.to_le_bytes());
    let parsed = inspect(&bytes);
    assert!(parsed["sections"][0]["percent"].is_null());
    assert!(parsed["sections"][0]["offset"].is_null());
    assert!(
        parsed["warnings"]
            .as_array()
            .unwrap()
            .iter()
            .any(|v| v == "Invalid section range")
    );
}
