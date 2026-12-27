# Local fixtures

`sample.txt` and `learning.yar` were written for this repository. The text includes non-ASCII characters. The UTF-8 sequence for Scope starts at file offset 3. One rule recognizes the sample's text and another checks for an empty file. They are examples for teaching rule matching. No external signature feed or third-party sample is required.

The Rust tests build fixtures in temporary directories and remove them when closed. See `crates/hexscope-core/tests`.

| File | Data created or read |
| --- | --- |
| core.rs, lifecycle.rs | Empty and one-byte data, uniform and deterministic byte sequences, invalid ranges, a temporary 5 GiB + 1 byte file with a final marker and job synchronization |
| formats.rs, portable_formats.rs | The Rust test executable already built for the host, a minimal PE32 with read-only data, malformed variants, ELF32 big-endian, ELF64 and thin Mach-O |
| analysis.rs | Published digest vectors for abc, a complete byte alphabet, text split across buffer boundaries, and pairs of files with known changes |
| disasm.rs | Short CPU teaching sequences for x86, ARM, Thumb and AArch64. Only Capstone reads them |
| yara.rs, scan_report.rs | Locally written rules, duplicate declarations, a rejected include, changing versions, cancellation and report ownership |
| persistence.rs | A local SQLite database, notes containing spreadsheet and HTML special characters, and an unsigned host-built test executable |

The native test harness inspects its own debug host file as bytes and supplies a temporary last-byte fixture. It never launches a document selected for inspection. The sample files contain no secrets. Keep these fixtures synthetic and avoid adding real suspect files to source control.
