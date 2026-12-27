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

fn wide(text: &str, enc: &str) -> Vec<u8> {
    text.encode_utf16()
        .flat_map(|u| {
            if enc.ends_with("LE") {
                u.to_le_bytes()
            } else {
                u.to_be_bytes()
            }
        })
        .collect()
}

#[test]
fn utf16_chooses_the_text_alignment_without_a_shifted_duplicate() {
    for enc in ["UTF-16 LE", "UTF-16 BE"] {
        for pad in [0, 1] {
            for suffix in [0, 1, 2] {
                let mut bytes = vec![0; pad];
                bytes.extend(wide("HelloWorld", enc));
                bytes.extend(vec![0; suffix]);
                let (_f, doc) = fixture(&bytes);
                let result =
                    strings(&doc, &Control::default(), &json!({"encoding":enc}), 1).unwrap();
                assert_eq!(
                    result.rows,
                    [json!({
                        "encoding": enc, "offset": pad.to_string(), "value": "HelloWorld",
                        "length": "10", "bytes": "20", "truncated":false
                    })],
                    "{enc}, pad {pad}, suffix {suffix}"
                );
                assert!(!result.incomplete);
            }
        }
    }
}

#[test]
fn utf16_crosses_chunks_and_preserves_scalar_and_byte_counts() {
    for enc in ["UTF-16 LE", "UTF-16 BE"] {
        for before in 1..=4 {
            let offset = CHUNK - before - 4;
            let mut bytes = vec![0; offset];
            bytes.extend(wide("Hi🌿世界!", enc));
            let (_f, doc) = fixture(&bytes);
            let opts = json!({"encoding":enc,"max":3,"text":"i🌿世"});
            let result = strings(&doc, &Control::default(), &opts, 2).unwrap();
            assert_eq!(
                result.rows,
                [json!({
                    "encoding":enc,"offset":offset.to_string(),"value":"Hi🌿",
                    "bytes":"14","length":"6","truncated":true
                })]
            );
        }
    }
}

#[test]
fn utf16_orders_both_alignments_before_applying_the_limit() {
    for enc in ["UTF-16 LE", "UTF-16 BE"] {
        let mut bytes = vec![0];
        bytes.extend(wide("First", enc));
        bytes.extend([0; 3]);
        bytes.extend(wide("Second", enc));
        bytes.extend([0; 3]);
        bytes.extend(wide("Third", enc));
        let (_f, doc) = fixture(&bytes);
        let opts = json!({"encoding":enc});
        for limit in 0..=3 {
            let result = strings(&doc, &Control::default(), &opts, limit).unwrap();
            assert_eq!(result.incomplete, limit < 3);
            let positions: Vec<_> = result
                .rows
                .iter()
                .map(|r| (r["offset"].as_str().unwrap(), r["value"].as_str().unwrap()))
                .collect();
            assert_eq!(
                positions,
                [("1", "First"), ("14", "Second"), ("29", "Third")][..limit]
            );
        }
    }
}

#[test]
fn utf16_unpaired_surrogates_terminate_only_their_own_run() {
    for enc in ["UTF-16 LE", "UTF-16 BE"] {
        let mut bytes = vec![0];
        for (text, invalid) in [("first", 0xd800u16), ("second", 0xdc00), ("third", 0xd801)] {
            bytes.extend(wide(text, enc));
            bytes.extend(if enc.ends_with("LE") {
                invalid.to_le_bytes()
            } else {
                invalid.to_be_bytes()
            });
        }
        let (_f, doc) = fixture(&bytes);
        let out = strings(&doc, &Control::default(), &json!({"encoding":enc}), 3).unwrap();
        assert!(!out.incomplete);
        let strings: Vec<_> = out
            .rows
            .iter()
            .map(|r| (r["value"].as_str().unwrap(), r["bytes"].as_str().unwrap()))
            .collect();
        assert_eq!(
            strings,
            [("first", "10"), ("second", "12"), ("third", "10")]
        );
    }
}

#[test]
fn utf16_prefers_complete_words_over_a_shifted_non_latin_run_at_eof() {
    for enc in ["UTF-16 LE", "UTF-16 BE"] {
        for pad in [0, 1] {
            let mut bytes = vec![0; pad];
            bytes.extend(wide("你好世界", enc));
            let (_f, doc) = fixture(&bytes);
            let out = strings(&doc, &Control::default(), &json!({"encoding":enc}), 2).unwrap();
            assert_eq!(out.rows.len(), 1);
            assert_eq!(out.rows[0]["offset"], pad.to_string());
            assert_eq!(out.rows[0]["value"], "你好世界");
        }
    }
}
