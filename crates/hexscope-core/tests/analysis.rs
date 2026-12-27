use hexscope_core::{analysis::CHUNK, file::Document, jobs::Control, metrics::*, strings::strings};
use serde_json::json;
use std::io::Write;
fn fixture(data: &[u8]) -> (tempfile::NamedTempFile, Document) {
    let mut f = tempfile::NamedTempFile::new().unwrap();
    f.write_all(data).unwrap();
    let d = Document::open(f.path()).unwrap();
    (f, d)
}
#[test]
fn known_hashes() {
    let c = Control::default();
    let (_f, d) = fixture(b"abc");
    let s = hashes(&d, &c).unwrap().summary;
    assert_eq!(s["MD5"], "900150983cd24fb0d6963f7d28e17f72");
    assert_eq!(s["SHA-1"], "a9993e364706816aba3e25717850c26c9cd0d89d");
    assert_eq!(
        s["SHA-256"],
        "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad"
    );
    assert_eq!(
        s["SHA-512"],
        "ddaf35a193617abacc417349ae20413112e6fa4e89a97ea20a9eeee64b55d39a2192992a274fc1a836ba3c23a3feebbd454d4423643ce80e2a9ac94fa54ca49f"
    );
    let (_f, d) = fixture(&[]);
    assert_eq!(hashes(&d, &c).unwrap().summary["Entropy"], 0.)
}
#[test]
fn frequencies() {
    let (_f, d) = fixture(&(0..=255).collect::<Vec<u8>>());
    assert_eq!(
        entropy(&d, &Control::default(), 0, 256, 256)
            .unwrap()
            .summary["Entropy"],
        8.
    );
    assert_eq!(shannon(&[4096], 4096), 0.)
}
#[test]
fn compare() {
    let (_f, d) = fixture(b"aabd");
    let (_g, e) = fixture(b"aaccX");
    let r = diff(&d, &e, &Control::default(), 10).unwrap();
    assert_eq!(r.summary["Changed"], "2");
    assert_eq!(r.rows[2]["kind"], "Added")
}
#[test]
fn diff_navigation_crosses_result_pages_and_wraps() {
    let (_file, a) = fixture(&[0; 600]);
    let (_other, b) = fixture(&[0, 1].repeat(300));
    let out = diff(&a, &b, &Control::default(), 1000).unwrap();
    for (at, forward, index) in [
        (255, true, 257usize),
        (257, false, 255),
        (0, false, 599),
        (599, true, 1),
    ] {
        assert_eq!(
            adjacent_change(&out, at, forward).unwrap(),
            Some((index, index.to_string()))
        );
    }
    let out = diff(&a, &a, &Control::default(), 10).unwrap();
    assert_eq!(adjacent_change(&out, 0, true).unwrap(), None);
}

#[test]
fn encodings() {
    for enc in ["ASCII", "UTF-8", "UTF-16 LE", "UTF-16 BE"] {
        let s = if enc == "ASCII" {
            "Hello"
        } else {
            "Ồ Hi 🌿"
        };
        let mut bytes = vec![0; CHUNK - if enc.contains("16") { 2 } else { 1 }];
        if enc.contains("16") {
            bytes.extend(s.encode_utf16().flat_map(|v| {
                if enc.ends_with("LE") {
                    v.to_le_bytes()
                } else {
                    v.to_be_bytes()
                }
            }))
        } else {
            bytes.extend(s.as_bytes())
        }
        let (_f, d) = fixture(&bytes);
        let o = strings(&d, &Control::default(), &json!({"encoding":enc}), 10).unwrap();
        assert_eq!(o.rows[0]["value"], s)
    }
}
