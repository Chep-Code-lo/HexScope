# Bộ nhớ khi xuất báo cáo

Ngày 27-12-2026, bản gốc `9ce0a9b`, Windows 11 Pro x64, Core Ultra 5 125H, 18 luồng logic, RAM 31,5 GiB, NVMe NTFS, Rust MSVC 1.100.1. So sánh hai bản **release** của công cụ đo chạy riêng tiến trình. Tham khảo [môi trường và phương pháp đợt trước](../audit/PERFORMANCE_BASELINE.md).

Với tập lớn, trung vị đỉnh working set của tiến trình xuất giảm **52,42% cho JSON, 56,14% cho HTML và 25,30% cho CSV**. Ở tập nhỏ, đỉnh tăng 0,010–0,039 MiB tùy định dạng. Thời gian trung vị CSV nhỏ tăng 0,35 ms, PDF nhỏ tăng 0,92 ms. Các phép đo này chỉ áp dụng cho công cụ Rust, không cho biết RAM khi HexScope và WebView2 chạy ở trạng thái nghỉ.

## Nguyên nhân và thay đổi

Tại `9ce0a9b`, `report::collect` đưa toàn bộ hàng từ `Arc<Output>` vào một cây JSON mới. `render` tích lũy tối đa 32 MiB byte đầu ra. HTML và PDF còn tạo trước văn bản cho mọi phần. Adapter dựng cả báo cáo trước khi mở hộp thoại, do đó vẫn cấp phát và định dạng khi người dùng hủy lưu.

- [report.rs](../../crates/hexscope-core/src/report.rs) có `prepare` và `PreparedReport::save_to`. Bộ ghi JSON mượn từng lát hàng bằng Serde, giữ vị trí các khóa trong bản xuất. HTML chuyển từng phần và từng hàng qua bộ escape. CSV giữ danh sách cột theo thứ tự cũ rồi ghi từng ô với biện pháp ngăn công thức bảng tính. TXT dùng cùng luồng. Bảng phân tích được chia sẻ bằng `Arc`. Việc chọn trường, cờ thiếu kết quả, loại bỏ đường dẫn mặc định và giới hạn 32 MiB được giữ nguyên.
- Đầu ra đi qua bộ đệm 64 KiB tới file tạm cùng thư mục. Ghi lỗi, vượt giới hạn, tài liệu đóng hoặc nguồn hết hiệu lực đều hủy file tạm. Sau `flush` và `sync_all`, kiểm tra lại nguồn rồi mới dùng `persist_noclobber`. Nếu phần mềm khác vừa tạo file đích thì file đó được giữ nguyên. Cả hai API cũ `collect` và `render` vẫn phục vụ caller cần sở hữu cây JSON hoặc mảng byte hoàn chỉnh.
- [export.rs](../../src-tauri/src/export.rs) vẫn giới hạn một lượt xuất đồng thời. Xác thực tài liệu và job trước và sau hộp thoại, khi ghi khoảng mỗi 256 KiB và trước khi công bố. Lúc chọn nơi lưu không giữ handle hoặc bảng kết quả. Dữ liệu ghi chú và trạng thái tác vụ được lấy sau khi người dùng chọn nơi lưu. Hủy hộp thoại trả `false`. Đóng tài liệu hoặc loại bỏ job đang được dùng sẽ ngắt xuất tại lần kiểm tra tiếp theo. Không thêm lệnh IPC.
- [pdf.rs](../../crates/hexscope-core/src/pdf.rs) nhận từng hàng thay vì nhận toàn bộ văn bản đã nối. Thư viện `pdf-writer` dựng đối tượng, tham chiếu và bảng chỉ mục trước khi `finish` trả `Vec<u8>`. Bản sửa giữ bước này cùng font nhúng, quy tắc xuống dòng, trần 400 trang và kiểm tra glyph. Có điểm kiểm tra hủy trong lúc dàn dòng và mỗi tám trang khi dựng nội dung. PDF vẫn cần bộ nhớ cho các dòng đã bố trí và byte của tài liệu. Không thêm thư viện.

Ghi chú, dữ liệu parser có giới hạn, danh sách cột và bảng nguồn đang được dùng vẫn chiếm RAM. Mức 64 KiB chỉ áp dụng cho bộ đệm ghi. Con số này không phải trần bộ nhớ của quy trình xuất.

## Phương pháp

[report_peak.rs](../../crates/hexscope-core/examples/report_peak.rs) tạo file UTF-8 có tên tiếng Việt trong thư mục tạm, chạy trình trích chuỗi thực qua một job rồi chuẩn bị ghi chú có dấu phẩy, dấu nháy, xuống dòng và ký tự cần escape. Trình đo chờ tín hiệu trước khi bắt đầu xuất. Bảng chuỗi và ghi chú có sẵn ở cả hai phiên bản, kể cả khi chỉ xuất bảng ghi chú ra CSV. JSON, HTML và PDF lấy cả hai trường.

| Tập | Số chuỗi | Số ghi chú | Byte nội dung mỗi ghi chú |
| --- | ---: | ---: | ---: |
| small | 16 | 4 | 128 |
| medium | 1.024 | 256 | 1.024 |
| large | 10.000 | 2.000 | 4.096 |

[report-peak.ps1](../../scripts/report-peak.ps1) chạy mỗi lượt trong tiến trình mới. Với từng tập và định dạng, bỏ cặp khởi động số 0, sau đó chạy 20 cặp và đảo thứ tự trước/sau mỗi cặp. Tổng cộng 440 lượt tính số liệu và 22 lượt làm nóng. Không xóa cache hệ điều hành. Không đưa thời gian khởi động, tạo dữ liệu, trích chuỗi, truy vấn SQLite, thao tác người dùng hoặc WebView2 vào thời gian xuất. Thời gian bao gồm thu thập, định dạng, ghi file tạm, đồng bộ và công bố. Callback trong chương trình đo kiểm tra tài liệu đang mở. Adapter thực tế còn truy vấn trạng thái của các job đã chọn.

Đỉnh lấy từ `Process.PeakWorkingSet64` của Windows khi chương trình báo đã xuất xong và vẫn chờ tiến trình cha. Số gia là hiệu giữa hai mốc đỉnh của cùng tiến trình, ngay sau xuất trừ ngay trước xuất. Mốc sau bao gồm cả chi phí khởi tạo và fixture. Đây là working set của một tiến trình, có thể có trang dùng chung. `PrivateMemorySize64` chỉ được lấy mẫu khi tiến trình cha thức dậy, một số lần xuất ngắn chỉ nhận được một mẫu. Không dùng đỉnh private lấy mẫu để suy ra đỉnh thật. Đơn vị MiB dùng 1.048.576 byte. Trung vị lấy trung bình vị trí 10 và 11, P95 lấy vị trí 19 sau sắp xếp tăng dần. Mức giảm tính theo trung vị đỉnh trước và sau, số âm biểu thị tăng.

| Tập | Đỉnh MiB trước → sau | P95 đỉnh MiB | Trung vị số gia MiB | Mức giảm | Trung vị ms | P95 ms |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| small JSON | 4.682 → 4.715 | 4.699 → 4.727 | 0.078 → 0.088 | -0.71% | 3.02 → 2.61 | 3.52 → 3.50 |
| small HTML | 4.688 → 4.727 | 4.715 → 4.738 | 0.076 → 0.094 | -0.83% | 1.77 → 1.75 | 3.16 → 2.57 |
| small CSV | 4.684 → 4.701 | 4.688 → 4.703 | 0.066 → 0.066 | -0.38% | 2.81 → 3.16 | 3.75 → 4.28 |
| small PDF | 5.652 → 5.662 | 5.656 → 5.684 | 1.035 → 1.035 | -0.17% | 5.01 → 5.93 | 5.93 → 6.35 |
| medium JSON | 8.648 → 6.434 | 8.652 → 6.469 | 2.387 → 0.152 | 25.61% | 9.76 → 7.48 | 11.27 → 9.21 |
| medium HTML | 9.033 → 6.434 | 9.336 → 6.445 | 2.752 → 0.156 | 28.78% | 15.34 → 7.66 | 18.81 → 9.86 |
| medium CSV | 7.145 → 6.420 | 7.148 → 6.457 | 0.879 → 0.141 | 10.14% | 4.45 → 3.76 | 5.42 → 4.93 |
| medium PDF | 13.195 → 12.078 | 13.242 → 12.098 | 6.932 → 5.797 | 8.47% | 50.20 → 48.91 | 126.81 → 122.73 |
| large JSON | 55.402 → 26.361 | 55.449 → 26.395 | 29.203 → 0.152 | 52.42% | 41.46 → 30.51 | 85.68 → 67.25 |
| large HTML | 60.119 → 26.367 | 60.141 → 26.406 | 33.912 → 0.160 | 56.14% | 117.45 → 41.90 | 222.59 → 96.57 |
| large CSV | 35.285 → 26.359 | 35.324 → 26.379 | 9.086 → 0.145 | 25.30% | 30.77 → 24.79 | 40.48 → 30.51 |

Tập large vượt trần bố cục PDF nên được kiểm tra ở nhánh từ chối, không tính là lượt xuất thành công. PDF medium có P95 lớn hơn hai lần trung vị ở cả hai bản, chưa đủ bằng chứng để kết luận tốc độ PDF cải thiện ổn định. Số đo thời gian có thể chịu ảnh hưởng của tải nền và độ trễ đồng bộ ổ đĩa.

## Kiểm chứng

- `cargo test --locked -p hexscope-core --lib --test persistence --test scan_report` đạt 15/15. Các bài kiểm tra gồm dùng chung đúng `Arc` với kết quả thật, thiếu kết quả, loại bỏ đường dẫn, escape, độ chính xác của chuỗi offset, đầu ra Unicode của năm định dạng, lỗi khi ghi, đích trùng và đích xuất hiện sát thời điểm công bố, đóng nguồn trong khi ghi, nguồn thay đổi sau đồng bộ, trần 32 MiB và trần PDF. Lỗi hết dung lượng được tiêm vào writer, chưa làm đầy ổ vật lý.
- `cargo clippy --locked -p hexscope-core --lib --tests --example report_peak -- -D warnings` và `cargo check --locked -p hexscope` đạt. Không chạy giao diện trong phép đo thành phần này.
- Chế độ `--check-format` dùng dữ liệu cố định không mang thời gian động. Độ dài và SHA-256 đầu ra `render` của JSON (646 byte), CSV (104), TXT (68), HTML (1.215) và PDF (280.315) trùng giữa hai bản. Bài `shared_rows_preserve_unicode_completeness_and_exact_encoding` so sánh byte của đường ghi trực tiếp với `render` trên cùng dữ liệu, kiểm tra thêm nội dung HTML, JSON, TXT và CSV.

## Tái hiện

File thô chính thức nằm tại `.local/phase2/report/paired-before.csv` và `.local/phase2/report/paired.csv`. Hai tệp `baseline.sha256` và `current.sha256` lưu kiểm tra định dạng. Các lượt thăm dò đầu tiên dùng payload khác cho CSV, không gộp vào bảng. Dữ liệu tạm và binary đo được giữ ngoài Git.

Để lặp lại trên máy khác, giải nén `git archive 9ce0a9b` sang thư mục riêng, chép ví dụ `report_peak.rs` vào cùng vị trí ở bản gốc. Trong ví dụ của bản gốc, thay riêng hai câu lệnh `prepare` và `save_to` bằng đường gọi cũ bên dưới. Giữ nguyên mọi fixture và đồng hồ. Biên dịch mỗi bản với `--target-dir` riêng để tránh dùng lại artifact cùng tên package.

```rust
let data = report::collect(&d, &fields, &jobs, &ids, notes)?;
let bytes = report::render(&data, format, "notes")?;
d.check()?;
report::save(&dest, &bytes)?;
```

Khi đã có bản gốc và bản sửa, chạy các lệnh sau từ thư mục dự án. Thay `$baselineRoot` bằng thư mục bản gốc. Mỗi lượt cần một nhãn mới để bảo toàn file thô trước đó.

```powershell
cargo build --manifest-path (Join-Path $baselineRoot "Cargo.toml") --target-dir .local/phase2/old-target --release --locked -p hexscope-core --example report_peak
cargo build --release --locked -p hexscope-core --example report_peak
$old = ".local/phase2/old-target/release/examples/report_peak.exe"
$new = "target/release/examples/report_peak.exe"
& $old --check-format
& $new --check-format
& ./scripts/report-peak.ps1 -Label repeat -Baseline $old -Executable $new -Runs 20
```
