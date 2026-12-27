# Phạm vi an toàn và riêng tư

HexScope kiểm tra file tĩnh trên máy. Ứng dụng không gọi hàm nhập, khởi chạy file, nạp DLL từ mẫu, cấp quyền shell cho WebView, gửi telemetry, tải rule hay thực hiện yêu cầu tới dịch vụ phân tích. Không cần tài khoản hoặc API key. Thư viện và font được đóng gói sẵn. Quá trình tải phụ thuộc khi phát triển là một bước riêng.

## Đọc dữ liệu chưa tin cậy

- Chỉ mở file thường bằng handle chỉ đọc. Đường dẫn do host chọn, drop hoặc phục hồi từ SQLite. WebView sử dụng UUID. Có thể chỉ định file cụ thể qua `--inspect` khi gọi ứng dụng.
- Kiểm tra khoảng đọc, phép cộng, kích thước và thời gian sửa. Các phép kiểm tra này không bảo đảm snapshot nguyên tử khi phần mềm khác thay nội dung mà giữ nguyên kích thước và mốc thời gian. Dùng bản sao bất biến nếu cần lưu chứng cứ.
- Tránh trỏ tới ổ mạng, file đồng bộ đám mây hoặc liên kết tới ổ mạng khi cần cách ly tuyệt đối. Hệ điều hành và phần mềm quản lý ổ đĩa có thể tự truy xuất dữ liệu ở các vị trí đó.
- Giới hạn parser, chiều sâu resource, số hàng và dữ liệu preview được mô tả trong [định dạng](SUPPORTED_FORMATS.md). Chuỗi, manifest và quy tắc hiển thị dạng văn bản. Không nhúng HTML do file cung cấp. Dữ liệu do Capstone giải mã chỉ là cách diễn giải tuyến tính.
- API Windows `WinVerifyTrust` được cô lập trong `signature.rs`. Cấu trúc FFI, vùng nhớ UTF-16 và trạng thái xác minh sống đủ lâu cho lời gọi đồng bộ. Luôn đóng trạng thái đã cấp. Dùng cache hệ thống, chặn truy vấn URL và bỏ qua revocation. Máy thiếu chuỗi chứng thư cục bộ có thể cho kết quả khác xác minh trực tuyến.
- CSP chỉ cho phép script và font cục bộ, IPC Tauri, không cho frame và object. Quyền cửa sổ giới hạn ở thao tác cửa sổ và nhận sự kiện. Cổng kiểm thử WebView2 chỉ được thiết lập bởi script kiểm thử cục bộ.
- Capstone, SQLite, WebView2 và YARA-X có thành phần native. Giới hạn đầu vào giúp giảm tiêu thụ tài nguyên. Không có sandbox riêng cho từng parser. Chỉ nhập các collection phòng thủ có nguồn rõ ràng. Includes bị tắt.

## Dữ liệu còn lại trên máy

SQLite ở `%APPDATA%/app.hexscope.desktop/hexscope.db` trên Windows. File này và WAL có thể chứa đường dẫn, tên file, mốc thời gian, thiết lập, phiên, bookmark, ghi chú và nội dung quy tắc đã nhập. Dữ liệu không được mã hóa riêng. Không lưu bản sao file phân tích hoặc kết quả scan dài hạn. Xóa Recent Files gỡ danh sách gần đây và giữ liên kết workspace. Clear cache xóa dữ liệu tạm trong phiên. Gỡ collection qua Rule Manager. Các thao tác này không có bảo đảm xóa an toàn khỏi thiết bị lưu trữ.

Báo cáo mặc định bỏ đường dẫn đầy đủ. Kiểm tra tên file, văn bản trích xuất, rule và ghi chú trước khi chia sẻ. HTML escape dữ liệu, không có script hoặc CDN. CSV xử lý ký tự công thức đầu ô và dùng thư viện ghi CSV. PDF nhúng JetBrains Mono và từ chối glyph không hỗ trợ. Chọn tên đích mới cho mỗi lần xuất. Không ghi đè file hiện có.

MD5 và SHA-1 dành cho đối chiếu tương thích. Nên sử dụng SHA-256 hoặc SHA-512 cùng checksum có nguồn xác thực. Không suy luận độ an toàn từ entropy, chữ ký, checksum hay số rule trùng khớp.
