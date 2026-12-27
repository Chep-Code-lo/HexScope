# Desktop IPC

Hợp đồng TypeScript ở `src/lib/ipc.ts` và `src/lib/types.ts`. Danh sách lệnh được đăng ký tường minh tại `src-tauri/src/main.rs`. Chỉ cửa sổ chính có quyền trong `capabilities`. Gọi ứng dụng qua Vite trong browser độc lập sẽ trả về lỗi thiếu desktop runtime khi yêu cầu file.

| Lệnh | Đầu vào và kết quả |
| --- | --- |
| `boot`, `initial` | Cấu hình và phiên. Lệnh thứ hai đọc danh sách `--inspect` do host nhận khi khởi động |
| `pick`, `recent` | Chọn một hoặc nhiều file, hoặc cung cấp khóa workspace đã lưu. Trả metadata cùng UUID |
| `list_recent_files` | Không nhận đối số. Trả tối đa 24 Recent của workspace hiện tại theo thứ tự mở gần nhất. Tái sử dụng truy vấn của boot, không gửi lại settings, session hoặc danh sách workspace |
| `validate`, `refresh`, `release` | Kiểm tra thay đổi, thay handle hoặc đóng tài liệu theo UUID |
| `read` | `id`, `offset` thập phân, `length` từ 0 đến 1.048.576. Phản hồi nhị phân `ArrayBuffer` |
| `inspect` | `id`, `offset`, `little`. Số nguyên và số thực được định dạng ở Rust. Thiếu byte trả về giá trị trống |
| `structure`, `verify` | Kết quả parser có giới hạn và xác minh chữ ký theo nền tảng |
| `adjacent_change` | UUID job diff, offset và hướng. Trả về chỉ số hàng và offset vùng thay đổi trong các kết quả được giữ lại, hoặc null |
| `modules` | Metadata của các provider đăng ký nội bộ |
| `start` | `id`, `kind` và `options` tối đa 16 KiB. Diff có `other` là UUID thứ hai |
| `poll`, `cancel` | `job` là UUID. Có trạng thái Queued, Running, Completed, Failed hoặc Cancelled. Thời lượng tính bằng ms |
| `page` | `job`, `skip`, `take` tối đa 512. Trả summary, total, rows, histogram và incomplete |
| `rules` | list, import, open từ một file rule đã mở, refresh, toggle, rule hoặc remove. Import sử dụng hộp thoại native. Đóng hộp thoại mà không chọn file trả `null` để bảo toàn kết quả quét. Thao tác thay đổi collection thành công trả danh sách mới và hủy kết quả YARA cũ. Collection đã lưu bị lỗi có `compileError`, `enabled: false` và danh sách rule trống. Vẫn cho phép refresh và remove |
| `notes` | Đọc, cập nhật hoặc xóa theo tài liệu và khóa ghi chú |
| `workspace`, `save_session`, `settings` | Quản lý workspace và lưu tùy chọn trong SQLite |
| `clear_cache` | Xóa kết quả đã kết thúc. UI đồng thời xóa cache byte |
| `report` | UUID tài liệu, định dạng, trường, bảng và danh sách job. Hủy hộp thoại trả false |

Sự kiện `opened` và `open-error` xuất phát từ thao tác thả file của hệ điều hành. Các offset 64-bit và kích thước file đi qua JSON dưới dạng chuỗi. Các bộ đếm nhỏ bị giới hạn trước khi chuyển thành số JavaScript. UI không trao đổi toàn bộ nội dung file dưới dạng JSON hay Base64.

Lỗi được phân loại ở `hexscope_core::Error`. Adapter thường trả thông báo dạng chuỗi. Khi người dùng tắt một rule mà rule khác còn cần, lệnh `rules` trả lỗi `{ "kind": "RuleDependency", "rule": "Base", "dependent": "NeedsBase" }` để UI dịch và hướng dẫn thứ tự tắt. Collection và kết quả quét hiện tại được giữ nguyên. Không chuyển backtrace. Khi gặp `FileChanged`, bỏ mọi trang cũ và mở lại trước khi đọc tiếp.
