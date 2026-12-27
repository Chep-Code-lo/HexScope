# Kế hoạch kiểm toán HexScope

Ngày 27-12-2026, nhánh `main` tại `5304b1a` đồng bộ với `origin/main`. Git sạch khi bắt đầu. Giữ nguyên phiên desktop của người dùng, dữ liệu ứng dụng và các file nguồn được kiểm tra. Không commit, push, đổi engine hoặc giới hạn phân tích.

| Giai đoạn | Công việc và tiêu chí đối chiếu |
| --- | --- |
| 0 | Đọc tài liệu và kiểm kê mã Rust, Tauri, React, script, schema, lockfile. Lưu snapshot Git riêng để đo lại sau khi sửa |
| 1 | Chạy các kiểm tra gốc. Đo riêng Rust release, ứng dụng release, WebView2 debug và trình duyệt |
| 2–3 | Ưu tiên bảo toàn phiên và ghi chú, chọn đúng dữ liệu, hủy tác vụ, đóng handle, thu hồi cache, xử lý lỗi xuất |
| 4–6 | Đo đọc theo khoảng và IPC, khóa và cấp phát, module tải theo nhu cầu, render bảng, Hex, Assembly, canvas, đồng bộ Inspector |
| 7–8 | Giữ bố cục và bảng màu, kiểm tra tương tác bàn phím, DPI mô phỏng, nhãn, lỗi, trạng thái trống. Giữ hai package nếu chưa có bằng chứng nên tách |
| 9 | Regression tests theo finding, bộ test gốc, 100 vòng mở đọc đóng, 10 tab, đổi cài đặt, hủy job, đuôi file 5 GiB |
| 10 | Build và smoke test tài nguyên đóng gói. Đối chiếu số liệu và ghi giới hạn, những bước cần thiết trước beta |

Mỗi lỗi đã xác nhận có mã, mức độ, vị trí, nguyên nhân, tác động, cách xử lý và kiểm tra. P0 là sai dữ liệu hoặc nguy cơ mất dữ liệu, P1 là lỗi vòng đời hoặc nghẽn nghiêm trọng, P2 là lãng phí quan sát được, P3 là tính nhất quán và khả năng sử dụng. Kết quả thử nghiệm dùng fixture cục bộ. Không cấp WebView quyền đọc đường dẫn mới.

Kết quả tổng hợp tại [báo cáo](OPTIMIZATION_REPORT.md), [findings](AUDIT_FINDINGS.md), [baseline](PERFORMANCE_BASELINE.md), [regression](REGRESSION_REPORT.md) và [nhật ký](AUDIT_PROGRESS.md).

## Kiểm kê tại mốc Git

133 đường dẫn do Git theo dõi, gồm 102 file văn bản first-party, tài liệu, cấu hình và lockfile trong danh mục dưới. Trong đó có 70 file mã, fixture kỹ thuật và tài nguyên giao diện dạng text gồm 32 Rust, 25 TS/TSX, 3 CSS, 3 MJS, 2 PowerShell, 1 JavaScript, 1 HTML, 1 SQL, 1 SVG và 1 YAR. 31 đường dẫn còn lại là ảnh, biểu tượng, font và thông báo giấy phép bên thứ ba. Hai lockfile được đọc bằng trình phân tích phụ thuộc. Không tính từng package trung gian như mã do dự án viết. Có đủ toàn bộ tài liệu bắt buộc cho audit.

- Cargo workspace gồm `hexscope-core` và `hexscope`. Nghiệp vụ và SQLite độc lập với Tauri. Tầng adapter chứa quyền chọn file, handle theo UUID, khóa, event và IPC. Registry tĩnh trong `modules.rs`. Không tách thêm crate vì chưa có bằng chứng cải thiện thời gian build, khả năng tái sử dụng hoặc cô lập phụ thuộc. Hai manifest chia sẻ dependency qua Cargo workspace. Không nâng hàng loạt phiên bản. Tempfile có sẵn trong lock và phạm vi test, nay dùng khi lưu báo cáo.
- 11 dependency giao diện lúc chạy gồm `@fontsource-variable/inter`, `@fontsource-variable/jetbrains-mono`, `@radix-ui/react-dialog`, `@radix-ui/react-context-menu`, `@tanstack/react-virtual`, `@tauri-apps/api`, `lucide-react`, `motion`, `react`, `react-dom`, `zustand`. 20 dependency phát triển gồm `@eslint/js`, `@playwright/test`, `@tailwindcss/vite`, `@tauri-apps/cli`, `@testing-library/react`, `@testing-library/user-event`, `@types/node`, `@types/react`, `@types/react-dom`, `@vitejs/plugin-react`, `eslint`, `eslint-plugin-react-hooks`, `globals`, `jsdom`, `prettier`, `tailwindcss`, `typescript`, `typescript-eslint`, `vite`, `vitest`. Các subset WOFF2 phục vụ UI, bản TTF cho PDF và giấy phép vẫn đi kèm ứng dụng. Không tải từ CDN.
- SQLite schema v1 giữ nguyên các bảng workspaces, workspace_files, recent_files, sessions, application_settings, bookmarks và collections. Notes dùng body trong bookmarks. Hai index tường minh recent_by_date và by_file phù hợp sắp xếp và lọc hiện tại. Không thay schema, không xóa database. Không lưu bản sao file hoặc mọi chuỗi trích xuất vào SQLite.
- Kiểm tra 24 command và các listener trong [kiểm kê IPC](IPC_INVENTORY.md). Tách kết quả job còn giữ ở Rust khỏi bộ nhớ cache byte của WebView. Giới hạn 32 tài liệu, 32 job đang chờ hoặc chạy, 64 job còn giữ. Phía giao diện chỉ lưu dữ liệu trang, metadata và trạng thái. Có chi phí lưu Structure của mỗi tab, chưa có đo heap riêng của parser.
- Kiểm tra dev và release tách biệt. Test Rust với SQLite tạm, fixture nội bộ, React Testing Library, Vitest, Playwright, smoke WebView2, idle, profile và harness mới. Tình trạng chi tiết trong [báo cáo hồi quy](REGRESSION_REPORT.md).

<details><summary>102 file trong phạm vi đọc và kiểm kê, theo snapshot gốc</summary>

- `.editorconfig`
- `.gitattributes`
- `.gitignore`
- `AGENTS.md`
- `CHANGELOG.md`
- `CONTRIBUTING.md`
- `Cargo.lock`
- `Cargo.toml`
- `LICENSE`
- `README.md`
- `crates/hexscope-core/Cargo.toml`
- `crates/hexscope-core/examples/export.rs`
- `crates/hexscope-core/examples/profile.rs`
- `crates/hexscope-core/src/analysis.rs`
- `crates/hexscope-core/src/disasm.rs`
- `crates/hexscope-core/src/file.rs`
- `crates/hexscope-core/src/formats.rs`
- `crates/hexscope-core/src/jobs.rs`
- `crates/hexscope-core/src/lib.rs`
- `crates/hexscope-core/src/map.rs`
- `crates/hexscope-core/src/metrics.rs`
- `crates/hexscope-core/src/modules.rs`
- `crates/hexscope-core/src/pdf.rs`
- `crates/hexscope-core/src/report.rs`
- `crates/hexscope-core/src/resources.rs`
- `crates/hexscope-core/src/schema.sql`
- `crates/hexscope-core/src/signature.rs`
- `crates/hexscope-core/src/storage.rs`
- `crates/hexscope-core/src/strings.rs`
- `crates/hexscope-core/src/yara.rs`
- `crates/hexscope-core/tests/analysis.rs`
- `crates/hexscope-core/tests/core.rs`
- `crates/hexscope-core/tests/disasm.rs`
- `crates/hexscope-core/tests/formats.rs`
- `crates/hexscope-core/tests/lifecycle.rs`
- `crates/hexscope-core/tests/persistence.rs`
- `crates/hexscope-core/tests/portable_formats.rs`
- `crates/hexscope-core/tests/scan_report.rs`
- `crates/hexscope-core/tests/yara.rs`
- `docs/ARCHITECTURE.md`
- `docs/DEVELOPMENT.md`
- `docs/DISASSEMBLER.md`
- `docs/IPC.md`
- `docs/MODULES.md`
- `docs/PERFORMANCE.md`
- `docs/PROGRESS.md`
- `docs/ROADMAP.md`
- `docs/SECURITY.md`
- `docs/SUPPORTED_FORMATS.md`
- `docs/USER_GUIDE.md`
- `docs/YARA.md`
- `eslint.config.js`
- `index.html`
- `package.json`
- `playwright.config.ts`
- `pnpm-lock.yaml`
- `pnpm-workspace.yaml`
- `scripts/idle.ps1`
- `scripts/native-check.mjs`
- `scripts/notices.mjs`
- `scripts/process-tree.ps1`
- `scripts/release-check.mjs`
- `src-tauri/Cargo.toml`
- `src-tauri/build.rs`
- `src-tauri/capabilities/main.json`
- `src-tauri/src/commands.rs`
- `src-tauri/src/export.rs`
- `src-tauri/src/main.rs`
- `src-tauri/src/state.rs`
- `src-tauri/tauri.conf.json`
- `src/assets/mark.svg`
- `src/components/Data.tsx`
- `src/components/Home.tsx`
- `src/components/Shell.tsx`
- `src/features/Charts.tsx`
- `src/features/Diff.tsx`
- `src/features/Inspection.tsx`
- `src/features/Manage.tsx`
- `src/features/Notices.test.tsx`
- `src/features/Notices.tsx`
- `src/features/Overview.tsx`
- `src/features/StructureTree.tsx`
- `src/features/features.css`
- `src/features/hex/Hex.tsx`
- `src/features/hex/cache.test.ts`
- `src/features/hex/cache.ts`
- `src/features/hex/hex.css`
- `src/features/learning.tsx`
- `src/lib/i18n.ts`
- `src/lib/ipc.ts`
- `src/lib/types.ts`
- `src/main.tsx`
- `src/shell.test.tsx`
- `src/stores/state.test.ts`
- `src/stores/state.ts`
- `src/styles.css`
- `tests/e2e/shell.spec.ts`
- `tests/fixtures/README.md`
- `tests/fixtures/learning.yar`
- `tests/fixtures/sample.txt`
- `tsconfig.json`
- `vite.config.ts`

</details>
