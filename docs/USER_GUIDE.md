# Sử dụng HexScope

## Mở và định vị

Nhấn Ctrl+O để chọn một hoặc nhiều file thường. Kéo file từ Explorer vào cửa sổ cũng dùng cơ chế mở của host. Nhấp chuột giữa để đóng một tab. Trong Overview, chép các giá trị hoặc tính checksum trước khi dán checksum đối chiếu. MD5 và SHA-1 dành cho đối chiếu các bộ dữ liệu cũ.

Trong Hex Viewer, nhập Ctrl+G rồi `0x40` hoặc `64` để tới byte thứ 65. Offset đếm từ 0. End tới byte cuối của file đã mở. Kéo qua các byte hoặc giữ Shift và dùng phím mũi tên để chọn vùng. Menu chuột phải có các cách sao chép và tạo bookmark. Inspector dùng vị trí bắt đầu, hiển thị N/A nếu không có đủ byte để đọc giá trị. Hệ byte chỉ ảnh hưởng đến cách diễn giải.

Ctrl+F đặt focus vào tìm kiếm của bảng đang xem nếu có. Trong Hex, chọn ASCII hoặc hex, nhập mẫu rồi Enter. Dùng F3 và Shift+F3 để di chuyển. Bảng hiển thị theo trang áp dụng bộ lọc trên các hàng đã tải. Với Strings, đặt bộ lọc và encoding trước khi chạy để tìm trong dữ liệu gốc.

Strings kiểm tra UTF-16 LE và BE ở cả offset chẵn lẫn lẻ trong chế độ đã chọn. Nếu hai cách ghép byte cùng tạo ra văn bản ở vùng chồng lấn, ứng dụng ưu tiên tín hiệu từ ký tự Latin, cặp surrogate hợp lệ và các từ đủ hai byte. Đây là cách ước lượng khi không biết ranh giới chuỗi. Dùng bộ lọc văn bản hoặc kiểm tra lại byte gốc trong Hex nếu hai cách đọc đều hợp lý.

## Đọc cấu trúc và Assembly

Dùng file chương trình do chính bạn biên dịch, chẳng hạn `target/debug/hexscope.exe`. Headers cho chuyển giữa bảng và cây. Chọn một trường hoặc section để xem offset, nhấp đúp để chuyển tới Hex. Sections có tác vụ riêng để tính entropy. Với file bị cắt hoặc parser báo lỗi, quay lại Hex để đọc byte gốc.

Bật Learning mode trong Settings trước khi giải mã để lấy chi tiết toán hạng. Chọn một vùng đã biết ranh giới, chẳng hạn đầu section mã trong ví dụ PE, rồi tới Disassembler và nhấn Decode here. Kiểm tra lựa chọn kiến trúc và cú pháp. Nút Next tiếp tục từ sau lệnh cuối. Dùng biểu tượng chia ngang hoặc dọc để xem Hex và Assembly cùng lúc. Kéo vạch phân cách để đổi kích thước. Chọn lại biểu tượng đang bật để đóng khung phụ. Chọn một hàng để đồng bộ Inspector. Một lệnh có vẻ hợp lệ vẫn có thể là dữ liệu được diễn giải từ sai vị trí.

## Phân tích và đối chiếu

- Trong Entropy, chọn kích thước block và chạy. Kéo chọn trên biểu đồ, thu phóng, di chuyển cửa sổ hoặc mở vùng trong Hex. Các điểm ở mức thu nhỏ là số liệu đã tổng hợp. Binary Map thể hiện cấu trúc theo byte, phần chưa phân loại và vùng căn chỉnh đã kiểm tra.
- Mở hai file, chọn tab làm mốc rồi vào Binary Diff. Chọn file thứ hai trong danh sách và nhấn Compare Files. Cuộn khung byte để xem hai phía. Các nút điều hướng bỏ qua vùng bằng nhau. Added và Removed chỉ phần đuôi dư so với file còn lại. Vùng thay đổi ở giữa không được căn lại theo nội dung.
- Vào Rule Manager để nhập file .yar hoặc .yara, xem cảnh báo, nguồn, tag và metadata. Bật các rule hoặc bộ rule muốn dùng. Khi sửa file quy tắc ở ngoài, chọn Refresh để biên dịch lại. Quay lại tab cần kiểm tra, mở YARA Scanner và nhấn Scan file. Một kết quả khớp cho biết điều kiện của rule đã thỏa mãn. Xem [giới hạn YARA](YARA.md).
- Ctrl+J mở danh sách tác vụ. Yêu cầu hủy có hiệu lực tại điểm kiểm tra tiếp theo của engine. Đóng một file cũng hủy diff phụ thuộc vào file đó.

## Lưu và chia sẻ

Trong Workspaces đặt tên và chọn Create. Mở các tài liệu, chọn phạm vi rồi dùng biểu tượng bookmark, nhập ghi chú và màu, nhấn Save. Dùng Notes hoặc Bookmarks để tìm, sửa, xóa hay chuyển đến vị trí đã lưu. Save tại Workspaces ghi tab và layout. Chuyển workspace lưu phiên hiện tại. Bật Restore previous session nếu muốn mở lại các tab khi khởi động. Nếu file đã thay đổi, hãy kiểm tra lại trước khi dùng dữ liệu cũ.

Nhấn Ctrl+Shift+E. Chạy những phân tích cần thiết trước khi xuất, chọn các trường và định dạng rồi chọn tên file đích chưa tồn tại. Chọn CSV để xuất một bảng. TXT có trong bảng Strings. Nếu PDF vượt giới hạn trang hoặc thiếu glyph, sử dụng JSON hoặc HTML để giữ nguyên dữ liệu. Danh sách `incomplete` ghi các kết quả bị giới hạn hoặc chưa chạy. Kiểm tra thủ công các ghi chú, chuỗi và tên file trước khi chia sẻ.
