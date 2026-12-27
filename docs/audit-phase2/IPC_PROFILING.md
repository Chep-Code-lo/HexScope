# A10 · Thời gian IPC và dựng giao diện

## Cách đo

`scripts/profile-ipc.mjs` chỉ chèn hook vào Vite của driver. Ứng dụng phân phối không chứa plugin này. Biến `HEXSCOPE_PROFILE_IPC=1` và header `x-hexscope-profile` mang số thứ tự trong bản debug. `src-tauri/src/timing.rs` dùng Instant, tự tắt khi biên dịch release. Không đưa đường dẫn, byte file, nội dung note hoặc tham số nghiệp vụ vào JSON timing. `scripts/summarize-ipc.mjs` ghép theo ID, kiểm tra tên lệnh, tính median giữa hai phần tử khi n chẵn, phân vị nearest-rank. Chỉ hiện P90 từ 10 mẫu, P95 từ 20 và P99 từ 100. Đơn vị ms trừ n và các bộ đếm.

Đo riêng `performance.now()` trước tương tác, khi effect chạy, trước invoke, khi Promise kết thúc, lúc cập nhật store, commit React và hai requestAnimationFrame sau commit. Hai frame là chỉ dấu gần đúng cho khả năng thấy thay đổi. React Profiler quan sát commit kế tiếp của cây App, không chứng minh một pixel cụ thể đã được vẽ. Khi selector bỏ qua cập nhật, mốc kế tiếp có thể do component khác. P95 từng giai đoạn lấy độc lập, không cộng chúng lại. Các probe đo trực tiếp không có thời điểm tương tác riêng đáng tin cậy nên không báo click-to-paint cho chúng. Request đã stale không tính vào độ trễ tới commit nhưng vẫn tính trong invoke. Đặc biệt, chỉ có 26/110 phản hồi Inspector gốc được nhận lúc còn mounted trong mixed.

Rust ghi thời gian chờ worker, file, khóa, phần SQL, chuyển đổi, tạo JSON trong store, nghiệp vụ khác và resume. Phần dư bằng thời lượng invoke trừ **thời lượng** Rust của chính mẫu đã ghép. Hai domain không trừ timestamp tuyệt đối. Phần dư còn gồm định tuyến, serialize của Tauri, WebView2, logging debug và thời gian đợi JS. Không đo được từng thành phần này tách biệt. Long là số invoke trùng khoảng với ít nhất một Long Task trên renderer, không khẳng định toàn bộ thời gian là do task đó.

## Tải tái hiện

| Kịch bản | Thao tác |
|---|---|
| IPC01 | Warm-up 10 cặp notes/inspect và 5 lần đọc, sau đó 110 cặp idle, 110 lần đọc 64 KiB, 105 cặp boot/list đối chiếu JSON |
| IPC02 | 105 lần chuyển vòng 5 tab, sau hai frame gọi cặp probe. UI tự yêu cầu Inspector khi đủ thời gian |
| IPC03 | 7 nhóm, mỗi nhóm mở 15 tài liệu khi đã có 5 tab. Lấy một cặp rồi đóng phần vừa thêm |
| IPC04 | 105 lần cuộn Hex 24 px, mỗi frame gọi probe |
| IPC05 | Job hash 64 MiB đang chạy, 105 cặp, xác nhận Completed. [Điều khiển nhiều job](JOBS.md) |
| IPC06 | 105 chu kỳ ghi và đọc, sau đó xóa note thử, kiểm tra DB không còn note đó |
| IPC07 | 110 lựa chọn cách nhau 58 ms, kèm chuyển về tab trước khi đóng |
| mixed | 110 lượt mở lại cùng file 256 KiB, Overview hai frame, Hex hai frame, chờ hàng đầu và đóng. Đây là lát cắt chẩn đoán riêng so với A–E |

## Kết luận từ trace

Ở mixed gốc, P95 invoke Inspector 122,4 và notes 129,9. Rust 0,588 và 1,160. Chờ DB notes dưới 1 µs ở P95, không tương xứng với 129,9 ms. Một mẫu notes mất 189 ms khi main thread có Long Task 107 ms, React commit tạo hàng Hex trong khoảng này. P95 đợi debounce lần mở đầu đạt 188,5 ms dù timer cấu hình 30 ms. Trên IPC07 bình thường debounce P95 32 ms. Có bằng chứng scheduler giao diện và dựng ô trống đẩy lùi callback, chưa phân giải được mọi phần chi phí WebView2.

| Biến thể debug, 110 lần mở | notes P95 | inspect P95 | inspect muộn | React actualDuration P95 |
|---|---:|---:|---:|---:|
| ipc-before | 129,9 | 122,4 | 84 | 39,2 |
| ipc-scheduling, Recent hẹp, notes trước structure và inspect khi mount | 163,2 | 181,9 | 0 | 43,1 |
| ipc-grouped, thêm nhóm đang tải | 89,3 | 120,4 | 0 | 36,3 |
| ipc-after, thêm selector | 88,9 | 113,5 | 0 | 31,8 |
| ipc-final, coalesce lại tab đã hydrate | 123,4 | 117,8 | 0 | 30,4 |
| ipc-built-final, lần lặp dev | 78,6 | 85,0 | 0 | 35,2 |

Lần đổi thứ tự đầu tiên không đủ, thậm chí P95 xấu hơn. Timer ngay khi mount cũng tạo 105 lượt inspect khi chuyển nhanh IPC02 thay vì 1. Đã giới hạn gửi ngay cho tài liệu mới và đưa IPC02 về 1 lượt. Giữ timer 30 ms cho di chuyển liên tục. Một Promise đang xử lý được chia sẻ theo đúng ID, offset BigInt và endian. Khi settle hoặc bị thay thế sẽ không tái dùng kết quả cũ. Chưa áp dụng cache giá trị inspector qua các lần đọc. IPC03 có đánh đổi cụ thể. Gọi sớm trên file mới khiến P95 thời gian invoke riêng lẻ của inspect tăng từ 15,7 lên 74,7 ms. IPC06 ghi cũng có P95 từ 9,8 lên 11,5 và 13,7 ms. Không thay đổi độ bền ghi hoặc trì hoãn lưu. Hai lần sau có tải nền khác nhau nên chưa chứng minh giảm nhất quán trên máy đích.

`ipc-built-final` là lượt lặp **development**. PowerShell đã tách sai cờ, kiểm chứng bằng thư mục Vite và commit của Profiler. Giữ dữ liệu, phân nhóm đúng. Driver hiện từ chối cờ lạ và lưu frontend trong trace. Không dùng lượt này để suy ra hiệu năng bundle. Lần `ipc-recent --quick` dùng cho IPC03 với 105 yêu cầu, không gộp 20 lần mixed ngắn vào bảng.

## Các pha P95

Độ trễ từ thao tác tới invoke đã **bao gồm** debounce. Trường Build là phần nghiệp vụ ngoài DB và đọc file. Trường Update là từ khi Promise trả tới khi gọi hàm cập nhật state. Paint tính từ commit. Mốc cuối là từ thao tác ban đầu. Không có khóa SQLite trong inspect. Với notes rỗng không có dòng kết quả cần dựng thành JSON.

| Luồng | Tới invoke | Debounce | Invoke | Queue | File | Đợi DB | Giữ DB | SQL | JSON | Build | Rust | Dư | Update | Commit | Paint | Tổng UI |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| mixed.inspect.ui gốc | 237,900 | 188,500 | 122,400 | 0,094 | 0,373 | 0,000 | 0,000 | 0,000 | 0,000 | 0,131 | 0,588 | 121,996 | 0,000 | 27,600 | 62,300 | 360,500 |
| mixed.inspect.ui sau 1 | 54,100 | 0,100 | 117,800 | 0,340 | 0,409 | 0,000 | 0,000 | 0,000 | 0,000 | 0,143 | 1,276 | 117,399 | 0,100 | 19,700 | 148,200 | 287,800 |
| mixed.inspect.ui sau 2 | 58,200 | 0,100 | 85,000 | 0,085 | 0,315 | 0,000 | 0,000 | 0,000 | 0,000 | 0,171 | 0,647 | 84,475 | 0,100 | 20,600 | 157,300 | 272,600 |
| mixed.notes.ui gốc | 20,900 | — | 129,900 | 0,114 | 0,224 | 0,001 | 0,452 | 0,299 | 0,000 | 0,004 | 1,160 | 128,270 | 0,100 | 10,300 | 159,800 | 266,200 |
| mixed.notes.ui sau 1 | 20,900 | — | 123,400 | 0,571 | 0,260 | 0,001 | 0,590 | 0,481 | 0,000 | 0,005 | 1,426 | 122,652 | 0,100 | 2,800 | 145,500 | 234,800 |
| mixed.notes.ui sau 2 | 24,500 | — | 78,600 | 0,112 | 0,338 | 0,001 | 0,428 | 0,289 | 0,000 | 0,005 | 1,101 | 78,120 | 0,100 | 2,300 | 139,900 | 231,500 |
| IPC07.inspect.ui gốc | 44,400 | 32,000 | 7,500 | 0,152 | 0,309 | 0,000 | 0,000 | 0,000 | 0,000 | 0,121 | 0,733 | 7,153 | 0,100 | 3,300 | 18,600 | 72,400 |
| IPC07.inspect.ui sau 1 | 43,600 | 31,800 | 7,200 | 0,103 | 0,310 | 0,000 | 0,000 | 0,000 | 0,000 | 0,119 | 0,584 | 6,662 | 0,100 | 3,000 | 11,000 | 60,600 |
| IPC07.inspect.ui sau 2 | 44,800 | 31,800 | 7,000 | 0,081 | 0,332 | 0,000 | 0,000 | 0,000 | 0,000 | 0,127 | 0,596 | 6,654 | 0,100 | 3,000 | 18,000 | 72,800 |
| IPC06.notes.write gốc | 1,700 | — | 9,800 | 0,190 | 0,205 | 0,126 | 2,032 | 0,384 | 0,031 | 0,004 | 2,855 | 8,065 | 0,100 | 11,000 | 32,000 | 51,200 |
| IPC06.notes.write sau 1 | 2,100 | — | 11,500 | 0,231 | 0,267 | 0,001 | 3,215 | 0,519 | 0,033 | 0,006 | 3,640 | 7,836 | 0,100 | 10,900 | 32,300 | 52,300 |
| IPC06.notes.write sau 2 | 1,800 | — | 13,700 | 0,278 | 0,207 | 0,001 | 2,759 | 0,375 | 0,036 | 0,006 | 4,304 | 9,180 | 0,100 | 11,100 | 32,900 | 52,000 |

## Phân phối trước sửa

Nguồn probe là yêu cầu kiểm soát. ui do giao diện tạo ra. write là thay đổi bền vững. Ghép là số record có thời gian Rust. Trường muộn phản ánh hook nhận biết phản hồi đã không còn hiệu lực. Chỉ inspect và notes có kiểm tra này.

| Nhóm.lệnh.nguồn | n | Mean | P50 | P90 | P95 | P99 | Max | Lỗi | Hủy | Muộn | Long | Ghép | Rust P95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| IPC01.notes.probe | 110 | 4,54 | 4,50 | 5,20 | 5,50 | 6,00 | 6,00 | 0 | 0 | 0 | 0 | 110 | 1,014 |
| IPC01.inspect.probe | 110 | 4,12 | 4,10 | 4,80 | 5,30 | 5,70 | 5,70 | 0 | 0 | 0 | 0 | 110 | 0,963 |
| IPC01.read.probe | 110 | 6,78 | 6,35 | 9,20 | 10,70 | 11,60 | 12,10 | 0 | 0 | 0 | 0 | 110 | 1,127 |
| IPC01.boot.probe | 105 | 6,01 | 5,90 | 6,50 | 7,00 | 8,50 | 10,90 | 0 | 0 | 0 | 0 | 105 | 2,098 |
| IPC01.list_recent_files.probe | 105 | 5,35 | 5,10 | 6,00 | 7,00 | 12,40 | 13,20 | 0 | 0 | 0 | 0 | 105 | 1,390 |
| IPC02.notes.probe | 105 | 6,17 | 5,70 | 7,90 | 8,80 | 11,80 | 12,10 | 0 | 0 | 0 | 0 | 105 | 0,985 |
| IPC02.inspect.probe | 105 | 5,59 | 5,10 | 7,40 | 8,30 | 9,70 | 11,10 | 0 | 0 | 0 | 0 | 105 | 0,782 |
| IPC02.inspect.ui | 1 | 4,90 | 4,90 | — | — | — | 4,90 | 0 | 0 | 0 | 0 | 1 | — |
| IPC03.notes.ui | 105 | 61,85 | 68,70 | 86,10 | 88,40 | 92,50 | 94,60 | 0 | 0 | 0 | 0 | 105 | 1,024 |
| IPC03.boot.ui | 105 | 54,33 | 55,00 | 76,20 | 78,10 | 83,50 | 84,40 | 0 | 0 | 0 | 0 | 105 | 1,848 |
| IPC03.inspect.ui | 106 | 11,90 | 12,05 | 14,80 | 15,70 | 23,00 | 23,30 | 0 | 0 | 0 | 0 | 106 | 0,864 |
| IPC03.notes.probe | 105 | 8,20 | 8,40 | 10,40 | 11,10 | 12,60 | 13,50 | 0 | 0 | 0 | 0 | 105 | 0,948 |
| IPC03.inspect.probe | 105 | 7,73 | 7,80 | 9,30 | 10,00 | 11,70 | 11,90 | 0 | 0 | 0 | 0 | 105 | 0,577 |
| IPC04.notes.probe | 105 | 6,25 | 6,10 | 6,80 | 7,20 | 7,50 | 15,70 | 0 | 0 | 0 | 0 | 105 | 0,636 |
| IPC04.inspect.probe | 105 | 5,56 | 5,40 | 6,00 | 6,50 | 7,30 | 14,80 | 0 | 0 | 0 | 0 | 105 | 0,431 |
| IPC05.inspect.ui | 1 | 23,20 | 23,20 | — | — | — | 23,20 | 0 | 0 | 0 | 0 | 1 | — |
| IPC05.notes.probe | 105 | 4,92 | 4,70 | 5,60 | 6,60 | 12,80 | 14,40 | 0 | 0 | 0 | 0 | 105 | 0,750 |
| IPC05.inspect.probe | 105 | 4,66 | 4,30 | 5,50 | 6,20 | 14,00 | 16,50 | 0 | 0 | 0 | 0 | 105 | 0,771 |
| IPC05.poll.ui | 42 | 4,97 | 4,70 | 6,00 | 6,40 | — | 7,30 | 0 | 0 | 0 | 0 | 42 | 0,203 |
| IPC06.notes.probe | 105 | 7,82 | 7,60 | 9,50 | 10,50 | 15,30 | 21,70 | 0 | 0 | 0 | 0 | 105 | 1,442 |
| IPC06.inspect.probe | 105 | 7,36 | 7,40 | 8,70 | 9,70 | 14,50 | 21,80 | 0 | 0 | 0 | 0 | 105 | 1,005 |
| IPC06.notes.write | 106 | 7,32 | 7,10 | 8,50 | 9,80 | 14,00 | 21,30 | 0 | 0 | 0 | 0 | 106 | 2,855 |
| IPC06.inspect.ui | 1 | 41,20 | 41,20 | — | — | — | 41,20 | 0 | 0 | 0 | 0 | 1 | — |
| IPC07.inspect.ui | 111 | 5,93 | 5,00 | 6,80 | 7,50 | 9,40 | 84,20 | 0 | 0 | 1 | 0 | 111 | 0,733 |
| mixed.notes.ui | 110 | 72,21 | 74,05 | 105,90 | 129,90 | 210,70 | 255,80 | 0 | 0 | 0 | 18 | 110 | 1,160 |
| mixed.boot.ui | 1 | 64,90 | 64,90 | — | — | — | 64,90 | 0 | 0 | 0 | 0 | 1 | — |
| mixed.inspect.ui | 110 | 74,79 | 66,05 | 112,50 | 122,40 | 137,60 | 143,20 | 0 | 0 | 84 | 29 | 110 | 0,588 |
| mixed.read.ui | 217 | 73,61 | 65,70 | 107,10 | 120,00 | 151,70 | 199,70 | 2 | 1 | 0 | 138 | 217 | 0,515 |

## Phân phối sau sửa, lượt 1

| Nhóm.lệnh.nguồn | n | Mean | P50 | P90 | P95 | P99 | Max | Lỗi | Hủy | Muộn | Long | Ghép | Rust P95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| IPC01.notes.probe | 110 | 3,72 | 3,70 | 4,40 | 4,70 | 5,30 | 5,80 | 0 | 0 | 0 | 0 | 110 | 0,871 |
| IPC01.inspect.probe | 110 | 3,35 | 3,30 | 3,90 | 4,30 | 4,60 | 5,40 | 0 | 0 | 0 | 0 | 110 | 0,528 |
| IPC01.read.probe | 110 | 4,06 | 4,00 | 4,50 | 4,70 | 4,70 | 4,90 | 0 | 0 | 0 | 0 | 110 | 0,437 |
| IPC01.boot.probe | 105 | 4,71 | 4,50 | 6,00 | 6,90 | 7,90 | 9,60 | 0 | 0 | 0 | 0 | 105 | 1,928 |
| IPC01.list_recent_files.probe | 105 | 4,34 | 4,20 | 5,30 | 5,90 | 6,40 | 7,30 | 0 | 0 | 0 | 0 | 105 | 1,096 |
| IPC02.notes.probe | 105 | 5,78 | 5,60 | 7,00 | 8,50 | 10,60 | 11,70 | 0 | 0 | 0 | 0 | 105 | 1,296 |
| IPC02.inspect.probe | 105 | 5,12 | 5,00 | 6,50 | 7,90 | 9,80 | 10,70 | 0 | 0 | 0 | 0 | 105 | 0,912 |
| IPC02.inspect.ui | 1 | 4,60 | 4,60 | — | — | — | 4,60 | 0 | 0 | 0 | 0 | 1 | — |
| IPC03.notes.ui | 105 | 44,42 | 47,20 | 58,30 | 59,50 | 62,90 | 65,60 | 0 | 0 | 0 | 2 | 105 | 0,963 |
| IPC03.inspect.ui | 107 | 53,25 | 57,40 | 72,40 | 74,70 | 87,20 | 87,70 | 0 | 0 | 1 | 2 | 107 | 1,391 |
| IPC03.list_recent_files.ui | 105 | 51,94 | 55,60 | 70,40 | 72,90 | 85,30 | 85,90 | 0 | 0 | 0 | 2 | 105 | 1,003 |
| IPC03.notes.probe | 105 | 9,08 | 8,80 | 11,60 | 12,30 | 19,50 | 20,50 | 0 | 0 | 0 | 0 | 105 | 1,139 |
| IPC03.inspect.probe | 105 | 8,34 | 8,10 | 10,80 | 11,70 | 18,90 | 23,50 | 0 | 0 | 0 | 0 | 105 | 1,112 |
| IPC04.notes.probe | 105 | 7,09 | 6,90 | 8,20 | 9,00 | 11,20 | 11,70 | 0 | 0 | 0 | 0 | 105 | 1,034 |
| IPC04.inspect.probe | 105 | 6,33 | 6,10 | 7,40 | 8,10 | 10,50 | 11,10 | 0 | 0 | 0 | 0 | 105 | 0,599 |
| IPC05.notes.probe | 105 | 6,32 | 5,60 | 7,60 | 9,00 | 17,10 | 20,40 | 0 | 0 | 0 | 0 | 105 | 1,543 |
| IPC05.inspect.probe | 105 | 5,76 | 5,00 | 7,80 | 8,30 | 16,40 | 19,70 | 0 | 0 | 0 | 0 | 105 | 1,177 |
| IPC05.poll.ui | 45 | 5,36 | 5,10 | 6,30 | 6,50 | — | 13,80 | 0 | 0 | 0 | 0 | 45 | 0,232 |
| IPC06.notes.probe | 105 | 8,29 | 8,00 | 10,10 | 11,00 | 20,30 | 23,10 | 0 | 0 | 0 | 0 | 105 | 1,754 |
| IPC06.inspect.probe | 105 | 7,85 | 7,40 | 9,60 | 10,50 | 22,20 | 27,70 | 0 | 0 | 0 | 0 | 105 | 1,131 |
| IPC06.notes.write | 106 | 7,79 | 7,25 | 9,40 | 11,50 | 19,00 | 23,80 | 0 | 0 | 0 | 0 | 106 | 3,640 |
| IPC06.inspect.ui | 1 | 41,50 | 41,50 | — | — | — | 41,50 | 0 | 0 | 0 | 0 | 1 | — |
| IPC07.inspect.ui | 111 | 5,97 | 5,30 | 6,30 | 7,20 | 8,20 | 65,70 | 0 | 0 | 1 | 0 | 111 | 0,584 |
| mixed.notes.ui | 110 | 58,19 | 54,25 | 84,60 | 123,40 | 144,30 | 153,60 | 0 | 0 | 0 | 13 | 110 | 1,426 |
| mixed.inspect.ui | 110 | 60,59 | 55,75 | 106,00 | 117,80 | 140,90 | 141,50 | 0 | 0 | 0 | 17 | 110 | 1,276 |
| mixed.list_recent_files.ui | 1 | 50,70 | 50,70 | — | — | — | 50,70 | 0 | 0 | 0 | 0 | 1 | — |
| mixed.read.ui | 208 | 63,25 | 52,55 | 114,10 | 127,00 | 139,50 | 163,30 | 0 | 0 | 0 | 104 | 208 | 0,891 |

## Phân phối sau sửa, lượt 2

| Nhóm.lệnh.nguồn | n | Mean | P50 | P90 | P95 | P99 | Max | Lỗi | Hủy | Muộn | Long | Ghép | Rust P95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| IPC01.notes.probe | 110 | 3,56 | 3,40 | 4,70 | 5,10 | 5,40 | 6,30 | 0 | 0 | 0 | 0 | 110 | 0,788 |
| IPC01.inspect.probe | 110 | 3,22 | 3,10 | 4,30 | 4,60 | 4,80 | 6,10 | 0 | 0 | 0 | 0 | 110 | 0,477 |
| IPC01.read.probe | 110 | 4,56 | 4,20 | 5,90 | 6,90 | 8,10 | 15,90 | 0 | 0 | 0 | 0 | 110 | 0,442 |
| IPC01.boot.probe | 105 | 3,81 | 3,70 | 4,30 | 4,60 | 5,50 | 6,10 | 0 | 0 | 0 | 0 | 105 | 0,982 |
| IPC01.list_recent_files.probe | 105 | 3,48 | 3,40 | 3,90 | 4,00 | 4,20 | 7,60 | 0 | 0 | 0 | 0 | 105 | 0,598 |
| IPC02.notes.probe | 105 | 5,28 | 5,10 | 6,90 | 8,40 | 9,80 | 11,60 | 0 | 0 | 0 | 0 | 105 | 0,789 |
| IPC02.inspect.probe | 105 | 4,74 | 4,60 | 6,50 | 7,80 | 8,50 | 10,70 | 0 | 0 | 0 | 0 | 105 | 0,566 |
| IPC02.inspect.ui | 1 | 4,50 | 4,50 | — | — | — | 4,50 | 0 | 0 | 0 | 0 | 1 | — |
| IPC03.notes.ui | 105 | 40,88 | 45,20 | 52,00 | 54,50 | 64,70 | 64,80 | 0 | 0 | 0 | 1 | 105 | 0,673 |
| IPC03.inspect.ui | 107 | 49,31 | 54,30 | 66,20 | 68,40 | 78,60 | 87,20 | 0 | 0 | 1 | 1 | 107 | 0,703 |
| IPC03.list_recent_files.ui | 105 | 48,20 | 53,00 | 64,10 | 66,70 | 76,90 | 85,70 | 0 | 0 | 0 | 1 | 105 | 0,885 |
| IPC03.notes.probe | 105 | 8,25 | 7,90 | 10,40 | 11,70 | 12,50 | 16,30 | 0 | 0 | 0 | 0 | 105 | 0,788 |
| IPC03.inspect.probe | 105 | 7,42 | 7,10 | 9,40 | 10,30 | 11,60 | 15,70 | 0 | 0 | 0 | 0 | 105 | 0,522 |
| IPC04.notes.probe | 105 | 7,18 | 6,50 | 8,10 | 9,90 | 14,50 | 44,10 | 0 | 0 | 0 | 0 | 105 | 1,168 |
| IPC04.inspect.probe | 105 | 6,62 | 5,80 | 7,50 | 9,50 | 15,30 | 43,60 | 0 | 0 | 0 | 0 | 105 | 0,679 |
| IPC05.notes.probe | 105 | 5,72 | 5,10 | 7,20 | 8,40 | 16,20 | 16,30 | 0 | 0 | 0 | 0 | 105 | 0,903 |
| IPC05.inspect.probe | 105 | 5,21 | 4,60 | 6,80 | 7,50 | 15,60 | 15,60 | 0 | 0 | 0 | 0 | 105 | 0,494 |
| IPC05.poll.ui | 43 | 5,08 | 4,80 | 6,00 | 6,40 | — | 7,60 | 0 | 0 | 0 | 0 | 43 | 0,158 |
| IPC06.notes.probe | 105 | 8,34 | 7,90 | 10,10 | 12,60 | 16,70 | 19,00 | 0 | 0 | 0 | 0 | 105 | 1,914 |
| IPC06.inspect.probe | 105 | 7,82 | 7,40 | 10,60 | 11,80 | 15,80 | 18,20 | 0 | 0 | 0 | 0 | 105 | 1,407 |
| IPC06.notes.write | 106 | 8,12 | 7,30 | 11,10 | 13,70 | 17,80 | 21,10 | 0 | 0 | 0 | 0 | 106 | 4,304 |
| IPC06.inspect.ui | 1 | 28,00 | 28,00 | — | — | — | 28,00 | 0 | 0 | 0 | 0 | 1 | — |
| IPC07.inspect.ui | 111 | 6,27 | 5,40 | 6,60 | 7,00 | 9,00 | 81,50 | 0 | 0 | 1 | 0 | 111 | 0,596 |
| mixed.notes.ui | 110 | 48,95 | 49,35 | 65,80 | 78,60 | 116,30 | 116,60 | 0 | 0 | 0 | 4 | 110 | 1,101 |
| mixed.inspect.ui | 110 | 49,46 | 50,80 | 64,40 | 85,00 | 105,40 | 106,10 | 0 | 0 | 0 | 6 | 110 | 0,647 |
| mixed.list_recent_files.ui | 1 | 49,00 | 49,00 | — | — | — | 49,00 | 0 | 0 | 0 | 0 | 1 | — |
| mixed.read.ui | 216 | 59,68 | 50,60 | 111,10 | 125,90 | 138,80 | 151,20 | 0 | 0 | 0 | 91 | 216 | 0,688 |

## Chạy lại

Từ thư mục gốc, dùng hồ sơ debug thử, đóng dev server đang dùng 1420. Driver chỉ chấp nhận binary có marker debug và devUrl đúng cổng. Mỗi lần dùng nhãn mới. Thư mục gốc đối chứng phải chứa frontend đã được cố định, có thể đặt bằng `HEXSCOPE_AUDIT_ROOT`. Dùng cùng binary debug đã có profile hooks cho cả hai phía, chọn qua `HEXSCOPE_PROFILE_EXE`. Driver tạo source test bằng quyền native, giữ SQLite test tách khỏi bản sản phẩm. Bản gốc có caller boot cũ. Driver chủ động gọi list trong IPC01 nên phải dùng backend đã thêm command.

```powershell
cargo build --locked -p hexscope
node scripts/profile-ipc.mjs dev-repeat
node scripts/profile-ipc.mjs ui-repeat --bundled
node scripts/profile-ipc.mjs jobs-repeat --jobs
node scripts/summarize-ipc.mjs dev-repeat ui-repeat
```

File `traces.json` chứa duration và mã correlation. `summary.json` còn có max, P99, worker, resume, transaction và các nhóm nhỏ. Trong nhóm bundled frontend được build thật với React production và hook điều khiển riêng của phép thử. Rust vẫn debug, WebView2 dùng loopback. Production React không gọi onRender của Profiler, do đó số lần commit bằng 0 ở trace này mang nghĩa không đo được.

## Đối chứng UI đã build

Dữ liệu `ipc-built-before` và `ipc-production-ui` đều có thư mục output `web/`. Lượt sau còn lưu `frontend=bundled`. Dùng cùng debug host dành cho phép đo, tách hẳn khỏi dev server và bản release cài từ NSIS. Trong 110 lượt mixed, notes P95 71,3 → 46,5 ms, phản hồi muộn 6 → 0. Inspector P95 **tăng** 33,9 → 45,9 ms trong khi số phản hồi muộn giảm 106 → 3. Ở bản cũ, 106/110 phản hồi đến sau khi giao diện đã hủy đăng ký. Hai thời lượng invoke có cùng cách đo nhưng ứng dụng nhận được số kết quả dùng được rất khác nhau. Gọi sớm làm thay đổi đoạn công việc đồng thời. Ở lần chọn offset định kỳ IPC07, P95 11,3 → 6,4 ms. Không thể suy ra độ trễ EXE production từ các con số này.

### Gốc

| Nhóm.lệnh.nguồn | n | Mean | P50 | P90 | P95 | P99 | Max | Lỗi | Hủy | Muộn | Long | Ghép | Rust P95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| IPC01.notes.probe | 110 | 3,54 | 3,30 | 4,40 | 5,10 | 6,80 | 7,90 | 0 | 0 | 0 | 0 | 110 | 0,684 |
| IPC01.inspect.probe | 110 | 3,20 | 3,00 | 4,00 | 4,50 | 6,30 | 6,50 | 0 | 0 | 0 | 0 | 110 | 0,384 |
| IPC01.read.probe | 110 | 4,82 | 4,80 | 5,60 | 5,80 | 6,30 | 6,50 | 0 | 0 | 0 | 0 | 110 | 0,481 |
| IPC01.boot.probe | 105 | 4,76 | 4,70 | 5,50 | 5,60 | 6,00 | 6,50 | 0 | 0 | 0 | 0 | 105 | 1,542 |
| IPC01.list_recent_files.probe | 105 | 4,03 | 4,00 | 4,70 | 4,80 | 5,20 | 5,20 | 0 | 0 | 0 | 0 | 105 | 0,908 |
| IPC02.notes.probe | 105 | 4,43 | 4,30 | 5,20 | 5,50 | 6,20 | 9,00 | 0 | 0 | 0 | 0 | 105 | 0,803 |
| IPC02.inspect.probe | 105 | 3,90 | 3,80 | 4,50 | 4,70 | 5,70 | 8,50 | 0 | 0 | 0 | 0 | 105 | 0,511 |
| IPC02.inspect.ui | 1 | 3,90 | 3,90 | — | — | — | 3,90 | 0 | 0 | 0 | 0 | 1 | — |
| IPC03.notes.ui | 105 | 18,47 | 18,40 | 21,70 | 23,00 | 28,60 | 29,90 | 0 | 0 | 0 | 0 | 105 | 0,979 |
| IPC03.boot.ui | 105 | 15,90 | 15,90 | 19,60 | 21,00 | 23,90 | 25,40 | 0 | 0 | 0 | 0 | 105 | 1,951 |
| IPC03.notes.probe | 105 | 7,07 | 6,80 | 8,20 | 9,80 | 15,10 | 17,80 | 0 | 0 | 0 | 0 | 105 | 0,964 |
| IPC03.inspect.probe | 105 | 6,41 | 6,10 | 7,70 | 9,70 | 14,20 | 17,00 | 0 | 0 | 0 | 0 | 105 | 1,056 |
| IPC03.inspect.ui | 66 | 15,24 | 17,55 | 21,60 | 22,80 | — | 25,30 | 0 | 0 | 45 | 0 | 66 | 0,919 |
| IPC04.notes.probe | 105 | 7,08 | 6,60 | 9,00 | 9,90 | 17,50 | 18,50 | 0 | 0 | 0 | 0 | 105 | 1,512 |
| IPC04.inspect.probe | 105 | 6,30 | 5,70 | 8,20 | 9,10 | 16,60 | 17,40 | 0 | 0 | 0 | 0 | 105 | 0,813 |
| IPC05.notes.probe | 105 | 5,10 | 4,90 | 6,60 | 7,50 | 9,00 | 9,90 | 0 | 0 | 0 | 0 | 105 | 0,895 |
| IPC05.inspect.probe | 105 | 4,51 | 4,40 | 6,00 | 6,30 | 6,70 | 6,70 | 0 | 0 | 0 | 0 | 105 | 0,455 |
| IPC05.inspect.ui | 1 | 8,60 | 8,60 | — | — | — | 8,60 | 0 | 0 | 0 | 0 | 1 | — |
| IPC05.poll.ui | 42 | 5,12 | 5,05 | 6,10 | 6,50 | — | 7,40 | 0 | 0 | 0 | 0 | 42 | 0,213 |
| IPC06.notes.probe | 105 | 7,38 | 6,90 | 9,70 | 12,60 | 14,00 | 16,00 | 0 | 0 | 0 | 0 | 105 | 2,831 |
| IPC06.inspect.probe | 105 | 6,58 | 6,20 | 9,00 | 10,40 | 12,60 | 15,70 | 0 | 0 | 0 | 0 | 105 | 1,477 |
| IPC06.notes.write | 106 | 7,80 | 7,10 | 10,70 | 12,00 | 15,20 | 15,30 | 0 | 0 | 0 | 0 | 106 | 5,505 |
| IPC06.inspect.ui | 1 | 15,00 | 15,00 | — | — | — | 15,00 | 0 | 0 | 0 | 0 | 1 | — |
| IPC07.inspect.ui | 111 | 6,33 | 5,60 | 8,30 | 11,30 | 15,40 | 20,70 | 0 | 0 | 1 | 0 | 111 | 0,998 |
| mixed.notes.ui | 110 | 56,87 | 55,75 | 67,50 | 71,30 | 85,30 | 90,40 | 0 | 0 | 6 | 1 | 110 | 1,028 |
| mixed.boot.ui | 1 | 22,20 | 22,20 | — | — | — | 22,20 | 0 | 0 | 0 | 0 | 1 | — |
| mixed.read.ui | 150 | 42,95 | 39,90 | 61,50 | 63,30 | 65,60 | 80,70 | 0 | 0 | 0 | 1 | 150 | 0,559 |
| mixed.inspect.ui | 110 | 28,32 | 28,50 | 32,90 | 33,90 | 39,40 | 50,50 | 0 | 0 | 106 | 0 | 110 | 0,837 |

### Sau

| Nhóm.lệnh.nguồn | n | Mean | P50 | P90 | P95 | P99 | Max | Lỗi | Hủy | Muộn | Long | Ghép | Rust P95 |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| IPC01.notes.probe | 110 | 3,92 | 3,70 | 4,60 | 5,60 | 7,30 | 8,20 | 0 | 0 | 0 | 0 | 110 | 0,969 |
| IPC01.inspect.probe | 110 | 3,55 | 3,35 | 4,30 | 5,00 | 6,80 | 7,60 | 0 | 0 | 0 | 0 | 110 | 0,796 |
| IPC01.read.probe | 110 | 3,74 | 3,70 | 4,10 | 4,30 | 4,30 | 5,00 | 0 | 0 | 0 | 0 | 110 | 0,351 |
| IPC01.boot.probe | 105 | 4,41 | 4,10 | 5,70 | 5,90 | 6,30 | 6,80 | 0 | 0 | 0 | 0 | 105 | 1,672 |
| IPC01.list_recent_files.probe | 105 | 3,75 | 3,40 | 4,90 | 5,10 | 5,50 | 5,70 | 0 | 0 | 0 | 0 | 105 | 0,977 |
| IPC02.notes.probe | 105 | 4,62 | 4,30 | 5,40 | 6,00 | 9,20 | 11,10 | 0 | 0 | 0 | 0 | 105 | 0,816 |
| IPC02.inspect.probe | 105 | 4,06 | 3,90 | 4,80 | 5,10 | 6,90 | 9,90 | 0 | 0 | 0 | 0 | 105 | 0,441 |
| IPC02.inspect.ui | 1 | 4,50 | 4,50 | — | — | — | 4,50 | 0 | 0 | 0 | 0 | 1 | — |
| IPC03.notes.ui | 105 | 17,04 | 16,60 | 19,40 | 21,30 | 24,30 | 29,70 | 0 | 0 | 0 | 0 | 105 | 0,831 |
| IPC03.inspect.ui | 106 | 14,85 | 14,70 | 16,70 | 18,00 | 21,30 | 26,90 | 0 | 0 | 0 | 0 | 106 | 0,647 |
| IPC03.list_recent_files.ui | 105 | 13,95 | 13,80 | 15,50 | 16,80 | 19,60 | 25,40 | 0 | 0 | 0 | 0 | 105 | 1,370 |
| IPC03.notes.probe | 105 | 8,06 | 7,80 | 9,70 | 11,10 | 13,80 | 14,50 | 0 | 0 | 0 | 0 | 105 | 0,777 |
| IPC03.inspect.probe | 105 | 7,40 | 7,10 | 8,90 | 10,60 | 13,00 | 13,70 | 0 | 0 | 0 | 0 | 105 | 0,552 |
| IPC04.notes.probe | 105 | 6,06 | 5,90 | 6,80 | 7,60 | 9,80 | 12,70 | 0 | 0 | 0 | 0 | 105 | 0,778 |
| IPC04.inspect.probe | 105 | 5,26 | 5,10 | 6,00 | 6,40 | 7,30 | 9,20 | 0 | 0 | 0 | 0 | 105 | 0,508 |
| IPC05.notes.probe | 105 | 5,28 | 5,10 | 6,30 | 7,20 | 8,10 | 8,30 | 0 | 0 | 0 | 0 | 105 | 0,970 |
| IPC05.inspect.probe | 105 | 4,84 | 4,60 | 6,20 | 6,80 | 7,20 | 7,60 | 0 | 0 | 0 | 0 | 105 | 0,453 |
| IPC05.poll.ui | 41 | 4,87 | 4,70 | 6,00 | 6,40 | — | 8,40 | 0 | 0 | 0 | 0 | 41 | 0,199 |
| IPC06.notes.probe | 105 | 6,07 | 5,80 | 8,50 | 10,10 | 11,50 | 12,50 | 0 | 0 | 0 | 0 | 105 | 1,207 |
| IPC06.inspect.probe | 105 | 5,57 | 5,20 | 8,00 | 9,50 | 11,30 | 11,80 | 0 | 0 | 0 | 0 | 105 | 0,699 |
| IPC06.notes.write | 106 | 6,15 | 5,70 | 8,30 | 8,90 | 11,10 | 14,80 | 0 | 0 | 0 | 0 | 106 | 3,099 |
| IPC06.inspect.ui | 1 | 12,30 | 12,30 | — | — | — | 12,30 | 0 | 0 | 0 | 0 | 1 | — |
| IPC07.inspect.ui | 111 | 5,32 | 5,20 | 6,20 | 6,40 | 7,40 | 19,70 | 0 | 0 | 1 | 0 | 111 | 0,607 |
| mixed.notes.ui | 110 | 35,80 | 36,10 | 42,20 | 46,50 | 62,90 | 68,20 | 0 | 0 | 0 | 0 | 110 | 0,926 |
| mixed.inspect.ui | 110 | 35,23 | 34,10 | 41,70 | 45,90 | 57,10 | 60,40 | 0 | 0 | 3 | 0 | 110 | 0,673 |
| mixed.list_recent_files.ui | 1 | 18,10 | 18,10 | — | — | — | 18,10 | 0 | 0 | 0 | 0 | 1 | — |
| mixed.read.ui | 196 | 24,27 | 25,35 | 34,60 | 37,60 | 48,60 | 48,70 | 1 | 1 | 0 | 0 | 196 | 0,541 |

## Chạy lại đường đo cũ A–E

Mỗi hàng là một tiến trình riêng. Đơn vị ms. Hai cột đầu là median và P95 của 90 lần đọc trực tiếp sau 5 warm-up. Cột mở đo 100 lần Overview. Những cột cuối là P95 của 270 khoảng frame cho mỗi chế độ. Hai cột inspect và notes dùng tất cả invoke trong phiên A–E. Không lọc outlier. Phiên quick không có đầy đủ A–E.

| Phiên | 64 KiB P50 | P95 | Mở P95 | inspect P50 | P95 | notes P50 | P95 | Hex16 | Hex8 | Hex32 | Assembly | Split |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| Gốc | 4,20 | 4,70 | 124,10 | 75,60 | 143,20 | 78,20 | 200,70 | 15,50 | 14,90 | 17,70 | 12,30 | 16,20 |
| Gốc quick | 4,45 | 6,10 | — | — | — | — | — | 16,10 | 13,90 | 19,40 | 14,00 | 17,60 |
| Gốc đối chứng | 3,70 | 4,10 | 124,20 | 73,15 | 146,00 | 79,00 | 188,20 | 16,90 | 14,90 | 18,30 | 13,60 | 16,90 |
| Sau 1 | 4,90 | 6,20 | 116,70 | 76,90 | 135,50 | 75,20 | 138,10 | 20,40 | 18,30 | 21,70 | 18,00 | 17,80 |
| Sau 2 | 4,60 | 7,20 | 129,00 | 60,20 | 127,60 | 58,20 | 143,30 | 22,90 | 15,50 | 23,70 | 25,10 | 41,70 |
| Sau đối chứng | 5,10 | 7,50 | 118,30 | 64,70 | 161,60 | 53,40 | 182,20 | 18,50 | 14,40 | 18,90 | 14,30 | 16,50 |
| Gốc đảo thứ tự | 3,50 | 4,60 | 115,40 | 65,90 | 136,40 | 74,50 | 173,70 | 11,40 | 13,10 | 19,60 | 13,00 | 14,50 |
| Sau đảo thứ tự | 3,80 | 4,30 | 105,60 | 51,10 | 99,60 | 49,90 | 104,20 | 12,60 | 12,30 | 16,50 | 12,00 | 12,80 |

- Sáu nhãn đầu lần lượt là `phase2-baseline`, `phase2-baseline-rep`, `phase2-quiet-A`, `phase2-verified`, `phase2-verified-rep`, `phase2-quiet-B`. `verified-rep` thực tế chạy đủ 100 lần do cách PowerShell chuyển cờ. Đã kiểm chứng qua `open.length` và mốc Esettled. Lượt trung gian `phase2-after` trước điều chỉnh đổi tab có inspect / notes P95 113,6 / 123,6 ms.
- Lượt `verified` trùng thời gian link, nén NSIS và các host đo khác. Hai lượt đối chứng sau đó không chạy build hay phiên dài đồng thời, nhưng đã khởi tạo Sandbox khi đo B. Không xem đây là so sánh kiểm soát toàn bộ tải máy. P95 của read, Hex 32, split và Assembly biến động mạnh, không đạt ngưỡng đều đặn. Không đổi kích thước trang, overscan hoặc chuyển sang Canvas theo những chênh lệch này.
- Ở cặp đối chứng, số render đếm bằng instrumentation của App 693 → 551, Shell 944 → 800, Inspector 703 → 611. Số lần inspect 246 → 231. Không suy ra thời gian commit từ số lần render.
- Đo bổ sung khi build, Sandbox và các host khác của bài thử đã đóng. Chạy `phase2-reverse-B` lúc 22:58:02 rồi `phase2-reverse-A` lúc 22:59:32 với cùng fixture PE của A, cùng cỡ 1360×850, scale 1. Dùng `node scripts/audit-summary.mjs phase2-reverse-A phase2-reverse-B` để kiểm tra hai phiên. Cả hai đều có 100 lần mở, 10/10 hủy, không báo page error, 0 tab, job, trang và vị trí tại Esettled. B giảm số render App 693 → 539, Shell 944 → 788, Inspector 700 → 616 và Long Task tích lũy 204 → 83. Inspect có 237 → 135 invoke, notes giữ 133 lượt mỗi bên. Thành phần yêu cầu thay đổi khi gộp thao tác nên không quy toàn bộ biến động P95 cho transport.
- Ở cặp đảo thứ tự, P95 inspect 136,4 → 99,6 ms và notes 173,7 → 104,2 ms. Mean frame Hex16 8,51 → 8,68 ms, Hex8 10,83 → 10,61, Hex32 12,36 → 11,40, Assembly 10,34 → 10,01, split 11,60 → 10,76. Độ trễ đọc trực tiếp P50 tăng 0,3 ms dù P95 giảm 0,3 ms. CDP báo 1.340 → 46.188 node tại Esettled dù số node đang gắn đều 688. Kết quả không xác nhận mọi tài nguyên renderer đã thu hồi.
- A10 vẫn mở. SQLite không giải thích độ trễ đuôi trong phần lớn thao tác đọc. Phần handler Rust ngắn so với invoke. UI dựng nhiều ô và thời điểm gửi trước/sau hydrate có đóng góp đo được. Chưa có đồng hồ trong transport Tauri để chia hết thời gian còn lại giữa serialization, scheduling WebView2 và JS. Cần đo trên build release có đo giới hạn, dùng UI đã đóng gói và môi trường kiểm soát tải trước khi đổi hợp đồng IPC hoặc quy kết nguyên nhân cho OS.
