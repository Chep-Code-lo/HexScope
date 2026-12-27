# Roadmap

0. Environment, toolchain, documentation
1. Desktop shell, tokens, navigation and localization
2. Rust file engine, IPC, cache and job lifecycle
3. Hex, data inspector, range reads and large-file checks
4. PE, ELF and Mach-O structure and symbols
5. Checksums, strings, entropy, histogram and byte map
6. Capstone disassembly and instruction learning
7. Local YARA-X rules and scans
8. Resources, signatures and offset diff
9. Learning, annotations, workspaces and SQLite
10. Built-in module registry
11. JSON, HTML, CSV and local PDF where feasible
12. Performance measurement and optimization
13. Accessibility, polish and split layout
14. Full verification, packaging and documentation

## Acceptance work after the first Windows test build

Use [PROGRESS.md](PROGRESS.md) for the status of every milestone. Continue with lower idle memory, repeatable first-paint and peak-memory measurements, larger rule suites, more PE resource and timestamp metadata, additional format fixtures, keyboard and screen-reader review, explicit high-DPI validation, a clean offline installer test and a Linux build. The current static registry covers job providers. Additional categories can be registered when their APIs and isolation tests are ready.

## Beyond this release
An optional AI Assistant could consume a redacted report to explain results or summarize them in natural language. It would be removable, disabled by default, require explicit consent, support a local model provider and user-controlled data sharing, exclude raw bytes by default and never modify primary results. No such runtime is included.
