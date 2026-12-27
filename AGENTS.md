# HexScope

Build a local, read-only file inspector. Never execute a sample, resolve its imports on the host, load third-party DLLs, upload data, add telemetry or include an AI runtime. Use benign, reproducible fixtures.

Keep analysis and storage in Rust crates independent of Tauri. Commands authorize opaque IDs and delegate work. Use checked u64 ranges, decimal strings on JSON boundaries, bounded pages, cooperative cancellation and bounded CPU concurrency. Treat file names, metadata and rules as untrusted. Keep desktop permissions minimal. Do not allow renderer-supplied paths.

Use stable Rust, typed errors, rustfmt, Clippy without warnings, strict TypeScript, pnpm and local fonts. Add translations in English and Vietnamese. Test changes including failures and cancellation before updating docs/PROGRESS.md. Never claim unmeasured performance. Run cargo fmt --all -- --check, cargo check --workspace, cargo clippy --workspace --all-targets -- -D warnings, cargo test --workspace, pnpm lint, pnpm typecheck, pnpm test and pnpm build. Verify desktop separately with pnpm tauri dev and pnpm tauri build. Commit lockfiles. Do not publish automatically.

Use the revised milestones in docs/ROADMAP.md. Keep Capstone, YARA-X and the internal provider registry operational. Only decode regions explicitly requested, preserve instruction boundaries and stop when no mapping can be established safely. Never split YARA input into independent scans. Keep external includes disabled and preserve the last valid collection on a failed refresh. Test through scripts/native-check.mjs after building the debug executable. Stop the debug host before verifying the bundled WebView2 app with scripts/release-check.mjs.

Use the existing two-package workspace. Put reusable algorithms and tests in crates/hexscope-core, native permissions and IPC in src-tauri, and interaction and rendering in src. Preserve English and Vietnamese translations. Favor bounded intermediate results and explicit incomplete indicators. Do not run heavy work in a React component or an async runtime thread. Preserve project-owned fixture provenance and keep personal paths out of committed artifacts.
