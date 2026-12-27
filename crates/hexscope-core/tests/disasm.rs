use hexscope_core::{disasm::decode, file::Document, jobs::Control};
use serde_json::json;
use std::io::Write;
#[test]
fn instructions() {
    let mut f = tempfile::NamedTempFile::new().unwrap();
    f.write_all(&[0x90, 0x48, 0x89, 0xd8, 0x0f]).unwrap();
    let d = Document::open(f.path()).unwrap();
    let c = Control::default();
    let opts = json!({"arch":"X86_64","address":"4096"});
    let x = decode(&d, &c, 0, &opts).unwrap();
    assert_eq!(x.rows[0]["mnemonic"], "nop");
    assert_eq!(x.rows[1]["address"], "0x1001");
    assert_eq!(x.rows[1]["offset"], "1");
    assert_eq!(x.rows[2]["mnemonic"], "Undecodable");
    assert!(decode(&d, &c, 5, &opts).is_err());
    assert!(decode(&d, &c, 0, &json!({})).is_err());
    let att = decode(&d, &c, 1, &json!({"arch":"X86_64","syntax":"AT&T"})).unwrap();
    assert_ne!(att.rows[0]["operands"], x.rows[1]["operands"]);
    let details = decode(&d, &c, 1, &json!({"arch":"X86_64","learn":true,"end":"4"})).unwrap();
    assert_eq!(details.rows.len(), 1);
    assert_eq!(details.rows[0]["operandTypes"], "register, register");
    assert_eq!(details.rows[0]["registers"], "rax, rbx");
    assert_eq!(details.summary["next"], "4");
    assert!(decode(&d, &c, 1, &json!({"arch":"X86_64","end":"6"})).is_err());
    c.cancel();
    assert!(decode(&d, &c, 0, &opts).is_err())
}
#[test]
fn arm() {
    for (arch, bytes) in [
        ("Aarch64", vec![31, 32, 3, 213]),
        ("Arm", vec![0, 240, 32, 227]),
        ("Thumb", vec![0, 191]),
    ] {
        let mut f = tempfile::NamedTempFile::new().unwrap();
        f.write_all(&bytes).unwrap();
        let d = Document::open(f.path()).unwrap();
        let x = decode(&d, &Control::default(), 0, &json!({"arch":arch})).unwrap();
        assert_eq!(x.rows[0]["mnemonic"], "nop")
    }
}
