# Nhật ký audit · 27-12-2026

Đã thực hiện đến **phase 10**. Bản build Windows dành cho kiểm thử nội bộ. Chưa phát hành. Git `main` tại `5304b1a`, sạch trước audit. Không commit hoặc push. Không đóng tiến trình HexScope ban đầu, không cài bản mới lên dữ liệu người dùng.

| Phase | Thực hiện | Bằng chứng |
| --- | --- | --- |
| 0 | Kiểm kê và đọc mã, cấu hình, workspace, tài liệu, lockfile | [Danh mục](AUDIT_PLAN.md) và [24 IPC](IPC_INVENTORY.md) |
| 1 | Lưu snapshot, chạy kiểm tra gốc, thiết lập đo ghép | [Baseline](PERFORMANCE_BASELINE.md). Lỗi khóa NSIS ở lần gốc được ghi nhận |
| 2–3 | Vòng đời tài liệu, phiên, ghi chú, đóng cửa sổ, scan cũ, hàng đợi, cache | [Rust](RUST_REVIEW.md), [SQLite và state](STORAGE_REVIEW.md) |
| 4–6 | Hạn chế khóa/cấp phát, gom IPC, tải theo nhu cầu, render viewer và biểu đồ | [Viewer](VIEWER_REVIEW.md) và [đối chiếu IPC](IPC_INVENTORY.md) |
| 7–8 | Sửa tương phản, focus, nhãn, tách NoteEditor, kiểm tra tương thích | [Phát hiện](AUDIT_FINDINGS.md) |
| 9 | Regression, A–E, so sánh Core, WebView2, Chromium và release | [Kết quả](REGRESSION_REPORT.md) |
| 10 | Build production với identifier gốc, kiểm tra PE và SHA-256, chép artifact sang target/audit-release | [Báo cáo cuối](OPTIMIZATION_REPORT.md) |

## Trạng thái kiểm chứng

- 43 mục có bằng chứng. 41 mục đã sửa, A09 và A10 còn mở. 48 Rust, 47 Vitest, 22 Playwright đạt. fmt, check, Clippy với -D warnings, lint, typecheck, build frontend, cargo build workspace, pnpm tauri build và git diff --check đạt.
- IPC 64 KiB 90 mẫu median/P95 3,60/4,40 → 3,10/3,80 ms. Assembly P95 23,70 → 14,10 ms, Hex 16 B 10,60 → 11,20 ms. RAM private idle release 212,01 → 207,13 MiB, mục tiêu 180 chưa đạt. Notes và Inspector tăng P95 khi UI bận. Các mốc debug có CDP không so trực tiếp với release.
- Build production nằm trong `.local/audit/target/release`, bản giao tại `target/audit-release` cùng `SHA256SUMS.txt`. Lần build dùng hồ sơ riêng và smoke release không sửa database người dùng. Không chạy setup. Không có thay đổi schema hoặc phiên bản engine.
- Còn thiếu thử nghiệm Windows DPI thật 125/150%, kéo thả Explorer, volume đầy, ACL thật, cài/gỡ và nâng cấp, đo peak liên tục và tách thời gian từng lớp IPC. Chưa kiểm thử Linux hoặc macOS. Không có lỗi chặn build còn mở.

## Tái hiện và bước tiếp theo

Giữ nguyên bản hiện có trước khi áp dụng thêm thay đổi. Khi không chạy Vite khác, chạy `cargo build --workspace` rồi `node scripts/audit-native.mjs repeat`. Trong workspace này có thể dùng `node scripts/audit-summary.mjs before-paired repeat`. Lượt gốc, trung gian và cuối lần lượt là `before-paired`, `after-paired` và `optimized`. Kết quả, log và snapshot đang ở `.local/audit`. Nếu đổi máy, tái tạo bản gốc theo [hướng dẫn](PERFORMANCE_BASELINE.md). Đo lại trên Windows sạch với các tác vụ nền tối thiểu, sau đó phân rã A09/A10 theo tiến trình và từng chặng, xác nhận cài đặt trên VM trước khi cân nhắc Public Beta.

## File thay đổi ngoài thư mục audit

- `Cargo.lock`
- `crates/hexscope-core/Cargo.toml`
- `crates/hexscope-core/src/file.rs`
- `crates/hexscope-core/src/jobs.rs`
- `crates/hexscope-core/src/lib.rs`
- `crates/hexscope-core/src/modules.rs`
- `crates/hexscope-core/src/report.rs`
- `crates/hexscope-core/src/storage.rs`
- `crates/hexscope-core/src/yara.rs`
- `docs/IPC.md`
- `scripts/native-check.mjs`
- `scripts/process-tree.ps1`
- `scripts/release-check.mjs`
- `src-tauri/Cargo.toml`
- `src-tauri/src/commands.rs`
- `src-tauri/src/export.rs`
- `src-tauri/src/main.rs`
- `src-tauri/src/state.rs`
- `src/components/Data.tsx`
- `src/components/Home.tsx`
- `src/components/Shell.tsx`
- `src/features/Charts.tsx`
- `src/features/Diff.tsx`
- `src/features/Inspection.tsx`
- `src/features/Manage.tsx`
- `src/features/Overview.tsx`
- `src/features/StructureTree.tsx`
- `src/features/features.css`
- `src/features/hex/Hex.tsx`
- `src/features/hex/cache.test.ts`
- `src/features/hex/cache.ts`
- `src/lib/i18n.ts`
- `src/lib/ipc.ts`
- `src/main.tsx`
- `src/stores/state.test.ts`
- `src/stores/state.ts`
- `src/styles.css`
- `tests/e2e/shell.spec.ts`
- `crates/hexscope-core/examples/audit.rs`
- `crates/hexscope-core/tests/job_safety.rs`
- `crates/hexscope-core/tests/storage_safety.rs`
- `scripts/audit-native.mjs`
- `scripts/audit-summary.mjs`
- `src-tauri/src/state/tests.rs`
- `src/components/Data.test.tsx`
- `src/components/Lifecycle.test.tsx`
- `src/features/Manage.test.tsx`
- `src/features/NoteEditor.tsx`
- `src/features/viewers.test.tsx`
- `src/lib/rowRange.ts`
