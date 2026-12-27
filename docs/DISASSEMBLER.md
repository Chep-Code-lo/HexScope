# Linear disassembly

Capstone Rust bindings 0.14 (MIT) build the C library locally with the x86, ARM and AArch64 backends. No system DLL search or Python runtime is used. The selected region is data until the user explicitly requests decoding. The architecture comes from object metadata where available. Raw data requires manual input.

Select a section or byte, open Disassembler and choose Decode here. X86 supports Intel and AT&T. ARM, Thumb and ARM64 use their own syntax. A unique section maps a file position to an address. Decoding stops at the next section boundary or the end of the mapped span. Raw alignment slack beyond PE virtual size has no inferred virtual address. Ambiguous or unmapped positions use the file offset as the display base, with a warning. Treat all addresses as an interpretation, particularly in relocatable files.

Each job reads at most 8192 bytes and emits at most 512 rows. Batches check cancellation. Next starts immediately after the last decoded instruction. A failed decode stops and shows raw bytes. No heuristic instruction resynchronization, patching or execution occurs. Jumping into the middle of an instruction can produce a valid but irrelevant sequence. The hex pane and inspector share one selection. Use the context menu for row, offset, address, bytes and bookmark operations. Search and sorting apply to the current window.

Enable Learning mode before decoding. Capstone instruction details supply operand categories and explicit register names, including memory address registers. Syntax notes and the instruction glossary in src/features/learning.tsx are local and intentionally limited. It does not model control flow or runtime register values.
