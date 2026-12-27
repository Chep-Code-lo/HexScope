//! Static PDF with an embedded OFL font and Unicode mapping. No actions or links.
use crate::{
    Error, Result,
    report::{Part, Results},
};
use pdf_writer::{
    Content, Finish, Name, Pdf, Rect, Ref, Str,
    types::{CidFontType, FontFlags, SystemInfo, UnicodeCmap},
};
use serde_json::Value;
use std::collections::BTreeMap;

const FONT: &[u8] = include_bytes!("../assets/JetBrainsMono-Regular.ttf");
const LINES: usize = 53;
pub fn render(
    report: &Value,
    outputs: &Results,
    check: &mut impl FnMut() -> Result<()>,
) -> Result<Vec<u8>> {
    let font =
        ttf_parser::Face::parse(FONT, 0).map_err(|_| Error::Internal("report font".into()))?;
    let mut lines = vec![];
    let mut next_check = 0;
    crate::report::printable(report, outputs, |part| {
        if lines.len() >= next_check {
            check()?;
            next_check = lines.len() + LINES * 8;
        }
        let text = match part {
            Part::Heading(k) => {
                if !lines.is_empty() && !lines.len().is_multiple_of(LINES) {
                    lines.push((false, String::new()));
                }
                if lines.len() % LINES == LINES - 1 {
                    lines.push((false, String::new()));
                }
                lines.push((true, k.to_owned()));
                return Ok(());
            }
            Part::End => return Ok(()),
            Part::Body(text) => text,
        };
        for line in text.lines() {
            let mut part = String::new();
            let mut width = 0;
            for ch in line.chars() {
                if width == 96 {
                    lines.push((false, std::mem::take(&mut part)));
                    width = 0
                }
                if font.glyph_index(ch).is_some() {
                    part.push(ch)
                } else {
                    return Err(Error::UnsupportedFormat(format!(
                        "PDF font lacks U+{:04X}. Use HTML or JSON.",
                        ch as u32
                    )));
                }
                width += 1;
                if lines.len() > LINES * 400 {
                    return Err(Error::Limit("400 PDF pages".into()));
                }
            }
            lines.push((false, part));
        }
        Ok(())
    })?;
    let count = lines.len().div_ceil(LINES);
    if count == 0 || count > 400 {
        return Err(Error::Limit("1–400 PDF pages".into()));
    }
    let mut pdf = Pdf::new();
    let r = Ref::new;
    let font_name = Name(b"JetBrainsMono-Regular");
    let info = SystemInfo {
        registry: Str(b"Adobe"),
        ordering: Str(b"Identity"),
        supplement: 0,
    };
    pdf.catalog(r(1)).pages(r(2));
    pdf.pages(r(2))
        .kids((0..count).map(|n| r(10 + 2 * n as i32)))
        .count(count as i32);
    pdf.type0_font(r(3))
        .base_font(font_name)
        .encoding_predefined(Name(b"Identity-H"))
        .descendant_font(r(4))
        .to_unicode(r(7));
    pdf.cid_font(r(4))
        .subtype(CidFontType::Type2)
        .base_font(font_name)
        .system_info(info)
        .font_descriptor(r(5))
        .cid_to_gid_map_predefined(Name(b"Identity"))
        .default_width(600.);
    let bbox = font.global_bounding_box();
    pdf.font_descriptor(r(5))
        .name(font_name)
        .flags(FontFlags::from_bits_retain(5))
        .bbox(Rect::new(
            bbox.x_min as f32,
            bbox.y_min as f32,
            bbox.x_max as f32,
            bbox.y_max as f32,
        ))
        .ascent(font.ascender() as f32)
        .descent(font.descender() as f32)
        .cap_height(font.capital_height().unwrap_or(730) as f32)
        .italic_angle(0.)
        .stem_v(80.)
        .font_file2(r(6));
    pdf.stream(r(6), FONT)
        .pair(Name(b"Length1"), FONT.len() as i32);
    let mut glyphs = BTreeMap::new();
    for (i, block) in lines.chunks(LINES).enumerate() {
        if i.is_multiple_of(8) {
            check()?;
        }
        let page_id = 10 + 2 * i as i32;
        let mut page = pdf.page(r(page_id));
        page.parent(r(2))
            .media_box(Rect::new(0., 0., 595., 842.))
            .contents(r(page_id + 1));
        page.resources().fonts().pair(Name(b"F"), r(3));
        page.finish();
        let mut content = Content::new();
        let mut print = |s: &str, x: f32, y: f32, pt: f32, accent: bool| {
            if accent {
                content.set_fill_rgb(0.07, 0.32, 0.61);
            } else {
                content.set_fill_rgb(0.1, 0.16, 0.23);
            }
            let mut data = Vec::with_capacity(s.len() * 2);
            for ch in s.chars() {
                if let Some(g) = font.glyph_index(ch) {
                    glyphs.insert(g.0, ch);
                    data.extend(g.0.to_be_bytes())
                }
            }
            content
                .begin_text()
                .set_font(Name(b"F"), pt)
                .next_line(x, y)
                .show(Str(&data))
                .end_text();
        };
        print("HexScope   /   Analysis report", 36., 795., 15., true);
        print(&format!("{} / {count}", i + 1), 480., 796., 9., false);
        for (j, (heading, line)) in block.iter().enumerate() {
            print(
                line,
                36.,
                763. - j as f32 * 13.5,
                if *heading { 10. } else { 8.8 },
                *heading,
            )
        }
        pdf.stream(r(page_id + 1), &content.finish());
    }
    let mut cmap = UnicodeCmap::new(
        Name(b"HexScopeUnicode"),
        SystemInfo {
            registry: Str(b"Adobe"),
            ordering: Str(b"UCS"),
            supplement: 0,
        },
    );
    for (g, ch) in glyphs {
        cmap.pair(g, ch)
    }
    pdf.stream(r(7), &cmap.finish());
    Ok(pdf.finish())
}
#[test]
fn unicode_report() {
    let data = render(
        &serde_json::json!({"name":"Kiểm tra","notes":"<script>"}),
        &Results::new(),
        &mut || Ok(()),
    )
    .unwrap();
    assert!(data.starts_with(b"%PDF-"));
    assert!(data.windows(10).any(|v| v == b"/ToUnicode"));
    assert!(!data.windows(11).any(|v| v == b"/JavaScript"))
}
