use hexscope_core::{file::Document, formats};
use std::io::Write;
#[test]
fn pe() {
    let file = Document::open(&std::env::current_exe().unwrap()).unwrap();
    let v = formats::parse(&file).unwrap();
    if cfg!(windows) {
        assert_eq!(v["format"], "PE32+");
        assert!(!v["imports"].as_array().unwrap().is_empty())
    }
    assert!(!v["sections"].as_array().unwrap().is_empty());
    assert!(!v["headers"].as_array().unwrap().is_empty())
}
#[test]
fn elf_and_truncated() {
    let mut f = tempfile::NamedTempFile::new().unwrap();
    f.write_all(b"\x7fELF").unwrap();
    let doc = Document::open(f.path()).unwrap();
    assert_eq!(formats::parse(&doc).unwrap()["format"], "Binary");
    let mut elf = [0u8; 64];
    elf[4..7].copy_from_slice(&[2, 1, 1]);
    elf[16] = 1;
    elf[18] = 62;
    elf[20] = 1;
    elf[52] = 64;
    elf[58] = 64;
    f.write_all(&elf[4..]).unwrap();
    let doc = Document::open(f.path()).unwrap();
    let v = formats::parse(&doc).unwrap();
    assert_eq!(v["format"], "ELF64");
    assert_eq!(v["arch"], "X86_64")
}
