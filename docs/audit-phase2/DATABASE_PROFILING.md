# SQLite và thời gian xử lý IPC trong Rust

Ngày 27-12-2026 trên Windows 11 Pro x64, Intel Core Ultra 5 125H, Rust 1.100.1 MSVC. Bản tham chiếu là `9ce0a9b`. Tất cả phép đo dùng dữ liệu thử cục bộ. Không mở cơ sở dữ liệu người dùng.

## Kết luận

Làm mới danh sách gần đây trước đây lấy cả phiên, tùy chọn, tên workspace và danh sách workspace. Khi chỉ cần danh sách file, `list_recent_files` giảm từ **5 SELECT xuống 1**. Ở bài đo riêng dùng 64 workspace và 32 tab, JSON giảm từ 10.032 xuống 2.953 byte. Khi mở file liên tiếp trong WebView2, median thời gian giữ mutex của lệnh cập nhật lịch sử giảm từ 1.248,9 xuống 592,3 µs trong hai lượt kiểm tra được nêu bên dưới.

**Chưa có bằng chứng SQLite là nguyên nhân chính của A10.** Trong lượt `ipc-before` của kịch bản hỗn hợp, 110 lần gọi `notes` của UI có P95 chờ mutex 0,9 µs, tổng thời gian DB 452,6 µs và thời gian Rust 1.160,3 µs. P95 đo quanh invoke là 129,9 ms. Lệnh `inspect` không dùng SQLite vẫn có P95 invoke 122,4 ms và Rust 588,4 µs. Đây là các phân vị riêng. Không trừ hai P95 để suy ra thời gian của một tầng cụ thể.

## Cách đo

- Adapter `src-tauri/src/timing.rs` chỉ bật ghi số đo trong debug khi biến môi trường `HEXSCOPE_PROFILE_IPC=1` và header `x-hexscope-profile` chứa số thứ tự u64. Một dòng `HSIPC` trên stderr chứa mã lệnh cố định, số thứ tự, trạng thái và các bộ đếm. Không ghi tên file, đường dẫn, khóa tài liệu, nội dung ghi chú, SQL hoặc tham số. Trong release, các nhánh đọc môi trường và header, clock, scope SQLite và xuất log bị loại bởi điều kiện biên dịch.
- `src-tauri/src/commands.rs` đo `boot`, `list_recent_files`, `notes`, `inspect`, `read` và `poll`. `queueUs` tính từ khi đã nhận diện yêu cầu đo đến lúc bắt đầu chạy closure trên blocking worker. `workerUs` đo closure và `resumeUs` đo đến khi executor tiếp tục sau join. `totalUs` bao gồm ba chặng này, kết thúc trước khi ghi log và Tauri đóng gói phản hồi. Đây là thời lượng theo `Instant` của Rust. Phía JS dùng đồng hồ riêng và ghép bằng ID, không lấy hiệu hai mốc thời gian tuyệt đối giữa hai tiến trình.
- `fileUs` bao gồm kiểm tra handle và snapshot trước khi đọc ghi chú, hoặc `Source::read` trong lệnh đọc và Inspector. `businessUs` là phần còn lại của worker sau khi loại phần DB và file được đo. Với `inspect`, nó gồm diễn giải số và dựng đối tượng kết quả. Với `poll`, nó gồm tra cứu job. Không tách mutex nội bộ của Jobs thành thời gian SQLite.
- `lockWaitUs` đo từ ngay trước `db.lock()` đến khi lấy được khóa. `lockHeldUs` đo từ lúc đó đến sau khi thả guard. `dbUs` là tổng hai thời lượng, tính riêng cho mỗi request. `crates/hexscope-core/src/storage/profiling.rs` lưu bộ đếm cục bộ trong phạm vi worker đồng bộ, khôi phục phạm vi cũ khi thoát.
- `sqlUs` đo prepare, bind, thực thi và duyệt các hàng qua rusqlite, trừ các đoạn chuyển đổi và tạo JSON đã đo lồng bên trong. `transformUs` gồm lấy trường từ hàng, chuẩn bị tên cột và xác thực session. `jsonUs` gồm tạo `Value` và phân tích JSON được lưu sẵn. `transactionUs` đo BEGIN và COMMIT riêng. `sqlQueries` đếm lệnh truy vấn hoặc ghi đã đi vào scope, không tính BEGIN và COMMIT. Việc kiểm tra đầu vào và quản lý giao dịch còn có thể chiếm một phần thời gian giữ khóa. Đây là số đo quanh API, không phải số chu kỳ thuần của SQLite VM.
- Các mốc trong debug có chi phí đo, đặc biệt khi nhiều hàng. Thời gian serialize thực tế của Tauri chưa tách riêng. Ví dụ Rust đo `serde_json::to_vec` ngoài mutex để ước lượng riêng chi phí encode và số byte JSON. Không serialize lại trong command để lấy số đo.

## IPC có thực thi SQLite

`scripts/profile-ipc.mjs` tạo fixture tạm, WebView2 debug với Vite, CDP và React Profiler. Dùng `scripts/summarize-ipc.mjs` tổng hợp. Nhãn `ipc-before` dùng luồng UI cũ trên backend có đo và có cả hai command để đối chiếu. Nhãn `ipc-recent` là lượt trung gian chỉ chuyển phần tải lại Recent sang command mới. Hai lượt dùng cùng máy, không phải lần khởi động nguội. Bảng chỉ so các đoạn chạy cùng số lượt. Không dùng phần mixed rút gọn của lượt trung gian để tính cải thiện.

Đơn vị là µs, mỗi ô ghi **median / P95**. Đọc trực tiếp ở IPC01 và thao tác từ UI ở IPC03 được tách riêng. Mỗi câu lệnh ghép được đủ số event Rust trong các nhóm bên dưới.

| Lượt và loại thao tác | n | Chờ mutex | Giữ mutex | SQL | Chuyển đổi | JSON | BEGIN, COMMIT | Tổng DB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| IPC01 trước, boot | 105 | 1,4 / 1,7 | 1268,8 / 1861,9 | 644,2 / 864,0 | 100,2 / 129,2 | 474,3 / 700,4 | 0 / 0 | 1270,1 / 1863,3 |
| IPC01 trước, list_recent_files | 105 | 1,3 / 1,7 | 620,1 / 972,4 | 393,6 / 600,9 | 64,5 / 99,0 | 143,2 / 268,8 | 0 / 0 | 621,4 / 973,6 |
| IPC01 trước, đọc notes | 110 | 0,5 / 1,0 | 288,1 / 550,5 | 203,9 / 373,4 | 18,0 / 20,0 | 0 / 0 | 47,6 / 75,7 | 288,7 / 551,3 |
| IPC03 trước, UI gọi boot | 105 | 1,3 / 1,6 | 1248,9 / 1537,3 | 631,7 / 863,2 | 101,5 / 146,0 | 459,1 / 614,5 | 0 / 0 | 1250,4 / 1538,2 |
| IPC03 sửa Recent, UI gọi list_recent_files | 105 | 1,4 / 1,8 | 592,3 / 893,6 | 413,3 / 632,5 | 48,8 / 77,0 | 120,7 / 227,5 | 0 / 0 | 593,7 / 894,9 |
| IPC03 trước, UI đọc notes | 105 | 0,4 / 0,8 | 279,1 / 390,2 | 200,5 / 276,8 | 17,9 / 20,2 | 0 / 0 | 43,7 / 89,9 | 279,6 / 390,8 |
| IPC03 sửa Recent, UI đọc notes | 105 | 0,3 / 0,8 | 266,5 / 349,1 | 191,1 / 256,0 | 16,3 / 26,4 | 0 / 0 | 39,8 / 60,7 | 266,9 / 349,3 |
| IPC06 trước, ghi notes | 106 | 0,4 / 125,8 | 1548,8 / 2031,9 | 233,1 / 384,3 | 16,8 / 22,8 | 18,2 / 31,4 | 1208,8 / 1660,0 | 1551,8 / 2161,8 |
| IPC06 sửa Recent, ghi notes | 106 | 0,5 / 16,1 | 1757,4 / 2602,7 | 248,3 / 475,2 | 19,6 / 39,1 | 19,6 / 33,3 | 1367,5 / 2282,4 | 1761,2 / 2753,5 |

IPC01 đối chiếu trực tiếp 105 cặp bằng JSON. Mỗi lần `boot` trả 4.911 byte, riêng Recent 3.613 byte, tiết kiệm 1.298 byte cho cùng fixture. Trong IPC03, tổng phản hồi cập nhật lịch sử giảm từ 515.655 xuống 378.315 byte và 525 xuống 105 SELECT cho 105 lần mở. Tên thư mục tạm giữa hai lượt dài khác nhau, nên ưu tiên cặp IPC01 khi so số byte. Số lần invoke làm mới lịch sử trong IPC03 vẫn là 105. IPC06 có một lần thêm, 104 sửa và một xóa. Chi phí giao dịch ghi tăng ở lượt trung gian dù chờ mutex giảm. Không quy kết dao động này cho thay đổi phía Recent.

## Đối chiếu độc lập trên bản release

Chạy `cargo run --locked --release -p hexscope-core --example profile_database` từ thư mục gốc. Bỏ `--release` để xem thêm số đo từng chặng trong debug. Ví dụ tạo SQLite riêng ở thư mục tạm trên ổ dự án, 64 workspace ngoài mặc định, 32 file Unicode 4 KiB, 32 tab trong phiên và 0, 100 hoặc 2.000 ghi chú. Mỗi dòng có 10 lần làm nóng, 200 lần đo, truy vấn qua mutex không tranh chấp. Cơ sở dữ liệu, file và kết nối được dọn khi kết thúc. Không xóa cache OS.

Đã giữ binary A biên dịch trước sửa phần sản phẩm, dùng cùng harness ngoại trừ lệnh mới. Bản B có thêm truy vấn danh sách riêng. Chạy theo thứ tự A, B, B, A, A, B. Bảng ghi trung vị của ba median và trung vị của ba P95 theo từng bản, không phải P95 gộp. Một số công việc kiểm thử khác chạy cùng lúc, số đo nhỏ có nhiễu rõ rệt. Thời lượng tính bằng µs.

| Bản và thao tác | Byte | Chờ mutex | Giữ mutex | Encode sau khóa | Tổng kể cả encode |
| --- | ---: | ---: | ---: | ---: | ---: |
| A, boot | 10032 | 0,10 / 0,10 | 420,75 / 2672,10 | 23,10 / 52,60 | 442,35 / 2729,30 |
| B, boot | 10032 | 0,10 / 0,10 | 500,15 / 2516,70 | 25,05 / 66,80 | 523,80 / 2566,10 |
| B, list_recent_files | 2953 | 0,10 / 0,10 | 63,20 / 189,10 | 6,00 / 9,30 | 70,65 / 196,10 |
| A, 0 ghi chú | 2 | 0,10 / 0,10 | 26,80 / 96,00 | 0,20 / 0,50 | 27,10 / 96,80 |
| B, 0 ghi chú | 2 | 0,10 / 0,10 | 25,80 / 61,90 | 0,20 / 0,40 | 26,00 / 62,20 |
| A, 100 ghi chú | 12285 | 0,10 / 0,10 | 295,00 / 504,50 | 27,20 / 51,30 | 324,50 / 539,40 |
| B, 100 ghi chú | 12285 | 0,10 / 0,10 | 319,85 / 560,90 | 26,80 / 62,50 | 351,25 / 596,20 |
| A, 2.000 ghi chú | 251787 | 0,20 / 0,30 | 7488,70 / 12375,00 | 781,95 / 1431,30 | 8365,85 / 14445,90 |
| B, 2.000 ghi chú | 251787 | 0,20 / 0,30 | 8050,40 / 13117,20 | 816,40 / 1464,30 | 8917,05 / 15081,90 |

Ba median tổng riêng của boot A là 442,35, 675,30 và 365,45 µs. Ba median của list B là 64,00, 73,40 và 70,65 µs. Mức giảm chỉ áp dụng cho thao tác lấy danh sách. Boot đầy đủ và hai tải có nhiều ghi chú ghi nhận median cao hơn so với A. Không suy rộng thành tăng tốc toàn bộ database.

## Quyết định kỹ thuật

- Dùng lại đúng truy vấn trong `Store::recent_from` cho cả boot và danh sách riêng. Vẫn lọc workspace hiện tại, sắp xếp theo thời điểm mở giảm dần và trả tối đa 24 dòng. Không thay đổi chính sách giữ 100 mục, tùy chọn tắt lịch sử hoặc thao tác xóa lịch sử.
- Các truy vấn danh sách, tra cứu và đăng ký lô đã dùng `prepare_cached`. Ghi lô vẫn chung giao dịch và chỉ cắt lịch sử một lần. Giữ giao dịch riêng cho từng thao tác ghi chú để phản hồi đúng khi lưu thành công hoặc rollback. Không gom các lần lưu chủ động của người dùng.
- WAL đã có trong `Store::open` từ trước cùng foreign keys, cache 2 MiB và busy timeout 2 giây. Không thay PRAGMA, phiên bản schema hay chính sách đồng bộ ổ đĩa. WAL vẫn chỉ cho phép một writer. Một kết nối đọc riêng phải bảo đảm nhất quán workspace và dấu phiên bản khi chuyển phiên. Chưa có bằng chứng đủ mạnh để trả chi phí đồng bộ và cache bổ sung, nên giữ mutex và kết nối hiện hành. Kết nối quản lý rule vẫn được mở khi cần.
- Khóa của truy vấn cập nhật lịch sử bao trùm ít việc hơn vì không đọc hoặc dựng phiên. Kịch bản 2.000 ghi chú độc lập có thời gian cao hơn đáng kể so với danh sách rỗng. Không ngoại suy thời gian của 2.000 ghi chú sang IPC03 hoặc mixed, nơi fixture không có các ghi chú này. Chưa kiểm chứng mất điện, khôi phục WAL sau hỏng thiết bị hoặc tải nhiều người ghi.

## Kiểm tra hồi quy

`cargo test --locked -p hexscope-core --test database_profile --test storage_safety --test persistence` đạt 10/10. Ba ca mới ở `crates/hexscope-core/tests/database_profile.rs` so sánh trực tiếp với `boot.recent` khi tạo file, mở lại, mở nhiều file, xóa lịch sử, tắt lịch sử, chuyển workspace, khôi phục phiên và mở lại DB. Ca đo scope kiểm tra 5 câu lệnh cho boot, 1 cho list, 2 cho đọc ghi chú, 4 cho thêm ghi chú và đối chiếu nội dung khi tắt đo. Chuỗi gọi UI và kết quả toàn workspace do báo cáo tích hợp ghi nhận riêng.
