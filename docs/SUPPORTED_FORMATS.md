# Supported input

On Windows, Digital Signature uses offline WinVerifyTrust for embedded PE signatures. A file reported as “No embedded signature” may still be signed through a Windows catalog. HexScope does not query catalogs or check revocation.

| Input | Inspection |
| --- | --- |
| Arbitrary regular file, empty, truncated or unrecognized | Metadata, read-only ranges, hash, search, byte analysis, comparison and manual disassembly when there are bytes |
| PE32 / PE32+ | DOS and COFF fields, optional header subset, directory descriptors, section data, symbols, bounded resource tree and Windows trust status |
| ELF32 / ELF64 | ELF fields, program and section header summaries, sections and available dynamic symbols |
| Thin Mach-O | Common header fields, sections, segments and available symbols via object |
| PNG, PDF, ZIP | Magic detection and generic inspection |

Architecture and endian metadata require successful parsing. A signature match at byte zero is only a candidate. Malformed structured inputs retain generic viewing. Mach-O universal containers, complete relocation information and exhaustive format-specific fields are outside current coverage. Section percentages are suppressed for detected overlaps or invalid spans. PE resources currently use a conventional .rsrc section with at most 1 MiB of directory data, depth four and at most 2048 tree nodes. Text and byte previews are bounded. Manifest text is never mounted as HTML. Icons are identified and shown as raw bytes.

The binary map marks PE padding only after checking zero-filled bytes between virtual and raw size. Verification is limited to 64 KiB per section and 1 MiB total. Unknown gaps remain unclassified. Tests construct PE32, big-endian ELF32, ELF64 and a thin x86-64 Mach-O header in memory, and parse a host-built PE32+ test executable on Windows. These small fixtures do not establish coverage of arbitrary real-world binaries.

Symbol tables are capped at 4096 imports and 4096 exports. Sections are capped at 1024. Header table details show at most 256 records of each kind. The object reader has a 32 MiB logical request budget. Some valid large objects can fall back to raw inspection or generate warnings.
