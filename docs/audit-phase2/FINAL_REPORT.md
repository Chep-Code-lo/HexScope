# HexScope · Báo cáo tối ưu hiệu năng đợt 2

Ngày 27-12-2026 · Windows 11 Pro x64 build 26300 · Intel Core Ultra 5 125H · 32 GB RAM · WebView2 159.0.4402.72 · Mốc Git `9ce0a9b`.

## 1. Tóm tắt điều hành

**Khuyến nghị INTERNAL TESTING.** Gói NSIS cài mới, khởi động offline, thay bản dựng, gỡ và cài lại thành công trong Windows Sandbox. 136 kiểm thử sản phẩm và 5 kiểm thử công cụ đo đạt. Hai mục tiêu A09 và A10 vẫn mở.

- **10 vấn đề đã xác nhận, 8 đã sửa, 2 còn mở**. Mục 6 có 7 nhóm thay đổi, trong đó Job Manager gồm hai lỗi độc lập J01 và J02. A09 và A10 được kế thừa. Không cộng lại toàn bộ 43 finding của đợt trước. Retention renderer là rủi ro đang điều tra, chưa tính là leak.
- **6 tối ưu** liên quan đến Recent, Inspector, DOM khi tải Hex, subscription React, xuất báo cáo và thời gian giữ khóa khi hủy job. Hai bản sửa còn lại xử lý trạng thái Failed giả và tràn bố cục.
- **Ba giả thuyết bị bác bỏ trong tải đo**. Rust không chiếm đa số private idle. Chờ khóa SQLite không giải thích đuôi invoke mixed. Không có poll liên tục khi idle sau khi đóng hết tài liệu.
- **Một thử nghiệm không đạt lợi ích mong đợi**. Gửi Inspector ngay trên mọi lần mount làm phát sinh 105 lượt khi đảo tab nhanh. Đã giới hạn gửi ngay cho file mới và giữ gộp thao tác trên tab đã hydrate. Kịch bản đó còn một invoke.
- **Hai mục tiêu chưa giải quyết**. Bộ nhớ idle 207,39 MiB vượt 180 MiB. Độ trễ IPC và thời gian frame thay đổi đáng kể theo điều kiện chạy. Kết quả tốt ở một lượt không bảo đảm đạt ngưỡng ổn định.

[Xuất phát và phương pháp](BASELINE.md) · [Tiến độ](PROGRESS.md) · [Hồi quy](REGRESSION_REPORT.md) · [Phát hành](RELEASE_VERIFICATION.md)

## 2. Phân rã bộ nhớ

Đơn vị MiB private commit. Đo release với identifier riêng, không gắn debugger, profile WebView mới, lấy mẫu mỗi giây trong khoảng năm phút. Median sau 30 giây. Tổng tính trên mỗi tick trước khi lấy phân vị. Chênh lệch dùng giá trị chưa làm tròn.

| Tiến trình | Trước | Sau cuối | Chênh lệch | Vai trò |
|---|---:|---:|---:|---|
| Rust | 5,78 | 5,77 | −0,004 | Tauri, SQLite, quản lý tài liệu |
| Browser | 29,57 | 31,82 | +2,24 | Điều phối WebView2 |
| Renderer | 33,28 | 33,40 | +0,12 | JS, DOM và giao diện |
| GPU | 115,72 | 114,82 | −0,90 | Kết xuất và tài nguyên đồ họa |
| Utility network | 10,89 | 11,43 | +0,54 | Dịch vụ runtime |
| Utility storage | 7,02 | 7,06 | +0,04 | Lưu trữ trình duyệt |
| Crashpad | 3,08 | 3,09 | +0,004 | Tiến trình của WebView2 |
| **Cả cây** | **205,38** | **207,39** | **+2,01** | **Không đạt 180 MiB** |

GPU chiếm khoảng **55,37%**. Private commit của GPU không phải phép đo VRAM. Chỉ các tiến trình ngoài Rust đã vượt mục tiêu. Lượt sau đầu tiên đạt 202,10 MiB nhưng không tái lập ở lượt xác nhận. Dữ liệu cũ 207,13 MiB không có log theo PID để phân bổ hồi tố. [Bảng đầy đủ](MEMORY_PROFILING.md) có PID, cha, working set, peak WS, luồng, handle, CPU và sáu lần thử theo kích thước cửa sổ. Không can thiệp sandbox, GPU, working set hoặc GC để giảm số đo.

## 3. Độ trễ IPC

Đơn vị ms. A–E là cặp bổ sung chạy **B rồi A** sau khi đóng Sandbox và dừng build. So cùng viewport 1360×850, fixture và host debug tương ứng. Hai nhóm mixed chạy driver có correlation ID, n = 110 từng lệnh. UI bundle dùng React production với **Rust debug**. Mỗi dòng so đúng cùng phương pháp. Không dùng các dòng này để kết luận độ trễ của EXE release.

| Lệnh và tải | Trước P50 | Sau P50 | Trước P95 | Sau P95 |
|---|---:|---:|---:|---:|
| read 64 KiB trực tiếp, A–E | 3,50 | 3,80 | 4,60 | 4,30 |
| inspect, A–E | 65,90 | 51,10 | 136,40 | 99,60 |
| notes, A–E | 74,50 | 49,90 | 173,70 | 104,20 |
| inspect mixed dev, lượt sau 1 | 66,05 | 55,75 | 122,40 | 117,80 |
| inspect mixed dev, lượt sau 2 | 66,05 | 50,80 | 122,40 | 85,00 |
| notes mixed dev, lượt sau 1 | 74,05 | 54,25 | 129,90 | 123,40 |
| notes mixed dev, lượt sau 2 | 74,05 | 49,35 | 129,90 | 78,60 |
| inspect mixed UI bundle | 28,50 | 34,10 | 33,90 | 45,90 |
| notes mixed UI bundle | 55,75 | 36,10 | 71,30 | 46,50 |

Rust P95 ban đầu chỉ 0,588 ms với inspect và 1,160 ms với notes. Một invoke notes 189 ms trùng Long Task 107 ms lúc dựng Hex. Timer 30 ms đã từng phải đợi 188,5 ms ở P95. Có bằng chứng luồng UI bận làm chậm xử lý callback. Chưa tách hết chi phí WebView2, định tuyến, serialization của Tauri và lịch thực thi JS. Không trừ timestamp khác miền đồng hồ. Không thể truy ngược từng request của audit 1.

Trong mixed dev, Inspector đến muộn giảm 84/110 → 0/110 ở cả hai lượt sau. Với UI bundle, số muộn 106 → 3 nhưng P95 inspect tăng 12 ms. Chính sách gửi sớm cũng có giá khi mở nhiều tài liệu. Toàn bộ số đo gồm IPC01–07, số lỗi, stale, hủy, P99, kết quả bất lợi và điều kiện chạy ở [IPC_PROFILING](IPC_PROFILING.md).

## 4. Hiệu năng database

Median tính bằng µs. Các hàng debug ghi tổng thao tác DB. Benchmark release độc lập tính cả encode sau mở khóa, dùng ba lượt mỗi bản, 200 vòng mỗi lượt và thứ tự A–B–B–A–A–B. Không lấy thời gian giữ khóa thay cho thời gian SQL.

| Thao tác | Chờ khóa | SQL | Tổng | Thay đổi |
|---|---:|---:|---:|---|
| IPC03 refresh Recent, debug | 1,3 → 1,4 | 631,7 → 413,3 | 1.250,4 → 593,7 | Giảm 52,52% |
| IPC03 đọc notes, debug | 0,4 → 0,3 | 200,5 → 191,1 | 279,6 → 266,9 | Giảm 4,54% |
| IPC06 ghi notes, debug | 0,4 → 0,5 | 233,1 → 248,3 | 1.551,8 → 1.761,2 | Tăng 13,49%, phần lớn thời gian trong transaction |
| Recent, release | 0,10 → 0,10 | N/A | 442,35 → 70,65 | Giảm 84,03% |
| Boot đầy đủ, release | 0,10 → 0,10 | N/A | 442,35 → 523,80 | Tăng 18,41% |
| Đọc 2.000 notes, release | 0,20 → 0,20 | N/A | 8.365,85 → 8.917,05 | Tăng 6,59% |

Ở fixture 64 workspace và 32 tab, lấy Recent giảm **5 SELECT còn 1**, 10.032 còn 2.953 byte, median giữ mutex 420,75 còn 63,20 µs. Vẫn cần một IPC cập nhật lịch sử. Boot đầy đủ giữ nguyên cho khởi động. P95 chờ mutex notes ở mixed gốc là 0,9 µs. Giữ kết nối hiện tại, WAL có sẵn, schema và cách báo lỗi ghi. Không quy các biến động của thao tác đối chứng cho một thay đổi chưa được cô lập. [Đo SQL, tạo JSON, transaction và P95](DATABASE_PROFILING.md).

## 5. So sánh hiệu năng

Với A–E, hiển thị **khoảng thấp nhất đến cao nhất của các lượt đầy đủ**, ba lượt trước và bốn lượt sau, gồm cả lúc tải nền cao. Không gộp mẫu từ các tiến trình, không chọn riêng lượt đạt. Bảng IPC ở trên cho số chi tiết của cặp đảo thứ tự. N/A khi thiếu dữ liệu tương ứng.

| Chỉ số | Audit 1 | Đợt 2 trước | Đợt 2 sau | Mục tiêu |
|---|---:|---:|---:|---|
| Idle private MiB | 207,13 | 205,38 | 202,10 và 207,39 | <180, mở rộng <150 |
| Tổng working set idle MiB | 434,78 | 440,66 | 438,83 và 450,26 | Theo dõi, có trang chung |
| CPU idle chuẩn hóa | 0,01374% | 0,00568% | 0,03283% và 0,03472% | <0,1%, đạt |
| Đỉnh private M07 debug MiB | N/A | 608,83 | 594,98 | Theo dõi retention |
| 64 KiB P50 ms | 3,10 | 3,50–4,20 | 3,80–5,10 | <3 |
| 64 KiB P95 ms | 3,80 | 4,10–4,70 | 4,30–7,50 | <5 |
| inspect P95 ms | 161,50 | 136,40–146,00 | 99,60–161,60 | <100 |
| notes P95 ms | 186,10 | 173,70–200,70 | 104,20–182,20 | <100 |
| Hex 16 P95 ms | 11,20 | 11,40–16,90 | 12,60–22,90 | <16,67 |
| Hex 8 P95 ms | 14,70 | 13,10–14,90 | 12,30–18,30 | <16,67 |
| Hex 32 P95 ms | N/A | 17,70–19,60 | 16,50–23,70 | <16,67 |
| Assembly P95 ms | 14,10 | 12,30–13,60 | 12,00–25,10 | <16,67 |
| Split P95 ms | N/A | 14,50–16,90 | 12,80–41,70 | <16,67 |
| JS entry / gzip kB | N/A | 362,40 / 117,63 | 363,68 / 118,08 | Tăng nhẹ |
| Peak WS JSON lớn MiB | N/A | 55,402 | 26,361 | Giảm 52,42% |
| Peak WS HTML lớn MiB | N/A | 60,119 | 26,367 | Giảm 56,14% |
| Peak WS CSV lớn MiB | N/A | 35,285 | 26,359 | Giảm 25,30% |

Các đỉnh xuất báo cáo là trung vị của 20 lượt đo release độc lập sau làm nóng. Với fixture cỡ vừa, đỉnh của PDF giảm 13,195 → 12,078 MiB nhưng còn dựng tài liệu trong RAM. Ở fixture nhỏ peak tăng 0,010–0,039 MiB và PDF chậm hơn 0,92 ms ở median. [Phương pháp và tương thích đầu ra](REPORT_MEMORY.md).

## 6. Thay đổi mã

| Tệp | Nguyên nhân | Thay đổi | Bằng chứng |
|---|---|---|---|
| `storage.rs`, `commands.rs`, `main.rs`, `ipc.ts`, `state.ts` | Gọi lại boot chỉ để lấy lịch sử | Dùng chung SQL trong `list_recent_files` theo workspace, giữ giới hạn và thứ tự | Test mở lại, nhiều file, xóa, khôi phục, chuyển workspace. 5 → 1 SELECT |
| `Hex.tsx`, `state.ts` | Inspector chờ timer lúc mở file, đọc trùng khi mount lại, notes xếp sau structure | Dùng chung Promise đang chờ theo ID, offset, endian. Tách mở mới và chuyển nhanh. Xếp đọc notes trước, giữ kiểm tra phiên bản | Test remount, stale, đổi tab. Mixed dev không còn 84 phản hồi muộn |
| `Hex.tsx`, `hex.css` | Dựng nhiều ô tạm rồi loại khi byte tới | Gom ô chờ chưa chọn theo 8 byte, giữ hit test từng byte và hàng có selection | IPC grouped, test chọn và kéo, native 8/16/32, cuối file lớn |
| `main.tsx`, `Shell.tsx` | App và Shell nhận cả dữ liệu tab không dùng | Selector chỉ lấy trường liên quan, giữ đủ dữ liệu cho editor và split | Cặp đảo thứ tự App 693 → 539, Shell 944 → 788 lượt render |
| `jobs.rs`, `state.ts` | Thu hồi output lớn trong mutex và báo Failed khi ID vừa bị clear | Drop ngoài khóa, chỉ dọn đúng ID khi native trả JobCancelled sau start | [J01/J02](JOBS.md). P95 đỉnh chờ poll 3.705,5 → 45,1 µs ở bài tranh khóa 10.000 dòng. Lỗi thật vẫn hiện |
| `report.rs`, `pdf.rs`, `export.rs` | Giữ nhiều bản dữ liệu trung gian | Dùng chung snapshot, ghi dần qua file tạm, kiểm tra nguồn và kích thước trước công bố | Năm định dạng khớp SHA-256 trên fixture cố định, test lỗi ghi và chống ghi đè |
| `styles.css` | Footer và mép kéo Jobs tràn 2 px | Điều chỉnh ranh giới vùng nội dung | 14 ảnh native 96 DPI có độ tràn tài liệu bằng 0 |

Công cụ đo ở `src-tauri/src/timing.rs`, `storage/profiling.rs`, các example Rust và `scripts/`. Không thêm kênh telemetry hoặc dịch vụ runtime. Giữ polling 160 ms vì 294 lần gọi không có poll muộn, không poll khi idle, công việc Rust trung vị 14,35 µs khi chạy ba job. Không đổi engine.

## 7. Đánh giá rò rỉ bộ nhớ

**Suspected retention.** Mỗi phiên M07 kéo dài ít nhất 15 phút, 601 và 600 chu kỳ. Ở 24/24 mốc sau đóng mỗi phiên, tab, trang cache, job và vị trí về 0. Median renderer ở ba đoạn 5 phút sau sửa tăng 273,33 → 301,13 → 341,51 MiB. Handle toàn cây 3.319 → 3.307 → 3.311. Bốn đối chứng 200 vòng cho thấy việc gắn debugger ảnh hưởng số đo, thời điểm thu gom thay đổi và số node đang gắn ổn định. Chưa có đường tham chiếu chứng minh leak. [Vòng đời và đối chứng](RESOURCE_LIFECYCLE.md).

## 8. Kiểm thử hồi quy

| Bộ kiểm thử | Trước | Hiện tại | Kết quả |
|---|---:|---:|---|
| Rust | 48 | 59 | PASS |
| Vitest | 47 | 55 | PASS |
| Playwright | 22 | 22 | PASS |
| Tổng sản phẩm | 117 | 136 | PASS |
| Node kiểm thử profiler | N/A | 5 | PASS |

Không có test sản phẩm thất bại trong lượt cuối. [Báo cáo hồi quy](REGRESSION_REPORT.md) ghi lại cảnh báo lúc Playwright dừng server và những lần đo không hoàn chỉnh.

## 9. Xác minh phát hành

| Yêu cầu | Trạng thái | Bằng chứng |
|---|---|---|
| fmt, check, Clippy, lint, typecheck, build | PASS | Log từng lệnh và mã thoát 0 |
| Tauri dev, WebView2 và release thử | PASS | Home thật trên debug, ba lần mở lại release, ngôn ngữ, theme, CSP, font và giấy phép |
| Production x64 và NSIS | PASS | 38.006.784 và 8.750.021 byte. Manifest `target/phase2-release/SHA256SUMS.txt` |
| Cài mới offline, khởi động lại, gỡ, cài lại | PASS | Hai Windows Sandbox mới, giữ DB và đọc lại Light |
| Thay bản dựng cùng version | PASS | 0.1.0 đợt 1 → 0.1.0 đợt 2, so khớp payload độc lập |
| Nâng version, migration thực và tài khoản tiêu chuẩn | NOT VERIFIED | Hai gói cùng version, Sandbox dùng token admin |
| Native 96 DPI | PASS | 1366×768 và 1536×864, 7 trạng thái mỗi cỡ |
| Native 125%, 150%, màn hình lớn và kéo từ Explorer | NOT VERIFIED | Máy chủ 1920×1080, 96 DPI. Chromium scale chỉ là mô phỏng |

## 10. Giới hạn còn lại

A09 chưa đạt. A10 và cuộn chưa đạt ổn định, các lượt có tải nền cao được giữ trong thống kê. Chưa tách riêng từng allocation GPU hoặc thời gian nội bộ của transport Tauri. M07 dài chạy trên debug trước chỉnh sửa cuối cho tab đã hydrate. Không có bằng chứng dài hạn tương đương trên release không gắn debugger. Cần WebView2 Runtime có sẵn. [Chi tiết kiểm tra Windows](RELEASE_VERIFICATION.md).

## 11. Khuyến nghị cuối

**INTERNAL TESTING.** Trước Public Beta, ưu tiên đối chứng renderer dài hơn trên release tách biệt và đo A10 trên máy ổn định. Kiểm tra cài bằng tài khoản tiêu chuẩn, nâng từ version cũ có dữ liệu và DPI laptop 1920×1200 ở 125%, sau đó hoàn tất ma trận Windows. Không hạ mục tiêu RAM, giảm dữ liệu phân tích hoặc thay cơ chế bảo vệ để đạt chỉ số.
