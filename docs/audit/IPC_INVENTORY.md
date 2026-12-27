# Kiểm kê IPC và vòng đời listener

24 command đăng ký tại `src-tauri/src/main.rs`. Hợp đồng trong `src/lib/ipc.ts`, kiểu dữ liệu trong `src/lib/types.ts`. Các trường số lớn như offset và file size đi qua chuỗi thập phân. Rust chịu trách nhiệm kiểm tra quyền truy cập, xác thực range và kiểm tra lại nguồn. Thời gian dưới đây do Vite test đo quanh invoke, chỉ lấy tên hàm và thời lượng. Không ghi payload hoặc đường dẫn cá nhân.

Hai cột cuối biểu diễn **số lần gọi · trung bình ms · P95 ms** trong một lượt WebView2 A–E mỗi bản. N/A khi chưa có mẫu hoặc dưới 20 mẫu cho P95. Tần suất phụ thuộc hành vi và thời gian chạy. Một số lệnh có kiểm thử riêng ngoài harness, cột 0 nghĩa là harness này không gọi. Chi phí serialize riêng N/A cho mọi lệnh vì đồng hồ bao gồm IPC hai chiều, I/O và lập lịch cả hai đầu.

| Command | Caller | Payload → response | Tần suất, cache và vòng đời | Trước | Sau |
| --- | --- | --- | --- | ---: | ---: |
| `boot` | state.initialize, attachFiles, space | — → Boot | Dùng lúc khởi động hoặc tải lại recent và workspace, restore theo lô | 123 · 84.34 · 116.50 | 14 · 55.91 · N/A |
| `initial` | state.initialize | — → Doc[] | Một lượt khi khởi động, tối đa 32 đầu vào CLI | 1 · 81.60 · N/A | 1 · 46.90 · N/A |
| `pick` | state.open | multiple → Doc[] | Chỉ sau thao tác chọn file, có thời gian người dùng | 0 · N/A · N/A | 0 · N/A · N/A |
| `recent` | state.open, restoreSession | key → Doc | Mỗi lần mở lại hoặc mỗi tab khôi phục | 121 · 21.71 · 30.90 | 121 · 11.16 · 15.10 |
| `release` | state.close, attachFiles, initialize | id → void | Đóng, bỏ lượt mở trùng hoặc yêu cầu hết hạn, xóa LRU và hủy job | 133 · 46.78 · 70.60 | 133 · 42.72 · 64.60 |
| `validate` | main.App | id → void | Khi active, focus, hiện trang và 3 s một lần khi có tài liệu, không chồng lần kiểm tra | 11 · 58.28 · N/A | 61 · 22.64 · 49.20 |
| `refresh` | state.refreshTab | id → Doc | Lệnh người dùng, đổi UUID, bỏ cache cũ | 0 · N/A · N/A | 0 · N/A · N/A |
| `read` | hex/cache, Diff, probe | id, offset, length → ArrayBuffer | Mất cache, đọc trước lân cận, tối đa 1 MiB, LRU và gộp request trùng. Harness còn có 95 lần đo trực tiếp | 423 · 51.38 · 132.50 | 425 · 51.78 · 139.30 |
| `inspect` | hex/Hex.Inspector | id, offset, little → Row | Đổi con trỏ hoặc endian sau debounce | 263 · 70.77 · 144.00 | 244 · 79.45 · 161.50 |
| `structure` | state khi gắn tab | id → Structure | Một lần mỗi lần mở, lưu trên tab đến refresh hoặc close | 133 · 51.74 · 145.10 | 133 · 59.37 · 162.50 |
| `verify` | Overview.Signature | id → Row | Người dùng mở kiểm tra chữ ký, API hệ điều hành | 0 · N/A · N/A | 0 · N/A · N/A |
| `start` | state.run | id, kind, options → Job | Theo phân tích được yêu cầu, lệnh start cùng cặp được tuần tự hóa | 11 · 10.35 · N/A | 11 · 51.35 · N/A |
| `poll` | state.run | job → Job | Cách ít nhất 160 ms khi Running/Queued, dừng khi bị thay thế | 11 · 4.89 · N/A | 11 · 4.66 · N/A |
| `cancel` | Data.Progress, Shell.Jobs, state.run, probe | job → void | Theo yêu cầu hoặc job bắt đầu muộn, engine kiểm tra ở điểm hủy | 10 · 6.01 · N/A | 10 · 6.34 · N/A |
| `page` | Data.useJob, viewer | job, skip, take → Page | Sau Completed hoặc thay trang, tối đa 512 dòng, kiểm tra độ mới hai nguồn Diff | 3 · 61.43 · N/A | 3 · 82.07 · N/A |
| `adjacent_change` | Diff.seek | job, offset, forward → [index, offset] hoặc null | Theo nút chuyển vùng, không gửi toàn bảng | 0 · N/A · N/A | 0 · N/A · N/A |
| `settings` | state.flushSettings | value → void | Gom ghi liên tiếp 160 ms, flush trước lưu phiên | 24 · 31.81 · 50.60 | 1 · 9.70 · N/A |
| `save_session` | state.snapshot | workspace, value → void | Khi lưu phiên và trước chuyển workspace hoặc đóng cửa sổ | 0 · N/A · N/A | 0 · N/A · N/A |
| `workspace` | state.space | action, value → Boot | Theo thao tác workspace, giao dịch có rollback | 0 · N/A · N/A | 0 · N/A · N/A |
| `notes` | state.changeNotes, khi gắn tab | id, change?, remove? → Note[] | Khi mở hoặc cập nhật, đối chiếu revision và khóa file | 133 · 70.85 · 146.80 | 133 · 80.68 · 186.10 |
| `rules` | Manage.Rules | action, id?, rule? → Rule[] hoặc null | Theo thao tác và mount, compiled cache tách khỏi kết quả quét, null khi hủy picker | 0 · N/A · N/A | 0 · N/A · N/A |
| `report` | Data.saveReport | id, format, fields, jobs, table → boolean | Một export đồng thời, kiểm tra lại trước publish, có thời gian hộp thoại | 0 · N/A · N/A | 0 · N/A · N/A |
| `modules` | Manage.Other | — → Row[] | Khi mở danh mục module | 0 · N/A · N/A | 0 · N/A · N/A |
| `clear_cache` | Manage.Settings | — → void | Người dùng xóa kết quả đã kết thúc, LRU được dọn tại UI | 0 · N/A · N/A | 0 · N/A · N/A |

Tổng 1.400 → 1.301, gồm 95 lần read trực tiếp mỗi bên. Lượt trung gian sau khi thêm kiểm tra stale nhưng trước khi bỏ gọi thừa có 1.537 request (194 validate, 123 boot). Bản cuối giữ 61 validate để kiểm tra ngay lúc trở lại tab đã nạp. Có 14 boot, gồm các lần thay đổi thứ tự recent. Số lần read 423 → 425, không có bằng chứng giảm tổng read trong kịch bản này. Test PageCache thực hiện các yêu cầu trùng đồng thời và xác nhận một lần gọi cho cùng trang. Giới hạn 6 lượt đọc đang chạy và 48 chờ, từ chối rõ khi quá tải.

## Lifetime

- Tauri phát `opened` và `open-error` qua cửa sổ khi thả file. Shell đăng ký các listener đó, onDragDropEvent để phản hồi drag, onCloseRequested để chờ lưu phiên. Hàm cleanup nhận cả unlisten trả về sau unmount. Khi không emit được metadata, Rust thu hồi các handle của lô.
- Shell đăng ký keydown một lần. Kéo panel có pointermove/up/cancel và blur, hủy frame còn chờ và tháo listener khi kết thúc. Toast hủy animation và tuân thủ prefers-reduced-motion. Phím tắt không chạy xuyên modal. F3 dùng sự kiện findNext ở Hex, gỡ khi unmount.
- App xác minh file đang xem qua focus, visibilitychange và interval 3 s. Bỏ qua khi hidden, không có handle hoặc đang xác minh. Hex dọn pointerup/cancel/blur, Inspector hủy timer. ResizeObserver và callback tương tác biểu đồ, bảng có cleanup tại component. Các timer ghi cấu hình được gom 160 ms, chờ flush khi lưu phiên. Không có timer poll job khi không có tác vụ.
- Rust không gửi progress từng byte. Client yêu cầu poll sau 160 ms khi job đang chờ hoặc chạy. Runner kiểm tra request hiện hành trước và sau await. Chỉ page của job hoàn tất được truy vấn. Khi đóng, dọn selection, kết quả liên quan cả file phụ, cache và công việc đang chờ.
- Mở lại modal quản lý rule khi picker còn tồn tại sẽ chờ giao dịch đang thực hiện. Không có quét YARA hay giải mã Assembly tự động chỉ vì mở file. Tên command không cho phép WebView truyền đường dẫn file tùy ý.
