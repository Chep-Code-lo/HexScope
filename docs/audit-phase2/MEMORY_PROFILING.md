# A09 · Phân rã bộ nhớ theo tiến trình

Ngày 27-12-2026. Windows 11 Pro x64, Intel Core Ultra 5 125H, 18 luồng logic, RAM cấu hình khoảng 31,5 GiB. Màn hình chính 1.920 × 1.080, 96 DPI. WebView2 159.0.4402.72. Dùng bản release từ đợt kiểm tra trước với identifier `app.hexscope.audit`, SHA-256 `908C1B5CD19B705679E2619A62AA538AC4862E4017223E2774FDF82884583150`. Bản production có identifier khác. Máy vẫn chạy các tác vụ phát triển độc lập, gồm đo vòng đời trên host debug. Các cây đó và PowerShell đo đạc được loại khỏi tổng số, nhưng vẫn có thể ảnh hưởng lịch CPU và áp lực RAM.

## Cách tái hiện

Chạy từ thư mục gốc của dự án bằng PowerShell Windows x64, có Node.js cho công cụ tổng hợp. `-Output` phải là thư mục mới bên dưới `.local`. Mặc định lấy mẫu mỗi giây trong 305 giây. Không dùng bản người dùng trong `target/release` hoặc `target/audit-release`.

```powershell
powershell.exe -NoProfile -File scripts/profile-memory.ps1 -Executable .local/phase2/before-release/hexscope.exe -Output .local/phase2/M01-M02-repeat -Mode Idle -DurationSeconds 305 -IntervalMs 1000
powershell.exe -NoProfile -File scripts/profile-window-size.ps1 -Executable .local/phase2/before-release/hexscope.exe -Label gpu-area-repeat
node --test scripts/summarize-memory.test.mjs
```

Chế độ `-Executable` yêu cầu bản benchmark đã được build với identifier riêng trong `.local/phase2`. Script kiểm tra tên, vị trí và dấu hiệu identifier trước khi chạy. Đây là kiểm tra tránh chọn nhầm build, không xác thực nguồn gốc một tệp lạ. Mỗi lần khởi chạy dùng thư mục WebView2 mới. Tauri vẫn dùng AppData riêng của identifier audit cho SQLite. Không áp dụng cờ giảm RAM, không trim working set, không ép GC, không sửa DPI và không dùng CDP cho lượt release idle. Khi hết giờ, script gửi yêu cầu đóng cho đúng tiến trình nó đã tạo và chờ 5 giây trước khi buộc dừng chính đối tượng tiến trình đó nếu còn chạy.

Đối với một host benchmark đã được harness tạo, truyền PID qua `-RootProcessId`. Chế độ này chỉ đọc số liệu và kết thúc nếu PID gốc thoát hoặc hết thời gian. Nó không thay kích thước hay đóng cửa sổ. Ví dụ trong PowerShell, biến `$benchmarkId` là PID trả về từ lần khởi chạy benchmark đã cách ly.

```powershell
powershell.exe -NoProfile -File scripts/profile-memory.ps1 -RootProcessId $benchmarkId -Output .local/phase2/active-repeat -Mode Active -DurationSeconds 120 -IntervalMs 250
node scripts/summarize-memory.mjs .local/phase2/active-repeat
```

### Dữ liệu và cách tính

- `processes.csv` lưu một dòng cho mỗi PID ở từng mốc. Các trường gồm sample, thời gian UTC, thời gian từ đồng hồ đơn điệu, mode, PID, PPID, vai trò, private bytes, working set, peak working set suốt đời PID, CPU tích lũy tính bằng ms, số luồng, handle và giờ tạo PID. `ProcessSnapshot.cs` chụp quan hệ cha con qua Tool Help. Script đối chiếu thứ tự tạo tiến trình và cache vai trò theo PID cộng thời điểm tạo để tránh nhầm PID được tái sử dụng. Dòng lệnh chỉ được đọc trong RAM để phân loại các tiến trình WebView2 con mới, không ghi vào CSV hoặc JSON.
- `tree.csv` cộng bộ đếm ở từng mốc. `run.json` lưu thông số thử nghiệm. `summary.json` có min, median, max, P95 nearest-rank khi có ít nhất 20 quan sát, thống kê từng PID, độ lệch mốc và độ giãn mẫu thực. Chạy lại `summarize-memory.mjs` trên thư mục kết quả để tái tạo hai tệp dẫn xuất. Giữ toàn bộ dữ liệu thô và hồ sơ WebView2 trong `.local`, không đưa đường dẫn cá nhân vào tài liệu.
- CPU chuẩn hóa bằng 100 nhân tổng chênh lệch CPU của cùng PID và thời điểm tạo, chia cho thời gian thực giữa hai mẫu rồi chia số luồng logic. Mốc đầu không có delta. Khi tập PID thay đổi, cờ `processSetChanged` cảnh báo delta có thể thiếu thời gian của tiến trình xuất hiện hoặc biến mất. Trung bình có trọng số chỉ dùng khoảng có tập PID ổn định. Trên Windows, nhiều khoảng ngắn có thể ghi 0 vì độ phân giải bộ đếm CPU.
- Quy đổi MiB theo 1.048.576 byte. Private bytes phản ánh cam kết bộ nhớ riêng. Tổng working set có thể đếm trùng trang chia sẻ. Peak của cả cây ở đây là giá trị lớn nhất của tổng working set tại cùng một mẫu. Tổng các đỉnh trọn đời của từng PID được lưu riêng trong CSV, do các đỉnh này có thể xảy ra ở những thời điểm khác nhau. Bộ nhớ riêng của tiến trình GPU cũng không đồng nghĩa dung lượng VRAM.
- Chế độ Idle tách cửa sổ từ giây 30. Mốc đo căn theo tuổi tiến trình gốc cho lượt tự khởi chạy, theo thời gian gắn profiler cho lượt PID. Chọn mẫu gần nhất trong một chu kỳ, giữ lại thời điểm quan sát thực. Khi lấy mẫu trễ, bỏ nhịp đã lỡ, không nội suy dữ liệu. Có thể bỏ sót đỉnh ngắn hơn khoảng giữa hai lần lấy mẫu.

### Kiểm tra công cụ

Bộ `node --test scripts/summarize-memory.test.mjs` đạt 5/5, gồm ghép mốc UTC, cộng nhiều PID cùng vai trò, chia cửa sổ thời gian, median, P95, xử lý PID tái sử dụng, trọng số thời gian và từ chối bộ dữ liệu lỗi. Chế độ PID đã được thử trong 3 giây trên host benchmark và xác nhận host vẫn chạy. Thử lần nữa với ngân sách 60 giây, profiler tự dừng sau 18 mẫu khi driver riêng đóng host, ghi nhận `root-exited`. Một lần thăm dò bổ sung trong 5 giây trên PID đang nghỉ, đặt chu kỳ 100 ms, nhận 42 mẫu, khoảng cách median 99 ms, P95 203 ms và lớn nhất 784 ms. Truy vấn vai trò lần đầu có chi phí đáng kể. Bản script sau khi thử gom truy vấn vai trò và đọc bảng tiến trình theo lô để tránh .NET Framework tải lại toàn bộ bảng cho mỗi PID. Lượt M01–M02 bắt đầu trước thay đổi này, thống kê dùng thời gian quan sát thực.

## M01 và M02 · Một phiên release, từ khởi động đến năm phút nghỉ

**Bộ nhớ riêng sau khi ổn định có median 205,38 MiB, cao hơn mục tiêu 180 MiB.** Trong đó tiến trình GPU WebView2 có median 115,72 MiB, xấp xỉ 56,34% median cả cây. Host Rust có median 5,78 MiB. Sau mốc 30 giây, cả cây giữ 7 tiến trình. Không có bằng chứng bộ nhớ tăng liên tục trong khoảng quan sát này.

Thư mục cục bộ `.local/phase2/M01-M02-before`. Lấy mẫu từ 13:13:38,557 tới 13:18:42,683 UTC. Trong ngân sách 305 giây kể từ lúc gọi khởi chạy có 304 mốc, không bỏ qua tiến trình khi đọc bộ đếm. Khoảng cách thực min 907 ms, median 1.000 ms, P95 1.024 ms, max 2.017 ms. Mốc đầu tiên mới thấy host Rust ở tuổi 86 ms. Không dùng bộ nhớ của mốc này làm giá trị idle.

| Mốc dự kiến (s) | Tuổi PID thực (s) | Private MiB | Tổng WS MiB | Tổng CPU tích lũy (ms) | PID / luồng / handle |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1,181 | 207,98 | 429,13 | 1.484,375 | 7 / 183 / 2.929 |
| 5 | 5,234 | 210,96 | 436,85 | 1.546,875 | 7 / 185 / 3.025 |
| 10 | 10,189 | 210,97 | 436,91 | 1.562,500 | 7 / 185 / 3.025 |
| 30 | 30,214 | 211,86 | 446,16 | 1.687,500 | 7 / 183 / 3.098 |
| 60 | 60,199 | 207,80 | 438,84 | 1.703,125 | 7 / 191 / 3.125 |
| 120 | 120,209 | 205,57 | 440,43 | 1.843,750 | 7 / 187 / 3.153 |
| 300 | 300,188 | 205,46 | 441,28 | 1.890,625 | 7 / 183 / 3.103 |

### Cửa sổ nghỉ từ 30 giây

Có 275 mốc. Trung bình CPU chuẩn hóa có trọng số **0,00568%**, tính các khoảng ổn định kết thúc từ giây 30, tổng độ dài 274,999 giây. Mức đỉnh một khoảng cao hơn trung bình vì CPU được hạch toán theo bước thời gian. Các mốc cách nhau trong cùng một phiên không tương đương 275 lần khởi động độc lập.

| Chỉ số | Min | Median | P95 | Max |
| --- | ---: | ---: | ---: | ---: |
| Private MiB | 205,09 | 205,38 | 209,88 | 211,86 |
| Tổng WS MiB | 438,84 | 440,66 | 447,25 | 447,46 |
| Luồng | 178 | 181 | 193 | 193 |
| Handle mọi loại | 3.098 | 3.119 | 3.157 | 3.157 |
| CPU chuẩn hóa từng khoảng (%) | 0 | 0 | 0 | 0,77969 |

Mỗi dòng sau là một PID trong chính phiên này. Private theo thứ tự min, median, P95, max. WS là median, peak WS là đỉnh trọn đời do Windows ghi nhận tới cuối phiên. CPU là thời gian tích lũy lớn nhất quan sát được. Luồng và handle là median độc lập, không cộng các median để thay thế tổng ở cùng một thời điểm.

| Vai trò | PID / PPID | Private MiB | WS / peak WS MiB | CPU ms | Luồng / handle |
| --- | --- | ---: | ---: | ---: | ---: |
| Rust | 9464 / 9508 | 5,62 / 5,78 / 5,84 / 5,84 | 28,57 / 30,68 | 156,250 | 28 / 322 |
| Browser | 38052 / 9464 | 29,47 / 29,57 / 30,86 / 30,87 | 109,02 / 109,87 | 796,875 | 48 / 1.237 |
| Renderer | 28116 / 38052 | 32,98 / 33,28 / 34,63 / 36,34 | 77,77 / 80,91 | 234,375 | 28 / 356 |
| GPU | 34012 / 38052 | 115,59 / 115,72 / 116,81 / 116,94 | 145,30 / 150,22 | 453,125 | 39 / 497 |
| Utility network | 19336 / 38052 | 10,83 / 10,89 / 11,35 / 11,51 | 41,68 / 42,03 | 187,500 | 20 / 339 |
| Utility storage | 31796 / 38052 | 7,02 / 7,02 / 7,12 / 7,18 | 22,47 / 22,64 | 15,625 | 10 / 191 |
| Crashpad | 26128 / 38052 | 2,98 / 3,08 / 3,52 / 3,52 | 15,86 / 21,81 | 78,125 | 9 / 177 |

Tên utility hoặc crashpad là vai trò WebView2, không chứng minh có lưu lượng mạng hay gửi dữ liệu. Mốc [207,13 MiB của đợt trước](../audit/PERFORMANCE_BASELINE.md) dùng ba lượt ngắn và cách lấy mẫu khác. Chênh lệch giữa hai con số không được xem là cải thiện do sửa mã.

### M01 và M02 · Đối chiếu bản release sau thay đổi

Dùng cùng identifier cách ly, cùng runtime và cùng thời lượng, SHA-256 của bản thử sau là `8791772AD6147C11DA21F5BB35A87A97BB1C083441AA9369412F3E62413D4A4C`. Tái hiện bằng lệnh sau, chọn tên đầu ra mới cho mỗi lượt.

```powershell
powershell.exe -NoProfile -File scripts/profile-memory.ps1 -Executable .local/phase2/after-release/hexscope.exe -Output .local/phase2/M01-M02-after-repeat -Mode Idle -DurationSeconds 305 -IntervalMs 1000
```

Lượt `M01-M02-after` bị loại. PowerShell báo `InvokeMethodOnNull` khi mới ghi 5 trong 7 dòng của mẫu 69. Log cũ không ghi số dòng gây lỗi. Bổ sung kiểm tra các thuộc tính thời gian trước khi gọi phương thức, ghi cả mốc sau khi đã thu đủ bộ đếm và báo số mốc bị loại. Không đủ bằng chứng chỉ đích danh thuộc tính đã gây lỗi. Chạy lại toàn bộ vào `M01-M02-after2`, mã thoát 0, trạng thái `idle 0`. Cả 7 PID đã thoát khi kiểm tra sau kết thúc. Không ghép phần còn lại của lượt hỏng vào bảng.

Lượt hợp lệ từ 13:29:18,470 tới 13:34:22,799 UTC, 304 mốc, 0 mốc loại bỏ, 0 tiến trình thiếu số đo. Khoảng cách min 931 ms, median 999 ms, P95 1.024 ms và max 1.963 ms.

| Tuổi dự kiến (s) | Tuổi PID thực (s) | Private MiB | Tổng WS MiB | CPU tích lũy ms | PID / luồng / handle |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | 1,571 | 201,54 | 420,32 | 1.656,250 | 7 / 179 / 2.867 |
| 5 | 4,540 | 202,02 | 421,84 | 1.687,500 | 7 / 181 / 2.931 |
| 10 | 10,497 | 203,66 | 428,86 | 1.718,750 | 7 / 184 / 3.003 |
| 30 | 30,480 | 205,39 | 438,36 | 1.890,625 | 7 / 184 / 3.088 |
| 60 | 60,509 | 202,19 | 432,96 | 2.062,500 | 7 / 194 / 3.139 |
| 120 | 120,483 | 202,46 | 438,36 | 3.359,375 | 7 / 192 / 3.175 |
| 300 | 300,471 | 202,05 | 439,36 | 3.437,500 | 7 / 186 / 3.137 |

| Từ 30 s, 275 mẫu | Min | Median | P95 | Max |
| --- | ---: | ---: | ---: | ---: |
| Private MiB | 201,69 | 202,10 | 204,69 | 209,23 |
| Tổng WS MiB | 432,96 | 438,83 | 440,38 | 444,84 |
| Luồng | 182 | 186 | 197 | 197 |
| Handle mọi loại | 3.088 | 3.152 | 3.177 | 3.182 |
| CPU chuẩn hóa từng khoảng (%) | 0 | 0 | 0,17396 | 2,44032 |

| Vai trò | PID / PPID | Private min / median / P95 / max MiB | WS / peak WS MiB | CPU ms | Luồng / handle median |
| --- | --- | ---: | ---: | ---: | ---: |
| Rust | 38556 / 36236 | 5,73 / 5,79 / 5,85 / 5,85 | 28,25 / 30,34 | 93,750 | 28 / 324 |
| Browser | 16856 / 38556 | 28,42 / 30,82 / 31,03 / 35,64 | 112,38 / 133,89 | 2.031,250 | 48 / 1.244 |
| Renderer | 11248 / 16856 | 32,93 / 32,95 / 34,80 / 36,14 | 76,82 / 79,29 | 421,875 | 31 / 372 |
| GPU | 25884 / 16856 | 110,88 / 111,03 / 111,70 / 111,75 | 140,67 / 143,95 | 578,125 | 39 / 497 |
| Utility network | 7288 / 16856 | 11,05 / 11,40 / 11,59 / 12,36 | 42,34 / 44,36 | 281,250 | 22 / 344 |
| Utility storage | 25848 / 16856 | 7,04 / 7,04 / 7,14 / 7,19 | 22,47 / 22,64 | 15,625 | 10 / 191 |
| Crashpad | 26416 / 16856 | 2,98 / 3,08 / 3,52 / 3,53 | 15,88 / 21,82 | 62,500 | 9 / 177 |

Private median cả cây giảm từ 205,38 xuống 202,10 MiB, chênh lệch quan sát **1,60%**. Riêng GPU có median thấp hơn 4,69 MiB trong khi Rust tăng 0,01 MiB. CPU chuẩn hóa trung bình có trọng số tăng từ 0,00568% lên **0,03283%**, vẫn dưới mục tiêu 0,1%. Browser tích lũy thêm 1.234,375 ms CPU giữa mốc nghỉ đầu và cuối của bản sau. Trong cùng khoảng, CPU tích lũy của Rust giữ nguyên 93,75 ms. Chỉ có một phiên hợp lệ trên mỗi build, thay đổi cách lấy mẫu và tải máy có thể ảnh hưởng kết quả. Không quy chênh lệch này cho một tối ưu cụ thể. **Mục tiêu 180 MiB vẫn chưa đạt.**

## Đối chứng riêng về kích thước cửa sổ và bộ nhớ GPU

Dùng cùng bản release, sáu lần khởi chạy độc lập, thứ tự đảo chiều ở ba lần sau, mỗi lần 22 giây. Mỗi tiến trình khởi tạo ở kích thước mặc định. Script chờ khung ban đầu ổn định rồi dùng `SetWindowPos` với `SWP_NOZORDER | SWP_NOACTIVATE`, chỉ sau khi đối chiếu HWND với PID do chính script tạo. `GetClientRect` cho kích thước vùng hiển thị và `GetWindowRect` gồm cả khung resize. Cả sáu lần đều đối chiếu đầu và cuối, `GetDpiForWindow` trả 96 DPI tương ứng 100%. Không thay đổi cấu hình màn hình. Đây là quan sát cửa sổ Windows thật ở 100%, chưa xác minh 125% hoặc 150%.

Lần thăm dò đầu dừng do kích thước mới chưa được áp dụng khi Tauri khởi tạo. Sau khi bổ sung thời gian chờ và kiểm tra lại kích thước, chạy lại trọn sáu lượt, ghi vào `.local/phase2/gpu-area-confirmed/comparison.json`. Không gộp lượt chưa xác nhận. Mỗi dòng là median 40 mốc với chu kỳ yêu cầu 250 ms, tuổi PID từ 10 giây tới trước 20 giây. Cột còn lại được tính bằng tổng trừ GPU tại từng mẫu rồi lấy median.

| Lượt | Vùng hiển thị | Khung ngoài | Private cả cây MiB | Private GPU MiB | Private còn lại MiB |
| ---: | --- | --- | ---: | ---: | ---: |
| 1 | 1.360 × 850 | 1.376 × 859 | 203,84 | 110,68 | 93,16 |
| 2 | 960 × 600 | 976 × 609 | 211,48 | 115,09 | 96,39 |
| 3 | 1.600 × 1.000 | 1.616 × 1.009 | 223,95 | 125,59 | 98,35 |
| 4 | 1.600 × 1.000 | 1.616 × 1.009 | 217,48 | 123,30 | 94,18 |
| 5 | 960 × 600 | 976 × 609 | 209,65 | 113,12 | 96,53 |
| 6 | 1.360 × 850 | 1.376 × 859 | 204,15 | 110,77 | 93,38 |

Trong hai chuỗi, cửa sổ lớn có GPU private cao hơn mặc định lần lượt 14,91 và 12,53 MiB. Cửa sổ nhỏ cũng cao hơn mặc định 4,41 và 2,35 MiB. Thử nghiệm có tác động của việc thay kích thước sau khởi tạo. Không thể suy ra quan hệ tuyến tính theo diện tích, chi phí chính xác của từng bề mặt hiển thị hay lợi ích khi thu nhỏ kích thước mặc định. Duy trì cấu hình sản phẩm hiện tại. A09 còn mở vì cả sáu lượt đều vượt 180 MiB và chưa tách được chi tiết cấp phát bên trong WebView2.

## M03–M07 · Ghép các mốc giao diện với cây tiến trình đang hoạt động

Sau khi `profile-lifecycle.mjs` đã ghi `result.json` và tiến trình lấy mẫu đã ghi `tree/run.json`, chạy lệnh dưới đây trên đúng thư mục của lượt đo.

```powershell
node scripts/join-lifecycle.mjs .local/phase2/M03-M07
```

Tệp `timeline.csv` giữ thứ tự thao tác và số lần ghé lại cùng màn hình. Tệp `timeline.json` thêm tổng hợp và ba khoảng thời gian bằng nhau của vòng lặp dài. Ghép `Date.now()` của WebView2 với thời gian UTC trong CSV, lấy mốc gần nhất, bỏ trống khi cách hơn một chu kỳ. Giá trị `deltaMs` âm nghĩa là profiler lấy mẫu trước marker. Cờ `sharedTick` cho biết nhiều marker dùng chung một mẫu, nên không thể suy ra chênh lệch RAM giữa các thao tác này. Chỉ số DOM đếm phần tử còn gắn vào document, trong khi `Nodes` và `JSEventListeners` của CDP còn phụ thuộc chu kỳ thu gom rác.

Chạy với host **debug** từ snapshot `9ce0a9b`, identifier `app.hexscope.phase2long`, Vite cổng 1431 và CDP trên loopback, hồ sơ SQLite kiểm thử, thư mục WebView2 tách riêng. Driver mở trước 20 fixture lành tính rồi đóng tất cả để có danh sách recent dùng cho thao tác tiếp theo. M03 Home xuất hiện sau bước làm nóng này. Ngoài các vai trò release, debug có thêm console host. PID 5340, PPID 16068 được xác nhận là conhost.exe. Lượt dài ghi nhãn `other` cho PID này, bản profiler sau đó phân biệt `console-host` trong lần thử 4 giây cùng cây. Không dùng số liệu ở phần này để kiểm tra mục tiêu 180 MiB của release hoặc để kết luận thay đổi do bản build mới.

### M03 và M04 · Từ mở một file tới 20 tab

| Mốc | Độ lệch mẫu (ms) | Private cả cây MiB | Renderer MiB | GPU MiB | Rust MiB | JS heap dùng MiB | DOM gắn |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Home | −889 | 266,55 | 95,63 | 114,07 | 4,89 | 17,00 | 623 |
| Overview | −948 | 266,55 | 95,63 | 114,07 | 4,89 | 14,80 | 482 |
| Hex | +680 | 287,36 | 109,93 | 118,24 | 6,70 | 20,53 | 1.839 |
| Đóng, chờ 2,5 s | +113 | 307,04 | 113,80 | 130,02 | 6,71 | 16,24 | 623 |
| 5 tab | +257 | 320,60 | 127,05 | 130,20 | 6,74 | 19,56 | 518 |
| 10 tab | +204 | 330,20 | 136,38 | 130,45 | 6,75 | 21,13 | 563 |
| 20 tab | −195 | 351,45 | 157,29 | 130,59 | 6,75 | 22,44 | 688 |
| Đóng hết, 10 s | +346 | 345,00 | 164,42 | 117,11 | 6,61 | 34,38 | 623 |
| Đóng hết, 30 s | +329 | 272,34 | 90,96 | 117,16 | 6,59 | 10,34 | 623 |
| Đóng hết, 60 s | +326 | 291,79 | 93,60 | 135,75 | 6,57 | 10,34 | 623 |

Home và Overview chỉ cách nhau 59 ms nên dùng chung mốc tiến trình. Mẫu gần Hex có thể đã qua thao tác đóng tab. Các cột private của M03 chỉ mô tả vùng thời gian xung quanh thao tác. Ở M04, từ giây 10 đến 30 sau đóng, private renderer giảm từ 164,42 xuống 90,96 MiB trong khi JS heap giảm 34,38 xuống 10,34 MiB. Đến giây 60, riêng GPU tăng thêm 18,59 MiB so với giây 30. Một lần đo ngay sau đóng dễ dẫn tới kết luận sai về rò rỉ.

### M05 · Chuyển module

Driver mở hai tài liệu lành tính, thay màn hình và chờ 1,1 giây tại mỗi lượt. Các số sau là mẫu tiến trình gần thời điểm đánh dấu. Một số khoảng đo đã bao gồm chuyển sang màn hình kế tiếp. Không chạy decode hoặc scan chỉ để tạo tải. Mốc số liệu khi mở trang YARA không đại diện cho một lần quét.

| Mốc | Độ lệch mẫu (ms) | Private cả cây MiB | Renderer MiB | GPU MiB | JS heap dùng MiB | DOM gắn |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Home lượt đầu | −287 | 289,97 | 91,31 | 136,20 | 13,39 | 642 |
| Hex | +285 | 302,38 | 102,72 | 136,75 | 16,50 | 1.848 |
| Assembly | +97 | 302,09 | 102,43 | 136,74 | 18,67 | 457 |
| Strings | −56 | 303,05 | 103,31 | 136,71 | 15,54 | 431 |
| Entropy | −246 | 302,35 | 103,89 | 136,41 | 17,30 | 434 |
| Map | −395 | 303,20 | 104,66 | 136,45 | 19,00 | 434 |
| YARA | +219 | 306,86 | 107,44 | 136,75 | 11,02 | 450 |
| Diff | +39 | 306,72 | 105,62 | 138,18 | 15,70 | 819 |
| Reports | +498 | 308,88 | 105,79 | 140,50 | 15,77 | 446 |
| Settings | +95 | 314,40 | 109,46 | 142,19 | 19,65 | 426 |
| About | −70 | 315,12 | 111,11 | 141,91 | 21,06 | 351 |
| Home lượt cuối | +104 | 319,77 | 114,05 | 143,48 | 15,32 | 642 |
| Đóng hai tab | 0 | 319,77 | 114,05 | 143,48 | 17,96 | 623 |

Lượt Home cuối và lúc đóng hai tab dùng chung mẫu tiến trình. Bảng chọn các mốc điển hình, `timeline.csv` giữ cả 21 lượt mở màn hình và lần đóng ở M05.

### M06 và M07 · 601 chu kỳ trong hơn 15 phút

Từ 13:15:14,673 đến 13:31:58,664 UTC, profiler lấy 1.003 mốc, mỗi mốc 8 tiến trình, 0 lần bỏ qua PID. Khoảng cách trung vị 1.000 ms, P95 1.026 ms, max 1.988 ms. Đã kiểm tra host PID 16068 thoát và bộ đo kết thúc với mã 0, lý do `root-exited`. Cả 58 marker M03–M07 đều có điểm gần trong một chu kỳ, 4 marker dùng chung điểm. Sai lệch tuyệt đối median 315,5 ms, P95 697 ms, max 948 ms.

Trong 900,70 giây của phần tải dài, driver thực hiện 601 lần mở, xem Hex tại vị trí thay đổi rồi đóng, thêm một tab phụ mỗi 12 lượt. Các lượt đầu chạy liền nhau. Driver điều tiết từ chu kỳ 100 để bao phủ đủ thời gian, vì thế tốc độ thao tác ở ba khoảng dưới đây không giống nhau. Có 900 mẫu tiến trình từ mốc đóng sau M05 tới trước M07-end. Đây là host debug có CDP. Chỉ số CPU gồm thời gian thao tác xen các khoảng chờ.

| Giai đoạn | Mẫu | Private cả cây min / median / P95 / max MiB | WS median / max MiB | Rust median MiB | GPU median MiB | Renderer median MiB | Luồng / handle median | CPU chuẩn hóa có trọng số |
| --- | ---: | --- | --- | ---: | ---: | ---: | --- | ---: |
| 1/3 đầu | 300 | 319,77 / 522,92 / 539,53 / 543,23 | 787,47 / 806,86 | 6,81 | 165,84 | 293,04 | 193 / 3.326 | 4,482% |
| 1/3 giữa | 300 | 445,81 / 558,12 / 574,47 / 580,65 | 820,86 / 839,63 | 7,81 | 166,24 | 326,04 | 191 / 3.323 | 3,067% |
| 1/3 cuối | 300 | 497,54 / 590,57 / 604,72 / 608,83 | 849,71 / 865,58 | 7,83 | 163,76 | 360,12 | 189 / 3.321 | 3,022% |
| Toàn bộ | 900 | 319,77 / 556,73 / 601,87 / 608,83 | 820,06 / 865,58 | 7,74 | 165,76 | 324,75 | 191 / 3.323 | 3,523% |

Toàn bộ 24 mốc sau mỗi 25 lượt tới lượt 600 đều có 0 tab, 0 job trong store, 0 vị trí lưu ở frontend, 0 trang cache hoàn tất, 0 canvas, 0 Inspector, 0 Hex Viewer và 623 phần tử đang gắn trong document. Số phần tử trên giao diện luôn ổn định trong khi `Nodes` do CDP báo dao động 758–29.239, listener 260–2.134. Bộ đếm này không ánh xạ trực tiếp sang đối tượng không thể thu hồi.

| Mốc | Độ lệch (ms) | Private MiB | Renderer MiB | GPU MiB | Rust MiB | JS heap dùng MiB | Handle | Listener CDP |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 25 | −46 | 474,61 | 254,73 | 156,64 | 6,50 | 14,25 | 3.357 | 433 |
| 100 | +136 | 493,66 | 270,35 | 159,51 | 6,73 | 30,20 | 3.335 | 788 |
| 200 | +328 | 528,43 | 296,56 | 167,57 | 7,00 | 35,63 | 3.318 | 624 |
| 300 | +172 | 547,98 | 316,27 | 166,11 | 7,10 | 11,89 | 3.338 | 260 |
| 400 | +464 | 521,14 | 289,72 | 165,13 | 8,15 | 21,03 | 3.322 | 1.086 |
| 500 | +369 | 590,39 | 361,41 | 163,51 | 8,08 | 35,63 | 3.321 | 639 |
| 600 | +363 | 603,12 | 375,22 | 163,54 | 7,79 | 12,08 | 3.321 | 2.049 |
| Kết thúc 601 lượt | +324 | 607,34 | 377,64 | 164,20 | 7,79 | 22,94 | 3.321 | 994 |
| Chờ 10 giây | −697 | 495,51 | 281,10 | 150,03 | 7,79 | 11,38 | 3.313 | 260 |

**Điểm cần theo dõi là renderer.** So sánh median phần đầu với phần cuối, cả cây tăng 67,65 MiB, riêng renderer tăng 67,08 MiB. Sau khi kết thúc, private cả cây giảm 111,83 MiB tại mốc nghỉ gần 10 giây, trong đó renderer giảm 96,54 MiB. Mốc cuối vẫn cao hơn lúc chưa bắt đầu vòng lặp. Không thấy bằng chứng chính từ cache trang đã hoàn tất, số tab, listener còn gắn hoặc handle hệ điều hành. Dữ liệu hiện tại chưa tách được bộ nhớ do allocator giữ, bộ đệm bên ngoài JS heap, công cụ CDP và đối tượng thật sự còn tham chiếu. Không kết luận có hoặc không có rò rỉ. Phép đối chiếu cần thiết là cùng workload trên release với và không có CDP, kéo dài phần nghỉ rồi kiểm tra đối tượng giữ tham chiếu trong renderer nếu xu hướng lặp lại.

## M01/M02 · Lượt xác nhận thứ hai sau sửa

Bản `final-release` có mã SHA-256 `72BDA85F41686E54B64E978FD28154CB35D1567648DD0435BC534E34E67C676C`. Đây là host Tauri release cô lập dùng cùng định danh audit. Khác biệt ở frontend so với production cuối là điều kiện chọn thời điểm gọi Inspector cho tab đã tải. Không mở tài liệu trong phép đo này. 305 mẫu trong 305 giây, không thiếu tiến trình hoặc bỏ tick. 275 mẫu sau 30 giây. Giữ lại cả hai lần đo thành công, kể cả lần cao hơn. Mốc thời gian lấy gần nhất với tuổi tiến trình gốc.

| Giây | Private cả cây (MiB) | Sai lệch ms |
|---:|---:|---:|
| 1 | 208,91 | 104 |
| 5 | 208,11 | 113 |
| 10 | 208,25 | 110 |
| 30 | 208,24 | 104 |
| 60 | 208,02 | 114 |
| 120 | 207,75 | 110 |
| 300 | 207,31 | 128 |

| Thành phần | PID / PPID | Private trước | Private sau | Chênh MiB | WS sau | Peak WS quan sát* | Luồng | Handle | CPU tích lũy ms |
|---|---|---:|---:|---:|---:|---:|---:|---:|---:|
| rust | 20524 / 32508 | 5,78 | 5,77 | -0,00 | 28,77 | 30,88 | 28 | 325 | 109,375 |
| browser | 22044 / 20524 | 29,57 | 31,82 | 2,24 | 113,39 | 134,77 | 48 | 1240 | 2171,875 |
| utility-storage | 29128 / 22044 | 7,02 | 7,06 | 0,04 | 23,14 | 23,16 | 10 | 191 | 15,625 |
| gpu | 20416 / 22044 | 115,72 | 114,82 | -0,90 | 145,61 | 150,63 | 39 | 497 | 671,875 |
| renderer | 34376 / 22044 | 33,28 | 33,40 | 0,12 | 80,05 | 81,33 | 29 | 362 | 375,000 |
| utility-network | 21460 / 22044 | 10,89 | 11,43 | 0,54 | 43,43 | 45,50 | 22 | 348 | 265,625 |
| crashpad | 33184 / 22044 | 3,08 | 3,09 | 0,00 | 15,88 | 21,83 | 9 | 175 | 62,500 |

*Các cột private và WS tính bằng MiB. Peak WS ở đây là trung vị bộ đếm đỉnh tích lũy do Windows báo cho mỗi PID trong khoảng ổn định. Cột CPU là giá trị tích lũy lớn nhất. Không cộng các đỉnh riêng để suy ra peak cùng thời điểm. Kết quả toàn cây được tổng hợp theo tick rồi mới lấy median.*

- Cả cây có private min / P50 / P95 / max **205,35 / 207,39 / 209,41 / 224,68 MiB**, WS P50 **450,26 MiB**, CPU trung bình chuẩn hóa **0,03472%**. Mốc 202,10 MiB thuộc lần sau đầu tiên. Lần xác nhận được 207,39 MiB, cao hơn đối chứng 2,01 MiB. Không có bằng chứng giảm idle ổn định. Mục tiêu trung bình CPU của đợt 2 là dưới 0,1%.
- GPU chiếm 55,37% nếu so hai median. Private commit của tiến trình GPU không đo trực tiếp VRAM. Không có dữ liệu PID lịch sử để chia chính xác 207,13 MiB từ lần trước. Đợt này đo được cùng khoảng tổng và xác định tiến trình lớn nhất. Không có cơ sở cho việc hạ giới hạn worker hoặc page cache để giảm 27 MiB ở Home. Chỉ riêng các tiến trình ngoài Rust đã vượt 180 MiB trong phiên này. Nên theo dõi dải quan sát 202–208 MiB riêng trên cấu hình này và cảnh báo khi vượt dải qua nhiều lần khởi động, không thay ngưỡng chấp nhận bằng kết quả đo.

## Kết quả M03–M07 sau sửa

Đo trên host debug riêng và frontend đã có nhóm ô chờ, chọn lọc state và lấy Inspector khi mở file. Bản này đi trước tinh chỉnh cuối cho tab đã hydrate. `M03-M07-after` kết thúc với 600 chu kỳ trong 900,036 giây hoạt động, không lỗi page. 1.004 mốc cây tiến trình, một tick không đủ tiến trình bị bỏ, 900 mốc trong cửa sổ phân tích. Ghép được 58/58 marker UI, 5 marker dùng chung mẫu, sai lệch tuyệt đối P50/P95 218/455 ms. Không nội suy giá trị vào tick bị loại.

| Pha | Private cây | Rust | Renderer | GPU | JS heap | Backing store | Embedder | Listener | Node CDP | Luồng | Handle | Sai lệch ms |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| M03-home | 268,49 | 6,47 | 90,86 | 117,39 | 15,04 | 3,67 | 11,47 | 3795 | 5175 | 196 | 3148 | 48 |
| M03-overview | 268,49 | 6,47 | 90,86 | 117,39 | 17,01 | 3,67 | 12,93 | 3982 | 5467 | 196 | 3148 | -19 |
| M03-hex | 268,49 | 6,47 | 90,86 | 117,39 | 20,28 | 4,09 | 19,55 | 4067 | 8521 | 196 | 3148 | -399 |
| M03-closed | 285,55 | 6,47 | 100,40 | 121,45 | 10,14 | 3,69 | 4,62 | 260 | 758 | 201 | 3261 | 23 |
| M04-5 | 311,09 | 6,63 | 117,06 | 130,06 | 17,86 | 3,71 | 15,45 | 1863 | 4560 | 202 | 3259 | 132 |
| M04-10 | 330,82 | 6,64 | 136,68 | 130,18 | 21,96 | 3,73 | 31,74 | 4433 | 10815 | 202 | 3263 | 41 |
| M04-20 | 359,75 | 6,64 | 165,31 | 130,43 | 34,65 | 3,71 | 16,15 | 2132 | 5848 | 204 | 3283 | -299 |
| M04-closed-10 | 388,55 | 6,51 | 182,49 | 143,15 | 16,43 | 3,71 | 19,81 | 2644 | 6220 | 202 | 3261 | 138 |
| M04-closed-30 | 303,63 | 6,45 | 96,77 | 143,17 | 10,37 | 3,69 | 3,00 | 260 | 758 | 202 | 3350 | 111 |
| M04-closed-60 | 318,41 | 6,61 | 95,10 | 156,23 | 10,38 | 3,69 | 3,00 | 260 | 758 | 203 | 3360 | 97 |
| M07-end | 592,80 | 8,30 | 359,87 | 166,00 | 22,06 | 5,04 | 25,03 | 1128 | 8773 | 188 | 3310 | -209 |
| M07-rest | 577,84 | 8,11 | 359,87 | 151,23 | 22,06 | 5,04 | 25,03 | 1128 | 8773 | 185 | 3301 | -228 |

| Lượt / đoạn 5 phút | Mẫu | Cây | Rust | Renderer | GPU | Luồng | Handle | JS heap | Backing store | Embedder |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Trước / 1 | 300 | 522,92 | 6,81 | 293,04 | 165,84 | 193 | 3326 | 23,23 | — | — |
| Trước / 2 | 300 | 558,12 | 7,81 | 326,04 | 166,24 | 191 | 3323 | 21,03 | — | — |
| Trước / 3 | 300 | 590,57 | 7,83 | 360,12 | 163,76 | 189 | 3321 | 33,50 | — | — |
| Sau / 1 | 300 | 504,73 | 7,03 | 273,33 | 166,00 | 193 | 3319 | 17,80 | 4,98 | 23,07 |
| Sau / 2 | 300 | 535,54 | 7,01 | 301,13 | 166,72 | 187 | 3307 | 24,51 | 4,22 | 16,61 |
| Sau / 3 | 300 | 575,65 | 7,82 | 341,51 | 166,36 | 188 | 3311 | 24,54 | 4,54 | 20,11 |

Tất cả bộ nhớ trong hai bảng là MiB. Các cột trong bảng 5 phút là median. Hai trường mới từ `Runtime.getHeapUsage` chỉ có ở lượt sau, lấy tại mốc sau đóng. Không cộng các chỉ số bộ cấp phát khác nhau vào private. Lượt sau có đỉnh private 594,98 MiB, WS 855,09 MiB, CPU trong tải 2,946%. Bản gốc tương ứng 608,83 MiB, 865,58 MiB và 3,523%. Khác biệt về tải nền và GC khiến hai đỉnh không chứng minh cải thiện bền vững. Cả hai lượt đều có 24/24 mốc sau đóng với 623 node đang gắn trong document và không còn job, cache, tab, note, selection, canvas, Inspector hoặc Hex mount. Số node CDP tính cả các đối tượng khác với DOM đang gắn. Sau 10 giây ở lượt hai chưa thấy GC như cuối lượt đầu. Phân tích thêm trong [RESOURCE_LIFECYCLE.md](RESOURCE_LIFECYCLE.md).
