# Contributing

Read [the architecture](docs/ARCHITECTURE.md), [security model](docs/SECURITY.md) and [development commands](docs/DEVELOPMENT.md) first. Keep core algorithms independent of Tauri. Use bounded reads, checked arithmetic, cooperative cancellation and explicit errors. A new provider must declare compatibility and limits, handle closing a document, and work offline.

Include regression tests and benign, redistributable fixtures. Do not commit samples from user machines, local databases, generated executables, profiles or logs. Check Rust formatting, Clippy, workspace tests, TypeScript, ESLint, Vitest, Playwright and the relevant native path. Update both lockfiles when dependency changes affect them. Run `pnpm exec node scripts/notices.mjs` on the Windows build host to regenerate bundled notices after installing dependencies and populating the Cargo cache.

Document changes to IPC, localization, privacy or storage. Include reproducible measurements for performance claims. Keep external communication, executable modification, process inspection and AI runtimes out of this project scope.
