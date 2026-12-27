# Development

Use Rust stable MSVC x64, Visual Studio Build Tools with the C++ workload and Windows SDK, WebView2 Evergreen, Node 24 and pnpm 12 on Windows. No Python sidecar, database service, API keys or separate YARA/Capstone installation is needed. Initial dependency resolution and provisioning NSIS on the build machine require an existing cache or a network connection.

Run from the workspace root.

~~~sh
pnpm install --frozen-lockfile
pnpm tauri dev
pnpm typecheck
pnpm lint
pnpm test
pnpm e2e
pnpm build
cargo fmt --all -- --check
cargo check --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm tauri build
~~~

Use pnpm format for TypeScript and cargo fmt --all for Rust. Keep lockfiles. pnpm dev serves only the renderer on localhost port 1420. It has no host privileges. Close any existing Vite process on that port before starting the Tauri CLI. pnpm e2e reuses Vite or starts it. Playwright uses installed Edge on Windows and Chromium elsewhere.

## Native automated verification

Build the debug executable with cargo build --workspace, run pnpm dev, then node scripts/native-check.mjs in another terminal. The script launches the local debug executable with an isolated test profile, supplies explicit benign input paths and attaches Playwright to its WebView2 instance on loopback. This diagnostic port is only enabled in the spawned process. Keep at least 6 GiB available for the temporary end-offset fixture. The script writes screenshots and timing samples under .local/native. It does not require production test hooks for granting arbitrary paths. The test profile retains the generated workspace history independently from real usage.

On Windows use `$env:HEXSCOPE_MEASURE_TREE = "1"` before `node scripts/native-check.mjs` to capture process-tree samples at the screenshot checkpoints. This writes `.local/native/memory.json`. Remove the session variable afterwards with `Remove-Item Env:HEXSCOPE_MEASURE_TREE`. Sampling adds overhead between screens. The IPC probe measures a warm, separately authorized handle directly through the frontend client.

For release smoke verification close the debug window, stop Vite and run `node scripts/release-check.mjs` after packaging. The test starts the release executable, checks bundled navigation, loads the local license file, opens Settings, and saves images in `.local/release`. Like the debug automation it enables a loopback debug port only on the test child. Do not rebuild an executable while testing that same executable on Windows. Close all test windows before the standalone idle measurement with `./scripts/idle.ps1`.

Regenerate dependency metadata and available upstream license texts on the Windows build host with `pnpm exec node scripts/notices.mjs`. The local registry and package store must be populated. Review upstream redistribution terms before a public release.

## Packaging

The Windows build targets NSIS x64. WebView2 must already be installed because the installer does not fetch a runtime. The executable and installer are unsigned development artifacts. The Linux host requires GTK, WebKitGTK 4.1, appindicator, OpenSSL, librsvg, patchelf and the standard C/C++ compiler toolchain. From a prepared host use pnpm tauri build --bundles deb. Linux and macOS bundles have not been verified in this Windows workspace.

## CLI example

~~~sh
cargo run --example export -- tests/fixtures/sample.txt sample.pdf
~~~

Choose a new .pdf, .json or .html path. The example uses the same read-only engine, hash jobs and report writers as the desktop app.
