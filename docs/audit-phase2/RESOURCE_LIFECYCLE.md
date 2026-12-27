# Vòng đời tài nguyên và kiểm tra dài hạn

**Kết luận hiện tại — Suspected retention ở renderer.** Có xu hướng tăng private commit khi mở và đóng lặp lại. Các chỉ báo đã đo của ứng dụng trở về trạng thái đóng. Chưa có bằng chứng đủ mạnh để quy phần còn lại cho một đối tượng bị rò rỉ. Hai lượt dài chạy với host debug, WebView2 và công cụ CDP. Không so mức tuyệt đối của các lượt này với release đang ở Home.

## Đường thu hồi

| Tài nguyên | Chủ sở hữu và điểm thu hồi | Kiểm chứng |
|---|---|---|
| Tài liệu và file | `src-tauri/src/state.rs` giữ handle theo ID. Khi release/refresh, tài liệu cũ mất hiệu lực, job của cả nguồn chính lẫn file phụ của Diff bị đóng. Worker chờ dùng tham chiếu yếu | Test đóng khi đang chạy, thay thế, file phụ, thay đổi nguồn và đường dẫn Unicode. Kiểm thử native ở cuối file 5 GiB |
| Byte, con trỏ và mảng hiển thị | Cache trang của Hex có giới hạn, tách khỏi Zustand. Khi đóng file, loại trang và vị trí. Chỉ ghép request Inspector đang chạy có cùng ID, offset và endian, không giữ kết quả qua lượt đọc sau | A–E có 0 trang, 0 vị trí, 0 tab và 0 job mỗi lần ổn định. M03 kiểm tra mount và unmount. Test bỏ qua kết quả cũ |
| Job | Rayon dùng pool chung. Giới hạn 32 tác vụ đang xếp hoặc chạy, 64 bản ghi. Hủy muộn không công bố kết quả. Hủy bảng lớn ngoài mutex. Poll sau khi xóa cache chỉ dọn đúng ID đã thu hồi | 294 lần poll và 0 lần poll muộn trong kịch bản hash. Chi phí chờ khi tranh khóa và giới hạn của phép đo ở [JOBS](JOBS.md) |
| Ghi chú, cài đặt | Workspace gắn với revision. Bỏ phản hồi đọc ban đầu nếu đã có kết quả thay đổi mới hơn. Không trì hoãn ghi notes. Lỗi lưu settings vẫn được báo | Kiểm tra transaction, lưu phiên, chuyển workspace, ghi chồng đọc và khôi phục sau restart trong máy ảo |
| Xuất báo cáo | Chia sẻ output bằng Arc cho đúng thời gian cần ghi. Không giữ khóa job qua hộp thoại hoặc I/O. Kiểm tra lại nguồn trước khi công bố, tệp tạm tự dọn nếu lỗi | Kiểm thử đóng, hủy, vượt giới hạn và đụng tên tệp đích. Xem [REPORT_MEMORY](REPORT_MEMORY.md) |
| React và WebView | Các màn hình thay nhau mount qua cây nội dung. Cleanup effect chặn cập nhật muộn. Module đã import có thể còn trong cache module của trình duyệt. Số node của CDP có thể bao gồm node đã tách | So sánh DOM đang gắn, JS heap, backing store, embedder và private của mỗi PID. Không ép GC, không trim working set |

## M03–M07

1. Một file đi qua Overview, Hex, đóng. Mở 5, 10, 20 file, đổi tab hai vòng ở mỗi mức. Đóng hết và lấy mẫu sau 10, 30, 60 giây. Ở lượt sau sửa, renderer tương ứng 182,49, 96,77 và 95,10 MiB. JS heap từ 16,43 về 10,38 MiB.
2. Đi qua các màn hình, ghi đếm DOM, listener, cache và mẫu bộ nhớ. M05 đo trạng thái sau khi chuyển màn hình. Một delta có thể chứa công việc bất đồng bộ trước đó. [MEMORY_PROFILING](MEMORY_PROFILING.md) ghi mốc chi tiết, PID và điều kiện đo.
3. M06 và M07 dùng chung vòng mở, chuyển, đóng tài liệu trong ít nhất 900 giây. Trước sửa 601 chu kỳ, sau sửa 600. Ở cả hai lượt, 24/24 mốc sau đóng có 623 node trên trang và các chỉ báo tài liệu về 0. Lượt sau được đo trước chỉnh sửa riêng cho lần chuyển tab đã hydrate.
4. Trung vị renderer ba khoảng 5 phút sau sửa là 273,33 → 301,13 → 341,51 MiB. Rust 7,03 → 7,01 → 7,82 MiB. Handle toàn cây 3.319 → 3.307 → 3.311. Ở cuối lượt sau, nghỉ 10 giây vẫn còn 359,87 MiB renderer, CDP báo 8.773 node và 1.128 listener. Chưa xác minh chuỗi tham chiếu đến detached node. Không suy ra leak từ tổng WS.

## Đối chứng ảnh hưởng của trình đo

`scripts/profile-retention.mjs` chạy một vòng lặp JS tự điều phối. Mỗi lượt có 200 lần mở, đợi Hex tải byte, đóng rồi chờ khoảng 425 ms tính từ mốc chu kỳ. Giữ hoặc ngắt kết nối CDP trong 112 giây. Khi ngắt, kết nối lại sau khi đã lấy mốc nghỉ. Bộ đo Win32 độc lập vẫn ghi tiến trình. Ghép theo mốc gần nhất, sai lệch dưới 1.600 ms. Đây là phép kiểm tra ảnh hưởng của debugger, không phải cặp trước và sau tối ưu. Cả hai phía đều bật khả năng debug. Tải nền khác nhau và chưa kiểm soát được thời điểm GC.

| Lượt | Renderer đầu, MiB | Vòng 100 | Vòng 200 | Nghỉ 10 s | DOM đang gắn |
|---|---:|---:|---:|---:|---:|
| control-attached | 93,27 | 248,47 | 269,62 | 158,79 | 682 |
| control-detached | 93,75 | 210,96 | 209,17 | 109,56 | 682 |
| control2-attached | 94,77 | 264,71 | 304,03 | 163,89 | 647 |
| control2-detached | 102,23 | 213,54 | 210,09 | 208,71 | 647 |

Bốn lượt đạt điều kiện 0 tab, 0 trang và 0 job ở mọi marker đã lưu. So sánh trong từng cặp vì số node Home khác nhau giữa hai cặp. Renderer thấp hơn khi ngắt CDP ở vòng 200 trong cả hai cặp. Sau nghỉ, thứ tự đổi ở cặp thứ hai. Chưa thể chia chính xác phần tăng do công cụ, allocator, trình duyệt hay tham chiếu ứng dụng. Cần lấy retaining paths nếu chỉ số trên bản release không gắn debugger cũng tiếp tục tăng qua nhiều khoảng nghỉ.

## Tái hiện

Dùng debug host từ workspace và nhãn mới, mỗi lần chỉ chạy một driver trên cổng Vite. Chỉ dùng fixture lành tính trong hồ sơ thử. File thô ở `.local/phase2/<nhãn>/`.

```powershell
node scripts/profile-lifecycle.mjs lifecycle-repeat 900
node scripts/join-lifecycle.mjs .local/phase2/lifecycle-repeat
node scripts/profile-retention.mjs repeat-attached
node scripts/profile-retention.mjs repeat-detached --detached
```
