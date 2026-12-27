# Kiểm toán Rust và adapter Tauri

Đối chiếu mã tại `5304b1a` với bản sửa trong workspace ngày 27-12-2026. Phạm vi đọc gồm 32 file Rust ban đầu, kể cả build script, ví dụ, kiểm thử và schema SQLite liên quan. Tài liệu này ghi 12 phát hiện ở lớp quản lý tài liệu, tác vụ và IPC. Ba phát hiện ở mức P0, sáu ở mức P1 và ba ở mức P2. Cả 12 đã có thay đổi xử lý. Bằng chứng về logic và các phần chưa đo được ghi riêng dưới đây. Không cộng lại các thay đổi nội bộ về lưu trữ và ghi file báo cáo trong nhóm này.

Hai bộ kiểm thử mới là [job_safety.rs](../../crates/hexscope-core/tests/job_safety.rs) và [state/tests.rs](../../src-tauri/src/state/tests.rs). Lần chạy `cargo test --workspace` trên Windows khi ghép các thay đổi này đạt 42/42, trong đó có 5 bài mới ở core và 7 bài mới ở adapter. Bài kiểm tra inode chỉ biên dịch trên Unix. Sau khi sửa cảnh báo trong bộ test lưu trữ, `cargo clippy --workspace --all-targets -- -D warnings` đạt. Xem [báo cáo hồi quy](REGRESSION_REPORT.md) để lấy kết quả toàn dự án sau các thay đổi tiếp theo.

## P0 · Tính đúng đắn

### R01 · Kết quả phân tích mất hiệu lực khi một trong hai nguồn thay đổi

- **Vị trí** — `crates/hexscope-core/src/modules.rs` (`Builtin::execute`, `Request::check`), `src-tauri/src/commands.rs` (`page`, `adjacent_change`), `src-tauri/src/state.rs` (`checked_output`, `check_report`) và `src-tauri/src/export.rs` (`report`).
- **Bằng chứng và tác động** — Bản gốc lấy trang từ `jobs.output` mà không kiểm tra lại tài liệu. Provider chỉ kiểm tra `doc`. Với một file rỗng, diff không cần đọc byte nào ở file kia. Hộp thoại lưu mở sau khi dựng báo cáo và không xác thực lại nguồn lúc người dùng chọn xong. Người dùng có thể xem hoặc xuất kết quả cũ.
- **Đã sửa** — Kiểm tra cả hai nguồn khi bắt đầu và kết thúc provider, khi lấy trang và điều hướng diff. Kiểm tra tài liệu chính, chủ sở hữu job và nguồn phụ của các trường được chọn trước khi dựng bản xuất và ngay trước lúc ghi.
- **Xác minh** — `diff_checks_the_other_input_even_when_there_is_no_common_prefix` và `stale_output_is_rejected_for_pages_and_exports_on_either_input` đạt. Bài sau sửa lần lượt từng file, kiểm tra lỗi `FileChanged` và xác nhận refresh loại bỏ job cũ. Bài test gọi hàm kiểm tra của adapter, chưa tự động thay file trong lúc hộp thoại hệ điều hành đang mở.

### R02 · Đổi workspace khi đang mở lại tài liệu

- **Vị trí** — `src-tauri/src/commands.rs` (`recent`) và `src-tauri/src/state.rs` (`recent`, `open_in`, `refresh`).
- **Bằng chứng và tác động** — Trước đây `recent` lấy đường dẫn dưới khóa SQLite rồi nhả khóa trước khi mở. Trong khoảng đó, thay đổi workspace có thể khiến tài liệu được đăng ký vào workspace khác. Refresh cũng dùng đường dẫn cũ mà không đối chiếu khóa workspace.
- **Đã sửa** — Lấy mã workspace cùng đường dẫn, xác nhận lại sau I/O và trước khi đăng ký. Refresh kiểm tra khóa tài liệu cùng đường dẫn trong workspace đang hoạt động. Kiểm tra lại ID tại thời điểm thay handle để không mở lại tab đã đóng.
- **Xác minh** — `workspace_and_invalid_preferences_cannot_overwrite_another_snapshot` đạt. Test chủ động chuyển workspace giữa các bước và xác nhận workspace mới không nhận thêm mục gần đây.

### R03 · Nhập rule dở dang và giữ kết quả scan của bộ rule cũ

- **Vị trí** — `src-tauri/src/commands.rs` (`rules`), `src-tauri/src/state.rs` (`update_rules`), `crates/hexscope-core/src/jobs.rs` (`invalidate_kind`) và `crates/hexscope-core/src/yara.rs` (`Collection`, `Ruleset`).
- **Bằng chứng và tác động** — Vòng lặp cũ lưu từng collection. Nếu file thứ hai sai cú pháp, thay đổi đầu tiên đã được ghi dù toàn lệnh báo lỗi. Sau một lần cập nhật thành công, job YARA cũ vẫn có thể được đọc hoặc xuất cùng cấu hình mới.
- **Đã sửa** — Với nhiều file, nhập vào bản sao tạm dùng chung `Arc<Rules>` và một transaction. Chỉ thay bộ rule trong RAM sau commit. Khi thay đổi thành công, loại bỏ riêng các job YARA. Lệnh liệt kê và import thất bại giữ kết quả trước đó. Engine, cú pháp và giới hạn scan không đổi.
- **Xác minh** — `rule_batches_are_atomic_and_only_successful_changes_evict_scans` đạt. Sau một lần nhập lỗi, test đối chiếu cả RAM và DB, kiểm tra kết quả scan cũ vẫn đọc được, sau đó nhập thành công và mở lại DB. Job hash độc lập vẫn tồn tại.

## P1 · Vòng đời, tài nguyên và khả năng phản hồi

### R04 · Job đến muộn và hàng đợi giữ handle sau khi đóng

- **Vị trí** — `src-tauri/src/commands.rs` (`start`) và `src-tauri/src/state.rs` (`start`, `release`, `refresh`).
- **Bằng chứng và tác động** — Bản gốc lấy `Arc<Document>`, đọc settings trong SQLite rồi mới gọi `jobs.start`. Lệnh đóng có thể xóa toàn bộ job trước khi lệnh tạo kịp đăng ký. Closure chờ Rayon giữ tham chiếu mạnh ngay cả khi job đã bị xóa khỏi bảng.
- **Đã sửa** — Kiểm tra hai ID dưới khóa danh sách tài liệu tại thời điểm đưa vào hàng đợi. Closure chỉ giữ `Weak<Document>` và lấy tham chiếu mạnh khi worker bắt đầu chạy. Job đang chạy vẫn nhận tín hiệu hủy hợp tác.
- **Xác minh** — `many_queued_closures_do_not_pin_documents_behind_a_busy_worker` đạt qua 20 vòng tạo, hủy và đóng với một worker bị giữ bằng channel. Tham chiếu yếu không còn nâng cấp được ngay cả khi worker chưa rảnh. `close_cancels_dependent_work_and_releases_document` kiểm tra trường hợp đang chạy.

### R05 · Trạng thái hủy và số worker không khớp hoạt động thực tế

- **Vị trí** — `crates/hexscope-core/src/jobs.rs` (`cancel`, `start`, `configure_with`, `worker_count`) và `src-tauri/src/state.rs` (`save_settings`).
- **Bằng chứng và tác động** — Hủy chỉ đặt cờ nên một job chờ vẫn hiện `Queued` cho tới lượt. Kiểm tra đổi pool dựa vào bảng job, dù tác vụ đã bị xóa khỏi bảng có thể vẫn chiếm worker. Mặt khác, pool có thể bị đổi trước khi SQLite từ chối cấu hình.
- **Đã sửa** — Chuyển ngay job đang chờ sang `Cancelled` và bỏ qua khi đến lượt. Job đang chạy giữ trạng thái cho tới khi xác nhận hủy. So sánh số worker sau khi áp giới hạn CPU, kiểm tra số closure còn chiếm chỗ và chỉ công bố pool mới khi lưu cấu hình thành công.
- **Xác minh** — `queued_cancel_and_closed_worker_do_not_start_another_pool`, `rejected_preferences_preserve_worker_configuration` và `replacement_and_queue_limit` đạt. Nhánh kiểm tra đổi từ một lên hai worker chỉ chạy nếu máy có ít nhất hai luồng khả dụng. Giới hạn 32 tác vụ hoạt động hoặc chờ và 64 kết quả giữ lại được bảo toàn.

### R06 · Mở nhiều file có thể để lại trạng thái không có tab tương ứng

- **Vị trí** — `src-tauri/src/state.rs` (`many`, `open_in`) và `src-tauri/src/main.rs` (`WindowEvent::DragDrop`).
- **Bằng chứng và tác động** — Khi file sau trong một đợt mở không hợp lệ, vòng lặp cũ đóng các handle trước đó nhưng những file đó đã xuất hiện trong lịch sử. Nếu phát sự kiện `opened` thất bại, adapter bỏ qua lỗi và vẫn giữ tài liệu.
- **Đã sửa** — Kiểm tra số lượng trước khi mở, chuẩn bị cả nhóm, đăng ký theo lô rồi mới đưa vào danh sách đang mở. Nếu Tauri trả lỗi phát sự kiện, giải phóng từng ID của nhóm.
- **Xác minh** — `failed_multi_open_leaves_no_handles_or_recents` đạt. `open_close_cycles_and_multiple_tabs_release_all_sources` kiểm tra 100 vòng mở, đọc và đóng, sau đó đọc luân phiên 10 file trong 10 vòng. Đây là kiểm tra quyền sở hữu đối tượng trong Rust. Nhánh lỗi phát sự kiện được rà soát bằng mã, chưa mô phỏng lỗi WebView.

### R07 · Khóa dùng chung kéo dài qua I/O và biên dịch rule

- **Vị trí** — `src-tauri/src/commands.rs` (`rules`) và `src-tauri/src/state.rs` (`with_rules`, `open_in`, `refresh`).
- **Bằng chứng và tác động** — Adapter cũ giữ mutex SQLite chính trong lúc đọc và biên dịch rule. Mở hoặc refresh có thể giữ khóa danh sách tài liệu trong lúc chờ SQLite. Chuỗi chờ này có thể trì hoãn cả việc đọc hex hoặc đóng tab khác.
- **Đã sửa** — Khởi tạo kết nối SQLite riêng cho rule khi dùng lần đầu. Giữ đồng bộ giữa các lần quản lý rule bằng khóa của ruleset. Đọc và đăng ký file không giữ khóa danh sách tài liệu trong lúc truy vấn SQLite.
- **Xác minh** — `rule_access_is_lazy_and_does_not_hold_workspace_database` đạt, kiểm tra kết nối chỉ được tạo khi cần, mutex chính còn lấy được, thao tác trùng báo bận và nội dung tồn tại sau khi mở lại. Chưa đo thời gian chờ khóa. SQLite WAL chỉ cho phép một writer, vì vậy lô nhập nhiều file vẫn có thể làm lệnh ghi khác phải chờ sau INSERT đầu tiên. `busy_timeout` hiện là 2 giây.

### R08 · Nhận diện file bị thay thế tại cùng đường dẫn

- **Vị trí** — `crates/hexscope-core/src/file.rs` (`Document::open`, `Source::check`, `identity`).
- **Bằng chứng và tác động** — Bản gốc so sánh kích thước và thời điểm sửa. Nếu đường dẫn được thay bằng file khác có cùng hai thuộc tính, handle cũ có thể tiếp tục trả về byte không thuộc file mới.
- **Đã sửa trong phạm vi kiểm tra metadata** — Đối chiếu thêm loại file và thời điểm tạo nếu có. Unix đối chiếu cả cặp device và inode. Kiểm tra lại nguồn sau khi đọc đầu file, trước khi trả metadata.
- **Xác minh và giới hạn** — `moved_and_removed_files_invalidate_reads`, `bounds_and_inspection` và `five_gib_tail` đạt trên Windows. `same_size_and_mtime_replacement_does_not_reuse_the_old_handle` cần chạy trên Unix. Trên Windows, thay đổi giữ nguyên cả kích thước, giờ tạo và giờ sửa có thể lọt qua. Kiểm tra metadata không bảo đảm phát hiện sửa đổi cố ý giữ nguyên mọi thuộc tính.

### R09 · Timestamp nằm ngoài miền lịch có thể làm dừng worker

- **Vị trí** — `crates/hexscope-core/src/lib.rs` (`timestamp`).
- **Bằng chứng và tác động** — `OffsetDateTime::from(SystemTime)` trong phiên bản `time` đã khóa cộng hoặc trừ khoảng thời gian từ epoch. Giá trị ngoài miền có thể gây panic ngay trước lệnh định dạng, khiến thao tác mở thất bại.
- **Đã sửa** — Đổi sang số nanô giây có dấu và dùng `from_unix_timestamp_nanos` trả về `Result`. Thời điểm không thể biểu diễn được hiển thị trống theo quy ước metadata.
- **Xác minh** — `timestamp_and_hex_boundaries` đạt với thời gian trước epoch và kiểm tra mốc năm 10000 khi hệ điều hành biểu diễn được.

## P2 · Chi phí xử lý lặp lại

### R10 · Kiểm tra và cấp phát dư trên đường đọc

- **Vị trí** — `src-tauri/src/commands.rs` (`read`, `inspect`, `structure`, `verify`), `src-tauri/src/state.rs` (`handle`, `start`, `save_settings`) và `crates/hexscope-core/src/file.rs` (`hex`).
- **Bằng chứng và tác động** — Một lần đọc vùng hợp lệ có ba lần kiểm tra metadata ở đường gọi cũ, gồm một lần tại adapter và hai lần trong `fill`. Mỗi lần tạo job lại đọc, phân tích JSON cấu hình từ SQLite. Hàm `hex` tạo chuỗi riêng cho từng byte, gom vào vector rồi nối.
- **Đã sửa** — Bốn lệnh có kiểm tra nguồn bên trong lấy handle trực tiếp. `fill` vẫn kiểm tra cả trước và sau khi đọc. Giữ giới hạn kết quả trong bộ nhớ và cập nhật sau khi lưu thành công. Ghi trực tiếp chữ số hex vào một chuỗi đã dành chỗ.
- **Xác minh** — `bounds_and_inspection`, `timestamp_and_hex_boundaries`, `instructions`, `windows_signature` và `workspace_and_invalid_preferences_cannot_overwrite_another_snapshot` đạt. Số lần kiểm tra nêu trên lấy từ đường gọi trong mã, chưa tách riêng tác động lên độ trễ IPC.

### R11 · Hủy bảng kết quả lớn trong vùng khóa

- **Vị trí** — `crates/hexscope-core/src/jobs.rs` (`start`, `discard`, `close`, `clear`, `Task`).
- **Bằng chứng và tác động** — `HashMap::retain` loại bản ghi và có thể giải phóng cả bảng JSON khi vẫn giữ mutex cần cho `poll` và `cancel`. Mỗi `Task` còn lưu trùng ID file phụ đã có trong `Job`.
- **Đã sửa** — Tách bản ghi cần bỏ ra khỏi map, đặt cờ hủy, nhả mutex rồi mới hủy dữ liệu. Chỉ giữ một bản ID file phụ trong mỗi task.
- **Xác minh** — `replacement_and_queue_limit`, `close_cancels_dependent_work_and_releases_document` và `queued_cancel_and_closed_worker_do_not_start_another_pool` đạt. Thứ tự nhả khóa được kiểm tra trong mã. Chưa đo riêng thời gian giải phóng bảng hoặc P95 của `poll`.

### R12 · Các lần xuất đồng thời giữ nhiều bản dữ liệu

- **Vị trí** — `src-tauri/src/export.rs` (`report`) và `src-tauri/src/state.rs` (`reports`).
- **Bằng chứng và tác động** — Mỗi lần gọi có thể dựng báo cáo mới trong khi hộp thoại lưu trước đó còn mở. Adapter luôn truy vấn ghi chú và giữ tài liệu, JSON cùng dữ liệu đã dựng trong phạm vi closure. Nhiều yêu cầu có thể làm tăng bộ nhớ tạm và số hộp thoại.
- **Đã sửa** — Một semaphore dùng chung cấp quyền cho một lần xuất. Yêu cầu trùng trả lỗi bận ngay. Chỉ lấy ghi chú khi được chọn và kết thúc phạm vi của tài liệu cùng JSON trước khi chờ hộp thoại.
- **Xác minh** — Adapter biên dịch và qua Clippy. `stale_output_is_rejected_for_pages_and_exports_on_either_input` kiểm tra phần xác thực nguồn. Chưa tự động mở đồng thời nhiều hộp thoại native hoặc đo riêng mức giảm RAM từ thay đổi này.

## Cách đọc kết quả

Các bài kiểm thử dùng thư mục tạm, SQLite tạm, dữ liệu lành tính và đồng bộ bằng channel cho tình huống hàng đợi. Tham chiếu yếu cho biết đối tượng tài liệu đã được giải phóng trong Rust. Kết quả này không đo bộ nhớ toàn bộ cây tiến trình WebView2. Dữ liệu benchmark theo môi trường và phiên bản build được lưu trong [baseline](PERFORMANCE_BASELINE.md) và [báo cáo tối ưu](OPTIMIZATION_REPORT.md).
