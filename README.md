# HexScope

**Offline Binary Analysis & Inspection Toolkit** · 0.1.0 · Windows x64

HexScope là ứng dụng desktop mã nguồn mở để đọc file nhị phân, xem cấu trúc, đối chiếu checksum, so sánh phiên bản và lưu ghi chú. Rust giữ handle chỉ đọc và xử lý phân tích. React hiển thị các vùng đang xem trong WebView2. Ứng dụng hoạt động cục bộ, không cần tài khoản, API key hoặc kết nối Internet.

![Hex Viewer và Capstone đang đọc file PE do dự án biên dịch trong Tauri WebView2](docs/screenshots/split.png)

## Dùng thử trên Windows

Bản thử nghiệm yêu cầu Windows x64 và Microsoft Edge WebView2 Runtime đã cài. Từ thư mục dự án đã build, chạy `target/release/hexscope.exe` hoặc dùng `target/release/bundle/nsis/HexScope_0.1.0_x64-setup.exe`. Installer không tải WebView2. Cả hai file chưa ký số. Thư mục target được tạo khi build và không thuộc Git.

1. Mở `tests/fixtures/sample.txt` bằng **Ctrl+O** hoặc thả file vào cửa sổ. Chọn **Overview → Calculate hashes**.
2. Mở **Hex Viewer**, nhấn **Ctrl+F** và tìm `53 63 6F 70 65` ở chế độ hex. Kết quả bắt đầu tại offset 3.
3. Nhập `tests/fixtures/learning.yar` vào **Rule Manager**. Trong tab văn bản, chọn **YARA Scanner → Scan file**. Bộ quy tắc học tập nhận diện `LocalText`. Xem [hướng dẫn sử dụng](docs/USER_GUIDE.md) để thử disassembly, diff, ghi chú và báo cáo.

## Tính năng đã triển khai

- Mở nhiều tab, xem metadata trước khi phân tích, đọc từng vùng bằng offset 64-bit. Hex hỗ trợ 8/16/32 byte mỗi hàng, tìm kiếm qua biên buffer và đồng bộ Inspector little/big endian.
- Đọc các trường và bảng chính của PE32/PE32+, ELF32/ELF64 và Mach-O đơn kiến trúc. Có chế độ generic, metadata resource PE và WinVerifyTrust ngoại tuyến trên Windows.
- Tính MD5, SHA-1, SHA-256, SHA-512 và entropy chung trong một lượt. Trích ASCII, UTF-8, UTF-16 LE/BE, xem histogram, entropy theo block, Binary Map và Binary Diff theo offset.
- Giải mã tuyến tính bằng Capstone cho x86, x86-64, ARM, Thumb và ARM64. Có Intel/AT&T cho x86, chia khung với Hex, chế độ học và chú thích.
- Biên dịch, quản lý và quét quy tắc cục bộ bằng YARA-X. Registry Rust đăng ký tám provider nội bộ. Kết quả được phân trang. Có thể theo dõi và yêu cầu hủy tác vụ.
- Workspace, phiên, bookmark, ghi chú và tùy chọn lưu bằng SQLite. Giao diện Anh/Việt, theme tối, sáng và theo hệ thống. Xuất báo cáo JSON, HTML, PDF, CSV từng bảng và TXT cho chuỗi.

## Phát triển và đóng gói

Máy phát triển Windows cần Rust stable MSVC, Visual Studio Build Tools với Desktop development with C++, Windows SDK, WebView2, Node.js 24 và pnpm 12. Thư viện Rust khai báo Rust 1.95 trở lên. Đã kiểm tra bằng Rust 1.100.1 và pnpm 12.29.0. Lần build đầu cần kho phụ thuộc đã có sẵn hoặc mạng để tải dependency và công cụ NSIS.

~~~powershell
pnpm install --frozen-lockfile
pnpm tauri dev
~~~

Sau khi đóng phiên dev, chạy các lệnh sau tại thư mục gốc.

~~~powershell
pnpm lint
pnpm typecheck
pnpm test
pnpm e2e
pnpm build
cargo fmt --all -- --check
cargo check --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm tauri build
~~~

`pnpm dev` chỉ mở bản xem trước trong browser. `pnpm tauri dev` chạy ứng dụng có quyền truy cập file thông qua Rust. Xem [hướng dẫn phát triển và kiểm thử WebView2](docs/DEVELOPMENT.md).

## Phím tắt

| Phím | Thao tác |
| --- | --- |
| Ctrl+O, Ctrl+W | Mở file, đóng tab đang chọn |
| Ctrl+Tab, Ctrl+Shift+Tab | Tab kế tiếp, tab trước |
| Ctrl+F, Ctrl+G | Tìm kiếm, đi tới offset thập phân hoặc có tiền tố 0x |
| F3, Shift+F3 | Kết quả tìm kiếm tiếp theo, trước đó |
| Ctrl+Shift+P | Bảng lệnh |
| Ctrl+B, Ctrl+J | Bật/tắt sidebar, panel tác vụ |
| Ctrl+, | Cài đặt |
| Ctrl+Shift+E | Chọn trường và xuất báo cáo |
| Home, End, phím mũi tên | Trong Hex, tới đầu, cuối hoặc di chuyển con trỏ. Giữ Shift để chọn vùng |
| Ctrl+C, Escape | Sao chép hex khi vùng byte có focus, thoát tương tác hoặc đóng hộp thoại |

## Ảnh chụp và giới hạn

[Home trong bản release](docs/screenshots/home-release.png) · [Cài đặt bản release](docs/screenshots/settings-release.png) · [Home trong browser preview](docs/screenshots/home-preview.png) · [Hex native](docs/screenshots/hex.png) · [Cây Header](docs/screenshots/headers.png) · [Assembly](docs/screenshots/asm.png) · [YARA native](docs/screenshots/yara.png) · [Binary Diff](docs/screenshots/diff.png) · [Byte cuối file 5 GiB + 1](docs/screenshots/tail.png)

Bản này đang trong giai đoạn kiểm thử. YARA-X giới hạn 64 MiB mỗi file, 256 KiB mỗi collection và thời gian quét dự kiến 15 giây. Capstone giải mã tối đa 512 hàng mỗi lượt. Binary Diff căn theo offset, vì vậy chèn dữ liệu ở giữa có thể làm thay đổi toàn bộ phần sau. Các bảng có giới hạn và báo cáo đánh dấu kết quả thiếu. Hỗ trợ resource và chữ ký còn giới hạn. Bản chạy thử chưa đạt mục tiêu RAM idle và chưa được kiểm tra cài đặt trên máy sạch, Linux hay macOS.

Đường dẫn, ghi chú và quy tắc có thể còn trong SQLite cục bộ. Báo cáo mặc định bỏ đường dẫn đầy đủ. Kiểm tra dữ liệu người dùng trước khi chia sẻ. Không có telemetry, backend đám mây hoặc AI. Kết quả scan, entropy và chữ ký không đủ để kết luận file an toàn hay độc hại.

- [Trạng thái từng mốc](docs/PROGRESS.md) · [Hiệu năng đo thực tế](docs/PERFORMANCE.md) · [Lộ trình](docs/ROADMAP.md)
- [Kiến trúc](docs/ARCHITECTURE.md) · [IPC](docs/IPC.md) · [Bảo mật và quyền riêng tư](docs/SECURITY.md)
- [Định dạng](docs/SUPPORTED_FORMATS.md) · [Capstone](docs/DISASSEMBLER.md) · [YARA-X](docs/YARA.md) · [Registry](docs/MODULES.md)
- [Đóng góp](CONTRIBUTING.md) · [Changelog](CHANGELOG.md) · [MIT](LICENSE) · [Giấy phép bên thứ ba](docs/licenses/third-party.txt)
