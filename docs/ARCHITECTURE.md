# Kiến trúc HexScope

HexScope gồm hai package Cargo. `hexscope-core` có thể dùng trong CLI, test và benchmark riêng. Package `hexscope` chứa host Tauri 2. Việc chia theo module Rust giúp các thuật toán dùng chung kiểu dữ liệu, giới hạn tài nguyên và cơ chế hủy. Có thể tách crate khi cần một API hoặc chu kỳ phát hành độc lập.

~~~text
React + Zustand + TanStack Virtual
           │  invoke / event / ArrayBuffer
           ▼
Tauri 2    commands · state · export
           │  Tokio blocking pool · native dialog
           ▼
Core       Document / Source ── formats · resources · signature
           │
           ├─ Registry ── Jobs / Rayon ── analysis · strings · disasm · yara
           ├─ Store / SQLite ── sessions · bookmarks · collections
           └─ report ── JSON · HTML · CSV · TXT · PDF
~~~

## Vòng đời một tài liệu

1. Hộp thoại hệ điều hành, sự kiện thả file, danh sách đã lưu trong workspace hoặc đối số `--inspect` từ tiến trình khởi động cung cấp đường dẫn. Tauri không nhận đường dẫn mới từ lệnh đọc của WebView.
2. `Document::open` chuẩn hóa đường dẫn, kiểm tra file thường, mở handle đọc và lấy tối đa 64 byte đầu. `Store::register` gắn khóa bền vững theo workspace và phiên bản file. UUID của handle chỉ có hiệu lực trong phiên. Có tối đa 32 handle được đăng ký.
3. Tab hiện metadata trước. Lệnh `structure` phân tích theo yêu cầu đọc của `object`, giới hạn một hoặc hai parser cùng lúc theo cấu hình khi khởi động. Lỗi nhận diện vẫn cho phép đọc hex. Phép tính hash tự động là tùy chọn. Capstone và YARA-X chỉ chạy qua thao tác cụ thể.
4. `Source` cung cấp `size`, `check`, `fill` và `read`. Mọi lần đọc kiểm tra phần cuối bằng phép cộng có kiểm tra. Seek và read trên một handle được tuần tự hóa ở phạm vi một lượt đọc. Trước và sau khi đọc, kích thước, thời gian chỉnh sửa và trạng thái đóng được đối chiếu. Không dùng mmap. WebView kiểm tra lại tab đang hiển thị mỗi ba giây và khi lấy lại focus.
5. Refresh mở handle mới thành công rồi mới thay handle cũ. Đóng tab gỡ UUID, đánh dấu tài liệu đã đóng, hủy tác vụ có tham chiếu đến một trong hai file, loại bỏ kết quả và trang byte. `Arc` giữ tài nguyên tới khi lượt xử lý cuối trả về. Tắt app giải phóng state, connection, rule và pool theo vòng đời Rust.

## Công việc nền

Các lệnh I/O đồng bộ chạy qua `spawn_blocking`. `Registry` đăng ký tám provider biên dịch sẵn. `Jobs` quản lý pool Rayon với 1–8 luồng tùy cấu hình và số CPU khả dụng. Tối đa 32 công việc đang chạy hoặc chờ, 64 bản ghi công việc được giữ lại. Khởi chạy lại cùng loại trên cùng tài liệu hủy phiên bản cũ. UI kiểm tra UUID và mã yêu cầu trước khi nhận cập nhật. Khi không có tác vụ chạy, UI không hỏi tiến độ.

`Control` lưu cờ hủy và tiến độ bằng atomic. UI hỏi sau khoảng 160 ms. Giá trị trống biểu thị công việc chưa đo được tỷ lệ. Kết quả bảng nằm trong Rust. Frontend lấy trang tối đa 512 hàng. Các phép tìm kiếm, trích chuỗi và so sánh xử lý theo luồng. YARA-X dùng một buffer liên tục có giới hạn để giữ đúng ngữ nghĩa quy tắc. Xem [YARA](YARA.md) và [module](MODULES.md).

## Dữ liệu hiển thị

`src/stores/state.ts` tách stores cho tài liệu, lựa chọn, layout, cài đặt, thư viện, thông báo và công việc. Một vùng chọn theo UUID là nguồn chung của Hex, Assembly và Inspector. Offset từ IPC là chuỗi thập phân và được xử lý bằng BigInt. Hex đọc trang 64 KiB, nạp trước một trang lân cận, dùng cache có giới hạn ngoài Zustand và chia không gian cuộn thành đoạn 65.536 hàng. Bảng dùng TanStack Virtual. Chart dùng canvas và dữ liệu tổng hợp trong Rust. Diff và chart có bundle tải riêng.

## Lưu trữ và báo cáo

SQLite nằm trong thư mục app data của Tauri. Migration `schema.sql` giao dịch theo `user_version`, bật foreign keys, WAL và cache SQLite 2 MiB. Notes nằm cùng bản ghi bookmark có offset, độ dài và màu. Danh sách gần đây tách khỏi danh sách file của workspace. Phiên lưu khóa tài liệu, module, vị trí và kích thước panel. YARA lưu bản nguồn được nhập gần nhất cùng metadata và checksum. Dữ liệu byte, danh sách chuỗi và kết quả phân tích chỉ sống trong phiên.

`report::collect` gắn kết quả đã hoàn tất của đúng tài liệu, cảnh báo và các mục chưa đủ dữ liệu vào một đối tượng có version. Renderer chuyển đối tượng đó sang định dạng được chọn. Hộp thoại native cấp đích xuất, `create_new` ngăn ghi đè. Xem [IPC](IPC.md), [bảo mật](SECURITY.md) và [đo hiệu năng](PERFORMANCE.md).
