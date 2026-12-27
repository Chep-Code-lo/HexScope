# Job Manager, polling và hủy tác vụ

Ngày 27-12-2026, Windows 11 x64, Intel Core Ultra 5 125H với 18 luồng logic. Mã gốc của lần rà soát này là `9ce0a9b`. Các phép đo WebView2 ở đây dùng ứng dụng **debug** và dữ liệu thử do harness tạo cục bộ. Mục tiêu là xác định chi phí cập nhật trạng thái và kiểm chứng thu hồi tài nguyên.

## Quyết định

Giữ chu kỳ chờ 160 ms cho từng job đang hoạt động. Không có yêu cầu poll khi idle trong các trace đã xem. Với ba job đồng thời, median công việc Rust của mỗi lần poll là 14,35 µs. Lệnh trả metadata, không gửi bảng kết quả. Chưa có căn cứ để đổi cơ chế sang event hoặc thêm API batch chỉ dựa trên số lượt gọi.

Đã sửa hai trường hợp có thể tái hiện. Job bị hủy sát thời điểm trả kết quả không còn hủy bảng dữ liệu lớn trong lúc giữ khóa chung. Giao diện thôi báo lỗi phân tích khi native vừa thu hồi kết quả do người dùng xóa cache. Không thay đổi engine, số worker mặc định, giới hạn hàng đợi, output hoặc thuật toán phân tích.

## Kịch bản WebView2

Sau khi có binary debug, chạy `node scripts/profile-ipc.mjs ipc-jobs --jobs`. Dữ liệu ở `.local/phase2/ipc-jobs/jobs.json` và `tree/`. Harness bật đo bằng biến môi trường và số thứ tự IPC, dùng profile thử riêng, Vite, WebView2, CDP và cửa sổ Home. Ba file cuối trong lô thử đều 64 MiB, nội dung byte đồng nhất. Worker thực hiện hash thật. Lượt này dùng debug host có instrumentation trước hai sửa đổi ở mục J01 và J02. Hai sửa đổi được kiểm tra riêng ở dưới.

Mỗi kịch bản chạy một lần. Số mẫu của phân vị độ trễ là số lần poll trong kịch bản, không phải số lượt hoàn tất toàn bộ kịch bản. Sau lần kết thúc cuối, script chờ thêm 500 ms để đếm poll muộn. `Released` là nhãn của harness khi Promise của UI không còn kết quả vì tab đã đóng.

| Kịch bản | Kết quả | Thời gian ms | Poll | Poll/s toàn bộ | Byte JSON phản hồi | Mục còn ở store | Poll muộn |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Một file | 1 Completed | 8031,9 | 47 | 5,85 | 9718 | 1 | 0 |
| Ba file | 3 Completed | 17457,5 | 228 | 13,06 | 47019 | 3 | 0 |
| Hủy sau 500 ms | 3 Cancelled | 708,0 | 11 | 15,54 | 2260 | 3 | 0 |
| Đóng tab sau 500 ms | 3 Released | 714,0 | 8 | 11,20 | 1639 | 0 | 0 |

Tất cả 294 lượt poll đều ghép được với phản hồi native thành công. Kịch bản ba file có 62 trạng thái Queued, 163 Running và 3 Completed. Kịch bản hủy có 2 Queued, 6 Running và 3 Cancelled. Thời gian từ khi gửi lệnh hủy đầu tiên đến khi JS nhận trạng thái hủy cuối là 198,6 ms. Ba lệnh cancel có median phản hồi 7,4 ms. Thời gian từ lệnh release đầu đến phản hồi release cuối là 86,2 ms. Phép đo bao gồm lập lịch và chờ poll. Không suy ra thời điểm giải phóng byte cuối hoặc dừng worker từ thời điểm nhận phản hồi.

**Độ trễ mỗi poll** dưới đây là median / P95, dùng nearest rank cho P95 từ 20 mẫu trở lên. Tất cả cột Rust là µs. Cột invoke là ms. Mỗi phân vị tính riêng, không cộng các phân vị để ước lượng tổng.

| Kịch bản | Đợi worker | Tra cứu và clone metadata | Đợi executor tiếp tục | Tổng Rust | JS invoke |
| --- | ---: | ---: | ---: | ---: | ---: |
| Một file | 41,10 / 60,50 | 17,10 / 21,90 | 45,10 / 112,80 | 107,60 / 164,20 | 4,80 / 5,70 |
| Ba file | 35,00 / 104,10 | 14,35 / 22,80 | 39,85 / 78,70 | 92,45 / 199,90 | 4,90 / 6,40 |
| Hủy | 37,70 / N/A | 11,60 / N/A | 45,30 / N/A | 120,70 / N/A | 4,90 / N/A |
| Đóng | 46,55 / N/A | 10,35 / N/A | 50,60 / N/A | 113,95 / N/A | 5,70 / N/A |

**CPU khi có tải.** Lọc các khoảng lấy mẫu `tree.csv` có cả đầu và cuối nằm trong kịch bản. Tính chênh lệch CPU time của từng PID trong `processes.csv`, chia tổng thời gian quan sát nhân 18 luồng và quy đổi %. Kịch bản một file có 7 khoảng với tổng 7.005 ms, Rust 4,51%, renderer 0,112%, toàn cây 4,82%. Ba file có 17 khoảng với tổng 16.998 ms, Rust 6,29%, renderer 0,117%, toàn cây 6,56%. Hai kịch bản ngắn còn lại không có khoảng trọn vẹn nên CPU là N/A. Đây là CPU gồm cả hash và WebView2. Chưa tách riêng CPU do poll. CDP TaskDuration của renderer tăng lần lượt 97,35, 364,27, 61,81 và 97,44 ms, gồm cả đoạn chờ thêm 500 ms. Không đồng nhất TaskDuration với CPU time của tiến trình.

### Kiểm tra chéo với các trace khác

Trong các lượt `profile-ipc.mjs` không dùng `--jobs`, chỉ IPC05 khởi động job. Không thấy poll ở nhóm khác. Kết thúc từng trace không còn mục job ở store. Mỗi dòng dưới có một hash 64 MiB tới Completed. Đây là kiểm tra lặp về hành vi theo vòng đời, không phải đối chứng thay đổi thuật toán.

| Trace | Poll | Byte | Khoảng chờ từ khi nhận phản hồi trước đến gửi lần sau, median / P95 ms | JS invoke median / P95 ms | Tổng Rust median / P95 µs |
| --- | ---: | ---: | ---: | ---: | ---: |
| ipc-before | 42 | 8678 | 166,40 / 168,40 | 4,70 / 6,40 | 106,40 / 202,60 |
| ipc-recent | 51 | 10543 | 166,05 / 174,90 | 5,50 / 8,00 | 120,40 / 231,70 |
| ipc-scheduling | 42 | 8681 | 166,20 / 173,40 | 4,75 / 8,40 | 103,65 / 286,10 |
| ipc-grouped | 41 | 8474 | 166,25 / 169,30 | 4,90 / 6,30 | 103,10 / 221,50 |

Kịch bản D của `scripts/audit-native.mjs` trong `phase2-baseline-native.json` trả 10/10 Cancelled khi hủy hash trên file thử 5 GiB + 1 byte. Tại Dsettled, số tab, job, page cache và vị trí giữ trong store đều bằng 0. Không dùng số liệu đó để tuyên bố không còn cấp phát ở Rust hoặc WebView2.

## J01 · P1 · Trả kết quả lớn khi đã nhận lệnh hủy

**Vị trí và nguyên nhân.** Trong `crates/hexscope-core/src/jobs.rs`, `Jobs::start` nhận kết quả của provider rồi khóa bảng tác vụ. Biểu thức `ctrl.check().and(result)` hủy giá trị thành công đã tính xong nếu cờ hủy vừa bật. Khi đó việc giải phóng bảng diễn ra trong phạm vi giữ mutex. Poll và cancel của job khác cũng cần khóa này. Tình huống hiếm với provider kiểm tra cờ ngay trước khi trả về, song vẫn có thể xảy ra giữa kiểm tra cuối và công bố kết quả.

**Đã sửa.** Nếu đã nhận lệnh hủy, đặt trạng thái Cancelled dưới khóa, thả guard rồi thoát khỏi worker. Kết quả không được công bố. Việc giải phóng bộ nhớ diễn ra sau khi thả mutex. Counter giới hạn vẫn tính worker đến lúc closure kết thúc.

**Đo tái hiện.** `cargo run --locked -p hexscope-core --example profile_cancel` chạy trực tiếp trên Jobs thật với một worker và dữ liệu tổng hợp trong RAM. Hai kênh đồng bộ đặt lệnh hủy đúng lúc provider đã dựng kết quả nhưng chưa trả về. Sau khi cho provider trả về, vòng đo gọi poll và nhường CPU giữa các lượt cho tới Cancelled. Mỗi mẫu lấy lần poll chậm nhất của một vòng hủy. So sánh hai bảng 0 và 10.000 dòng, mỗi dòng là chuỗi ASCII 192 byte. Mỗi cỡ làm nóng 5 vòng rồi đo 100 vòng.

Số liệu dưới đây từ probe độc lập liên kết `rlib` debug của mỗi phiên bản. Đã đưa cùng phương pháp vào example kèm giới hạn chờ và xuất CSV. Chạy theo thứ tự trước, sau, sau, trước, trước, sau. Đơn vị µs. Đây là tình huống cạnh tranh khóa được chủ động tạo ra, khác chu kỳ 160 ms của UI.

| Số dòng | Bản | Median từng lượt | P95 từng lượt | Median của ba median | Median của ba P95 |
| ---: | --- | --- | --- | ---: | ---: |
| 0 | Trước | 7,85 / 4,10 / 4,00 | 65,2 / 27,8 / 26,6 | 4,10 | 27,8 |
| 0 | Sau | 3,95 / 3,95 / 2,30 | 23,4 / 12,7 / 17,7 | 3,95 | 17,7 |
| 10.000 | Trước | 2084,05 / 2192,80 / 2274,25 | 3705,5 / 3640,7 / 4135,0 | 2192,80 | 3705,5 |
| 10.000 | Sau | 11,55 / 9,65 / 9,10 | 57,8 / 38,9 / 45,1 | 9,65 | 45,1 |

Đỉnh đơn lớn nhất của ba lượt 10.000 dòng sau sửa vẫn là 1.151,2 µs. Không diễn giải mức giảm thời gian chiếm khóa thành tốc độ dừng toàn bộ tác vụ hay độ trễ IPC thông thường. Ca `late_success_after_cancel_is_not_published_or_retained_after_clear` kiểm tra trạng thái cuối, không có output và ID bị loại sau clear. Kiểm thử không áp ngưỡng thời gian máy cho kết quả hiệu năng.

## J02 · P1 · Xóa cache trước poll cuối gây lỗi giả

**Vị trí và nguyên nhân.** `Jobs::clear` gỡ job đã kết thúc. Trong khoảng chờ của `src/stores/state.ts` (`run`), UI có thể vẫn giữ Queued hoặc Running. Khi đó thao tác xóa cache ở `src/features/Manage.tsx` giữ mục đang hiển thị, còn lần poll kế tiếp trong Rust trả lỗi `JobCancelled` do ID đã bị gỡ. Trước sửa, UI gán Failed, hiện lỗi và gửi thêm cancel cho ID đã biến mất.

**Đã sửa và kiểm chứng.** Chỉ khi đã có phản hồi start và poll nhận đúng lỗi `JobCancelled`, bỏ mục có ID trùng và kết thúc vòng. Job đang được thay thế vẫn được bảo vệ bằng token. Lệnh hủy thông thường trả trạng thái Cancelled trong đối tượng Job, không qua nhánh này. Ca `drops only the retired ID if cache cleanup wins the race with the final poll` thất bại trên mã trước sửa với lỗi UI `JobCancelled`, sau sửa đạt và không phát thêm cancel. Ca `keeps a real poll failure visible and terminates polling` xác nhận lỗi khác như `Worker stopped` vẫn chuyển Failed, báo lỗi và thử hủy tác vụ. Probe Rust cũng kiểm tra trực tiếp việc xóa ID sau khi native đã kết thúc nhưng phản hồi start ban đầu vẫn mang Queued.

## Quản lý tài nguyên và giới hạn

- Một pool Rayon dùng chung, số worker từ 1 đến tối đa 8, có xét mức song song hệ điều hành. `Slot` đếm tối đa 32 closure còn chờ hoặc đang chạy, kể cả khi đã gỡ ID cũ. Tối đa 64 mục trong bảng job. Khi đạt trần, lệnh mới báo giới hạn. Job hoàn tất được giữ cho thao tác xem lại và xuất báo cáo, đến khi thay cùng loại trên cùng file, đóng file, xóa cache hoặc vô hiệu hóa rule. Không có TTL. Đây là giới hạn số lượng, không phải giới hạn tổng byte.
- `src-tauri/src/state.rs` dùng tham chiếu yếu đến tài liệu khi xếp hàng. `release` và `refresh` làm mất hiệu lực handle cũ và đóng job chứa ID chính hoặc file phụ của Diff. Dữ liệu lớn chỉ chuyển qua lệnh page sau khi xác minh nguồn. Poll clone metadata, không clone Output.
- Job Queued có thể chuyển Cancelled ngay. Job Running kiểm tra cờ theo điểm hủy của provider. YARA-X nhận timeout và đọc nguyên nội dung trong giới hạn hiện hành. Lệnh scan đã vào engine có thể chưa dừng ngay. UI hiển thị chờ hủy. Thử nghiệm hash ở trên không xác nhận thời gian hủy của YARA-X.
- `cargo test --locked -p hexscope-core --test job_safety --test lifecycle` đạt 12/12. `pnpm exec vitest run src/stores/state.test.ts` đạt 18/18 tại thời điểm sửa và ESLint hai file store đạt. Test sẵn có kiểm tra hủy job chờ, thay thế liên tục đến giới hạn, đóng file phụ và loại phản hồi cũ. Kiểm thử toàn bộ được ghi riêng trong báo cáo hồi quy.
