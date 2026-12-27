# Điều kiện đo và mốc trước sửa

Ngày 27-12-2026, Windows 11 Pro 10.0.26300 x64, Intel Core Ultra 5 125H với 18 luồng logic, RAM khả dụng theo cấu hình 31,5 GiB, ổ NVMe KIOXIA EXCERIA Plus G3, phân vùng NTFS. Rust MSVC 1.100.1, Node 24.13.0, pnpm 12.29.0, HexScope 0.1.0. Máy đang được dùng để phát triển. Giữ cửa sổ của người dùng mở trong toàn bộ đợt, chỉ tính cây tiến trình con khởi chạy cho phép đo. Không dọn cache hệ điều hành, không đổi tần số màn hình hoặc nguồn điện. Không có phép đo từ lúc khởi động nguội hệ điều hành.

## Đối chiếu lịch sử

[PERFORMANCE.md](../PERFORMANCE.md) có hai lần đo release riêng, 992 và 971 ms đến HWND, 207,68–208,70 MiB private lần lấy mẫu thứ hai, working set cộng dồn 433,33–436,72 MiB, CPU chuẩn hóa 0,0139–0,0277%. Các con số 13,50/26,40, 18,47/54,70 và 12,33/33,90 ms xuất phát từ **một** lần cuộn synthetic 90 frame trên WebView2 development. Bảng cùng tài liệu có nhiều lần chạy sau đó nhanh hơn rõ rệt. IPC 5,90/10,20 ms là median/P95 của 30 mẫu 64 KiB sau một lần làm nóng. Không trộn số liệu lịch sử với phép đo mới.

## Bản gốc và tính lặp lại

- Git `main` tại `5304b1a` trùng `origin/main` khi kiểm tra. Không có sửa đổi theo dõi hoặc file chưa track trước khi bắt đầu. Dùng `git archive` để giữ source gốc riêng. Chụp binary debug trước khi thay đổi. Tất cả file trong `.local/audit` là sản phẩm cục bộ được Git bỏ qua. Đặt bản gốc vào thư mục khác để tái hiện tương tự.
- Với release đo desktop, dùng cùng cấu hình Tauri bổ sung `{"identifier":"app.hexscope.audit"}` để cách ly AppData và đặt `CARGO_TARGET_DIR` riêng vì bản desktop của người dùng đang mở. Build gốc đã tạo được exe chạy được, 37.953.536 byte. Bước NSIS gốc báo os error 32 nên không dùng dung lượng file setup sinh ra từ lần đó như một bản phát hành hợp lệ. Bản production không có override identifier.
- `scripts/idle.ps1 -Executable <exe>` chạy riêng từng lần, dùng thư mục WebView2 riêng. Tìm MainWindowHandle theo bước 30 ms, đợi 8 s, lấy hai mẫu cách nhau khoảng 12,5 s. Dùng mẫu thứ hai. CPU bằng chênh lệch tổng CPU seconds chia số giây thực và 18, nhân 100. Working set cộng dồn có thể đếm trùng trang dùng chung. Các lần ghi nhận gốc 1.091/72/75 ms, 212,72/212,01/204,96 MiB private, 438,89/437,46/430,17 MiB working set, 0,01386/0/0,01390% CPU. HWND có thể xuất hiện sớm hơn nội dung ứng dụng.
- `HEXSCOPE_RELEASE_EXE` cho phép `node scripts/release-check.mjs` chạy đúng exe đo. Bộ test bật CDP loopback cho tiến trình thử, kiểm tra trang Home, About, giấy phép nội bộ và Settings từ tài nguyên đóng gói. Độ trễ từ spawn đến lúc Playwright thấy Home lần đầu bao gồm thời gian nối CDP. FCP dùng performance.timeOrigin và Paint Timing. Ba lần quan sát Home gốc 1.432/533/675 ms, FCP 1.346/504/644 ms. Không gán FCP cho thời điểm mọi thao tác đã sẵn sàng.
- `node scripts/audit-native.mjs <nhãn>` dùng Vite cổng 1420 và debug WebView2. Build bằng `cargo build --workspace` trước. Có thể đặt `HEXSCOPE_AUDIT_ROOT` trỏ tới snapshot và `HEXSCOPE_AUDIT_FIXTURE` trỏ cùng một PE debug do dự án biên dịch để hai lượt đọc cùng dữ liệu. Dùng `--quick` nếu chỉ cần probe cuộn. Không chạy song song những host dùng chung cổng. Harness tạo fixture ở thư mục tạm, yêu cầu trống ít nhất 6 GiB, thiết lập HEXSCOPE_TEST_PROFILE cho debug và tự dọn file. Kết quả `.local/audit/<nhãn>-native.json` không chứa nội dung byte. Lưu ý hồ sơ SQLite test có thể còn đường dẫn fixture tạm trong recent.
- Cửa sổ cuộn tăng 24 px mỗi requestAnimationFrame, ba lượt 90 frame cho mỗi cấu hình. Quay về đầu và đợi hai khung giữa các lượt. Tổng hợp 270 khoảng thời gian, P95 theo nearest rank. Assembly dùng 512 instruction từ đầu section .text của cùng PE. Split đo pane Hex ở chế độ horizontal. IPC 64 KiB gọi trực tiếp 95 lần trên handle đang mở tại 30 offset lặp, bỏ 5 mẫu khởi động. Không qua LRU của React. Probe đo cả thời gian lập lịch WebView2 và kiểm tra file. Số lần render đếm bằng transform chỉ trong Vite test. Không chèn profiler vào gói production.
- Probe chạy thăm dò có biên dịch Rust đồng thời ở phần A–E. Dùng hai lượt ghép riêng sau khi các compiler dừng cho bảng so sánh. Kết quả cuộn không chứng minh tốc độ 60 FPS trong mọi tình huống. Chi tiết vòng đời ở [báo cáo hồi quy](REGRESSION_REPORT.md).

## Core release

Cùng harness `crates/hexscope-core/examples/audit.rs` cho hai cây mã. Biên dịch bằng `cargo build --release --locked -p hexscope-core --example audit` và giữ lại hai binary khác nhau. Chạy theo thứ tự gốc, sửa, sửa, gốc. Một lần làm nóng cho mỗi dòng trong từng lượt. Đơn vị là **ms**, mỗi ô là median / P95 nếu đủ 20 mẫu. Số sau dấu gạch dưới chỉ dung lượng MiB đối với tên có hậu tố số. `open` gồm mở, metadata và nhận dạng đầu file. `tail64k` đọc 64 KiB cuối file, đã mở handle. Fixture dùng set_len trên file mới, dữ liệu đọc ra là 0. NTFS không được giả định luôn cấp phát sparse. Không dùng các giá trị đó như throughput thực tế của SSD.

| Probe | n mỗi lượt | Gốc 1 | Sửa 2 | Sửa 3 | Gốc 4 |
| --- | ---: | ---: | ---: | ---: | ---: |
| workspace_boot | 30 | 0.0457 / 0.0953 | 0.0614 / 0.0794 | 0.0814 / 0.1107 | 0.0798 / 0.1093 |
| open_1 | 30 | 0.1361 / 0.1759 | 0.1472 / 0.1773 | 0.2773 / 0.4340 | 0.2368 / 0.3134 |
| tail64k_1 | 30 | 0.0594 / 0.1086 | 0.1096 / 0.1378 | 0.0673 / 0.1097 | 0.1565 / 0.3067 |
| hash_1 | 5 | 11.3714 | 10.5295 | 16.1109 | 15.0173 |
| entropy_1 | 5 | 3.8036 | 3.1981 | 3.7842 | 2.9826 |
| ascii_1 | 5 | 12.5509 | 7.0911 | 11.7570 | 13.1237 |
| open_10 | 30 | 0.2383 / 0.4195 | 0.1482 / 0.2120 | 0.2816 / 0.4607 | 0.2454 / 0.4382 |
| tail64k_10 | 30 | 0.0582 / 0.1486 | 0.0466 / 0.0816 | 0.1835 / 0.2301 | 0.1074 / 0.1911 |
| hash_10 | 5 | 139.3769 | 161.7466 | 122.4836 | 129.4324 |
| entropy_10 | 5 | 37.5276 | 34.6243 | 27.8350 | 34.4302 |
| ascii_10 | 5 | 133.0665 | 105.6469 | 128.8362 | 95.7422 |
| open_100 | 30 | 0.2450 / 0.4015 | 0.1989 / 0.4305 | 0.1840 / 0.3238 | 0.2308 / 0.2842 |
| tail64k_100 | 30 | 0.1092 / 0.1445 | 0.1220 / 0.2551 | 0.1497 / 0.2087 | 0.1839 / 0.2881 |
| open_512 | 30 | 0.2347 / 0.4162 | 0.1900 / 0.3796 | 0.2792 / 0.3631 | 0.2369 / 0.3808 |
| tail64k_512 | 30 | 0.0464 / 0.1074 | 0.1258 / 0.1712 | 0.1787 / 0.3415 | 0.1831 / 0.2292 |
| open_1024 | 30 | 0.2383 / 0.4345 | 0.1713 / 0.3596 | 0.2738 / 0.4538 | 0.2587 / 0.5498 |
| tail64k_1024 | 30 | 0.0481 / 0.1984 | 0.1253 / 0.2682 | 0.1789 / 0.3140 | 0.1802 / 0.2061 |
| open_5120 | 30 | 0.2409 / 0.3907 | 0.3491 / 1.1078 | 0.2759 / 0.5225 | 0.2349 / 0.2747 |
| tail64k_5120 | 30 | 0.1084 / 0.1876 | 0.1326 / 0.3231 | 0.1772 / 0.2116 | 0.1280 / 0.1777 |
| entropy_random | 5 | 4.9642 | 3.8083 | 5.3354 | 5.7084 |
| strings_mixed | 5 | 12.5325 | 7.8557 | 12.0250 | 13.2860 |
| report_json | 30 | 0.1638 / 0.3479 | 0.1679 / 0.2324 | 0.1712 / 0.2295 | 0.1668 / 0.2727 |

Với file 10 MiB, lấy 10.000 chia median ms ra MiB/s. Hash gốc 71,75 và 77,26, bản sửa 61,82 và 81,64. Entropy gốc 266,47 và 290,44, bản sửa 288,81 và 359,26. ASCII gốc 75,15 và 104,45, bản sửa 94,65 và 77,62. Các kết quả phân tán, chưa chứng minh tăng tốc ổn định. Không điều chỉnh thuật toán. Không chạy lặp full scan cả 5 GiB trong đợt này. `entropy_random` dùng LCG seed 37 với 1 MiB, `strings_mixed` dùng nửa đầu gồm Unicode và mã nguồn harness lặp xen byte 0, nửa sau dữ liệu LCG. `report_json` gồm collect và render báo cáo metadata, headers và sections cho file mixed. `workspace_boot` đọc SQLite tạm mới khởi tạo. Không bao gồm hộp thoại lưu hay thời gian khởi tạo ứng dụng.

## Quyết định

Giữ 64 KiB/trang, cache mặc định 8 MiB, virtual DOM theo hàng, segment 65.536 hàng và biểu diễn offset bằng chuỗi thập phân hoặc BigInt. Không có số đo đối chứng Canvas, không đưa ra kết luận Canvas chậm hơn. Việc chuyển Canvas cũng đòi hỏi tái tạo focus, selection và khả năng đọc văn bản. Giữ nguyên profile release strip debuginfo, không áp dụng LTO hay thay đổi codegen-units khi chưa có phép thử đối chứng. Tách chunk các tính năng có lý do độc lập với số lượng component, giảm chi phí tải Home trong khi giữ phông cục bộ và thông tin giấy phép.
