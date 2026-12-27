# Hồi quy và kiểm tra chất lượng

Ngày 27-12-2026. Windows 11 x64. Mốc trước là log audit 1 đã đối chiếu tại `9ce0a9b`. Mốc sau là lần chạy trên mã trong workspace. Không thay dependency, lockfile, profile release, schema hoặc thuật toán phân tích để đạt chỉ tiêu.

| Bộ kiểm tra | Trước | Sau | Kết quả |
|---|---:|---:|---|
| `cargo test --workspace` | 48 | 59 | PASS, 15 nhóm kết quả, 0 failed |
| `pnpm test` | 47 | 55 | PASS, 8 file Vitest |
| `pnpm e2e` | 22 | 22 | PASS, Playwright Chromium, 36,4 s lượt cuối |
| Tổng kiểm thử sản phẩm | 117 | 136 | PASS, thêm 19, không bỏ test cũ |
| `node --test scripts/summarize-memory.test.mjs` | N/A | 5 | PASS, tách khỏi tổng sản phẩm |

## Kiểm tra build và desktop

| Lệnh | Kết quả | Bằng chứng trong `.local/phase2/` |
|---|---|---|
| `cargo fmt --all -- --check` | PASS | `final-rust.status`, 0,72 s |
| `cargo check --workspace` | PASS | `final-rust.status`, 4,14 s |
| `cargo clippy --workspace --all-targets -- -D warnings` | PASS | `final-rust.status`, 10,55 s |
| `cargo test --workspace` | PASS | `final-rust3.log`, 67,56 s |
| `cargo build --workspace` | PASS | `final-rust4.log`, 15,68 s |
| `pnpm lint`, `pnpm typecheck`, `pnpm test` | PASS | `recheck.status` và `recheck-test.log` sau thay đổi cuối về chuyển tab |
| `pnpm build` | PASS | `final-web3.log` và `production-pack.log`, Tauri chạy lại tsc và Vite khi tạo gói cuối |
| `pnpm e2e` | PASS | `last-e2e.log`, `last-e2e.status`. Có dòng WebServer ELIFECYCLE exit 1 ở lúc kết thúc server. Playwright báo 22 đạt và lệnh cha trả 0. Không tính dòng này là một test ứng dụng lỗi |
| `node scripts/native-check.mjs` | PASS | `native-check.status`, `.local/native/messages.json` rỗng. Kiểm tra riêng trên WebView2 debug |
| `pnpm tauri dev --no-watch --exit-on-panic` | PASS | `dev-native.status` mã 0. `dev-verification.json` xác minh Home phản hồi, nút Open File, đúng cây tiến trình và đóng bình thường trong hồ sơ thử |
| `pnpm tauri build` | PASS | `production-package.status` mã 0, 173,03 s. EXE release và NSIS x64 |
| Smoke release và NSIS | PASS trong phạm vi thử | [Chi tiết từng bước và ngoại lệ](RELEASE_VERIFICATION.md). Không đủ bằng chứng cho nâng version hay DPI 125% và 150% native |

## Phạm vi hồi quy

- `database_profile.rs` kiểm tra thêm file, mở lại, mở nhiều file, giới hạn lịch sử, thứ tự, xóa lịch sử, restore, workspace và đếm statement thực. Chạy SQLite tạm. Ghi ghi chú và lưu session vẫn có test cách ly theo revision, dữ liệu sai không ghi đè bản hợp lệ.
- `state.test.ts` kiểm tra reload Recent, lưu cài đặt, chuyển workspace, response refresh của tab đã đóng, notes cũ trả về sau lần sửa, thay thế job, thu hồi ID trước lần poll cuối và lỗi worker thật. Ca xóa cache tái hiện thông báo lỗi giả trên mã cũ trước khi sửa.
- `viewers.test.tsx` kiểm tra Inspector mới mở, chuyển tab nhanh, dùng chung Promise khi remount, đọc lại khi đã settle, tách dữ liệu của hai tài liệu, pointer cancel và đồng bộ chọn byte. `job_safety.rs` kiểm tra kết quả tới sau yêu cầu hủy.
- Test Rust trong `report.rs` và `pdf.rs` bao phủ Unicode, escape, giữ quyền riêng tư, output thiếu, byte tương thích, giới hạn, hủy, nguồn đóng, lỗi ghi và file đích đã tồn tại. Đo riêng năm định dạng bằng hash trong [REPORT_MEMORY](REPORT_MEMORY.md).
- Playwright kiểm tra giao diện offline và viewport, gồm device scale factor 1,25 và 1,5. WebView2 kiểm tra riêng ở 96 DPI. Dùng 14 ảnh báo cáo layout sau khi sửa. Không dùng kết quả Chromium để xác nhận native scaling.

## Các lần chạy chưa đạt và giới hạn

- Windows từng giữ khóa EXE khi một probe đang chạy. Đã chờ host thử thoát, sau đó build lại thành công. Một lần đo idle, các lần chụp CSP hoặc tìm control trong Sandbox chưa đủ mẫu không được tính đạt. Xem [bộ nhớ](MEMORY_PROFILING.md) và [cài đặt](RELEASE_VERIFICATION.md).
- Lượt profiling có nhãn `ipc-built-final` thực tế dùng frontend development. Bảng phân nhóm đúng theo trace. Một số lượt đo có tải build/VM nền, vẫn giữ mọi số liệu trong [IPC_PROFILING](IPC_PROFILING.md).
- Không thấy hồi quy chức năng trong các test đã chạy. Có chỉ số hiệu năng xấu đi ở một số workload. Chưa chứng minh idle đạt 180 MiB, P95 IPC luôn đạt hoặc không có retention.
