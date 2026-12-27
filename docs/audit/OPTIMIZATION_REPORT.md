# HexScope · Kết quả audit hiệu suất và chất lượng

Ngày 27-12-2026 · Windows 11 x64 · Git `main` từ `5304b1a` · trạng thái **INTERNAL TESTING**

## 1. Tóm tắt điều hành

Đã kiểm kê 133 đường dẫn tại mốc gốc và rà soát 102 file văn bản, trong đó có 70 file mã, fixture và tài nguyên kỹ thuật. Đã đối chiếu mã với tài liệu, schema, hai lockfile và cả 24 command. Chi tiết phạm vi trong [kế hoạch](AUDIT_PLAN.md). Không khởi tạo lại dự án, không đổi engine, không tăng giới hạn phân tích, không thêm kết nối mạng hay AI. Không commit hoặc đẩy Git.

Có **43 phát hiện có bằng chứng** gồm 15 P0, 15 P1, 13 P2. Đã xử lý bằng mã 41 mục, còn mở 2 P2. Các bản sửa P0/P1 có kiểm thử hoặc kiểm chứng ở lớp liên quan, mức độ xác minh từng nhánh được ghi riêng. Không coi đây là chứng nhận mọi môi trường.

Bản cuối đã qua 48 test Rust, 47 Vitest, 22 Playwright, các kiểm tra kiểu, lint, build frontend, build Tauri release và tạo NSIS. WebView2 chạy thành công với fixture, chọn đúng byte cuối của file 5 GiB + 1 và hoàn tất 100 vòng mở/đóng. Trung vị IPC trực tiếp 64 KiB giảm 3,60 → 3,10 ms. P95 Assembly từ 23,70 → 14,10 ms. RAM private idle còn 207,13 MiB. Độ trễ một số lệnh khi UI bận tăng, đặc biệt notes và inspect. Chi tiết [điều kiện đo](PERFORMANCE_BASELINE.md), [IPC](IPC_INVENTORY.md) và [hồi quy](REGRESSION_REPORT.md).

## 2. Phát hiện

[Bằng chứng và cách kiểm tra](AUDIT_FINDINGS.md) liên kết hồ sơ [R](RUST_REVIEW.md), [S](STORAGE_REVIEW.md) và [V](VIEWER_REVIEW.md). Mỗi dòng dưới đây tóm tắt một nguyên nhân ở lớp tương ứng.

| ID | Mức | Module | Vấn đề | Nguyên nhân | Trạng thái |
| --- | --- | --- | --- | --- | --- |
| R01 | P0 | IPC | Đọc hoặc xuất kết quả lỗi thời | Thiếu kiểm tra cả hai nguồn | Đã sửa |
| R02 | P0 | State | Mở nhầm workspace | Workspace đổi giữa tra khóa và đăng ký | Đã sửa |
| R03 | P0 | YARA | Nhập một phần, giữ scan cũ | Chưa gom commit và thu hồi theo loại | Đã sửa |
| R04 | P1 | Jobs | Job sau khi đóng, giữ handle | Khoảng trống giữa lookup và enqueue, giữ Arc | Đã sửa |
| R05 | P1 | Jobs | Vượt số worker đã cấu hình | Hủy logic và thay pool trước khi công việc rời worker | Đã sửa |
| R06 | P1 | Tauri | Handle thiếu tab | Mở lô hoặc phát sự kiện thất bại giữa chừng | Đã sửa |
| R07 | P1 | Tauri | Chờ khóa dài | Đọc file, compile và thao tác DB chung khóa | Đã sửa |
| R08 | P1 | File | Đọc nhầm phiên bản | Kiểm tra thay thế đường dẫn chưa đủ | Đã sửa |
| R09 | P1 | Core | Có thể panic khi đổi timestamp | Ngày vượt miền biểu diễn | Đã sửa |
| R10 | P2 | Core | Đọc và cấp phát lặp | Kiểm tra metadata thừa, tạo chuỗi trung gian | Đã sửa |
| R11 | P2 | Jobs | Giữ khóa khi hủy bảng lớn | Drop kết quả trong vùng khóa | Đã sửa |
| R12 | P2 | Export | Nhân bộ nhớ mỗi lần lưu | Không giới hạn số báo cáo đồng thời | Đã sửa |
| S01 | P0 | Shell | Đóng khi chưa lưu xong | Hủy cửa sổ cả khi lưu lỗi hoặc còn bản nháp | Đã sửa |
| S02 | P0 | Session | Ghi đè phiên chưa phục hồi | Chỉ giữ danh sách tab hiện hữu | Đã sửa |
| S03 | P0 | Workspace | Nhận file thuộc phiên cũ | Thiếu thứ tự khi chuyển phiên | Đã sửa |
| S04 | P0 | SQLite | Phiên đích hỏng vẫn được chọn | Commit trước xác minh dữ liệu | Đã sửa |
| S05 | P1 | Refresh | Mở lại tab đã đóng, mất focus | Không kiểm tra tab khi có kết quả | Đã sửa |
| S06 | P0 | Notes | Ghi nhầm tài liệu | Đích phụ thuộc tab và lựa chọn hiện tại | Đã sửa |
| S07 | P0 | Bookmarks | Sửa hoặc khôi phục sai bản | Thiếu điều kiện id, file và stamp | Đã sửa |
| S08 | P1 | Store | Nhận job cũ | Thiếu kiểm tra revision, file phụ | Đã sửa |
| S09 | P1 | Shell | Listener và kéo còn chạy | Đăng ký bất đồng bộ hoàn tất sau unmount | Đã sửa |
| S10 | P2 | SQLite | Ghi lặp và để lại một phần lô | Transaction theo từng tài liệu | Đã sửa |
| S11 | P2 | Store | Ghi settings và boot lặp | Thiếu debounce, tải lại trong vòng lặp | Đã sửa |
| V01 | P0 | Table | Sao chép nhầm dòng | Dùng vị trí sau lọc làm định danh | Đã sửa |
| V02 | P0 | Structure | Nhảy lệch hoặc mất vùng | Không quy đổi đủ độ dài byte và biên | Đã sửa |
| V03 | P0 | Inspector | Ghép giá trị và offset khác nhau | Thiếu khóa kết quả theo id và endian | Đã sửa |
| V04 | P0 | Diff | Hiện byte của cặp trước | Thiếu khóa theo hai file và base | Đã sửa |
| V05 | P1 | Hex | Tìm kiếm muộn đổi vị trí | Thiếu kiểm tra sau khi rời viewer | Đã sửa |
| V06 | P1 | Cache | Đọc trùng, xóa nhầm trang | Gộp promise vào LRU, thiếu giới hạn chờ | Đã sửa |
| V07 | P1 | Hex | Vẫn chọn sau khi mất focus | Thiếu pointercancel và blur | Đã sửa |
| V08 | P1 | Progress | Gửi hủy lặp, khó thấy timeout | Thiếu trạng thái chờ hủy | Đã sửa |
| V09 | P2 | Assembly | Dựng lại hàng và token | Props không ổn định, dò note tuyến tính | Đã sửa |
| V10 | P2 | Charts | Tải trang ẩn, vẽ lại histogram | Thiếu điều kiện nạp và lặp tra màu | Đã sửa |
| A01 | P0 | Report | Đích dở dang nếu lỗi ghi | Ghi vào tên đích ngay từ đầu | Đã sửa |
| A02 | P0 | Report | Bảng giới hạn thiếu cảnh báo | Bỏ cờ incomplete khi xuất CSV/TXT | Đã sửa |
| A03 | P1 | Report | Cấp phát quá mức trước khi từ chối | Xét giới hạn sau serialize | Đã sửa |
| A04 | P1 | Rules | UI nhầm bộ rule sau cập nhật | Picker có thể tồn tại qua nhiều mount | Đã sửa |
| A05 | P2 | Shell | Render theo thay đổi không liên quan | Đăng ký toàn tab và truyền lại từ cha | Đã sửa |
| A06 | P2 | Home | JS ban đầu lớn | Import tĩnh cả viewer và quản lý | Đã sửa |
| A07 | P2 | Giao diện | Độ tương phản và nhãn thiếu | System light dùng màu chữ của dark | Đã sửa |
| A08 | P2 | IPC | Boot và validate thừa | Mở lại mục đầu vẫn tải cả thư viện | Đã sửa |
| A09 | P2 | Desktop | Idle private vượt 180 MiB | Cây WebView2 còn khoảng 207 MiB, chưa tách chi phí từng thành phần | Còn mở |
| A10 | P2 | WebView2 | Đuôi độ trễ khi mở, đóng liên tục | Xử lý IPC trùng thời điểm dựng giao diện. Chưa tách chi phí từng lớp | Còn mở |

## 3. So sánh hiệu suất

Thay đổi tính bằng 100 × (trước − sau) / trước cho chỉ số càng nhỏ càng tốt. Số âm nghĩa là tăng chi phí. So sánh trong cùng chế độ build. Dùng median cho ba lần khởi động và idle. Không kiểm soát cache OS. Bản release đo idle và CDP dùng identifier riêng để bảo vệ dữ liệu người dùng. Hai thay đổi cuối về bỏ boot/validate khi mở tài liệu đã được đo lại trên debug native và có trong production. Khi đo Home release không mở tài liệu, gói thử nghiệm lúc đó chưa có hai thay đổi này. Kích thước cuối lấy từ build production.

| Chỉ số | Trước | Sau | Cải thiện | Mục tiêu | Nhận xét |
| --- | ---: | ---: | ---: | --- | --- |
| HWND lần đầu, release | 1091 ms | 1035 ms | 5,13% | <1.000 | Chưa đạt, mỗi bản một lần đầu |
| HWND median 3 lượt | 75 ms | 116 ms | -54,67% | <1.000 | Nhanh khi warm nhưng chậm hơn gốc |
| Quan sát Home, CDP | 675 ms | 560 ms | 17,04% | <1.500 | Đạt trong mẫu, có overhead tự động hóa |
| FCP, CDP | 644 ms | 537 ms | 16,61% | Tham khảo | Paint đầu tiên |
| Private idle, release | 212,01 MiB | 207,13 MiB | 2,30% | <180 | Chưa đạt |
| Tổng working set idle | 437,46 MiB | 434,78 MiB | 0,61% | Theo dõi | Có thể đếm trùng |
| Private cao nhất tại checkpoint debug | 574,44 MiB | 561,01 MiB | 2,34% | Theo dõi | Cùng kịch bản |
| Peak RAM liên tục của release | N/A | N/A | N/A | Theo dõi | Chỉ lấy mẫu rời rạc |
| Idle CPU chuẩn hóa | 0,01386 % | 0,01374 % | 0,88% | <0,5% | Đạt, chênh lệch rất nhỏ |
| IPC 64 KiB median | 3,60 ms | 3,10 ms | 13,89% | Giảm | 90 mẫu liền nhau |
| IPC 64 KiB P95 | 4,40 ms | 3,80 ms | 13,64% | Giảm | 90 mẫu liền nhau |
| Tổng request trong A–E | 1400  | 1301  | 7,07% | Giảm | Giảm số lần gọi |
| Overview qua recent median | 140,40 ms | 76,45 ms | 45,55% | Theo dõi | 100 lần mở lại |
| Hex 16 B trung bình | 8,49 ms | 8,52 ms | -0,33% | <16,67 | Đạt trong lượt này, chậm hơn gốc |
| Hex 16 B P95 | 10,60 ms | 11,20 ms | -5,66% | <25 | Đạt trong lượt này, chậm hơn gốc |
| Hex 8 B trung bình | 11,32 ms | 11,92 ms | -5,33% | <16,67 | Đạt trong lượt này, chậm hơn gốc |
| Hex 8 B P95 | 14,40 ms | 14,70 ms | -2,08% | <25 | Đạt trong lượt này, chậm hơn gốc |
| Hex 32 B trung bình | 12,97 ms | 13,08 ms | -0,84% | <16,67 | Đạt trong lượt này, chậm hơn gốc |
| Hex 32 B P95 | 19,40 ms | 19,30 ms | 0,52% | <25 | Đạt trong lượt này |
| Assembly trung bình | 14,12 ms | 10,93 ms | 22,60% | <16,67 | Đạt trong lượt này |
| Assembly P95 | 23,70 ms | 14,10 ms | 40,51% | <25 | Đạt trong lượt này |
| Split, pane Hex trung bình | 12,80 ms | 12,30 ms | 3,90% | <16,67 | Đạt trong lượt này |
| Split, pane Hex P95 | 16,80 ms | 15,40 ms | 8,33% | <25 | Đạt trong lượt này |
| Entry JavaScript | 496,87 kB | 362,40 kB | 27,06% | Giảm | Vite production |
| Entry gzip | 161,47 kB | 117,63 kB | 27,15% | Giảm | Dung lượng nén tham chiếu |
| Tổng file JS | 505,32 kB | 519,98 kB | -2,90% | Theo dõi | Tăng khi tính mọi chunk |
| CSS | 32,79 kB | 34,21 kB | -4,33% | Theo dõi | Tăng |
| Exe x64 | 37953536 B | 38034944 B | -0,21% | Theo dõi | Tăng |
| Installer NSIS | N/A | 8.742.130 B | N/A | Bundle được | Gốc lỗi khóa file |

Các lần đo release mới ghi HWND 1.035/113/116 ms, Home qua CDP 560/511/678 ms, FCP 537/491/632 ms, private 205,21/207,13/208,14 MiB, working set 432,00/435,67/434,78 MiB. CPU 0,01374/0,01389/0,00696%. Đây là hai bộ đo riêng cho idle và CDP. Trạng thái warm của profile WebView2 và cache có ảnh hưởng lớn. Mốc native window không đại diện thời gian sẵn sàng tương tác.

Trong A–E, tổng long task trên 50 ms giảm 245 → 234. Có 240 node con trong vùng cuộn Assembly so với 289 trước. Không giảm overscan hoặc cache để làm đẹp chỉ số. Probe 64 KiB tách riêng có P95 tốt hơn, nhưng số đo tất cả lệnh read, kể cả lúc tải và đổi màn hình, tăng P95 132,50 → 139,30 ms. Dữ liệu chẩn đoán không tách được riêng chi phí Rust, serialize và chờ event loop. Không suy diễn từ một cặp phiên chạy thành mức tăng tốc bảo đảm. Xem [bảng Core bốn lượt và throughput](PERFORMANCE_BASELINE.md).

## 4. Thay đổi mã

| File hoặc nhóm | Thay đổi | Lý do | Kiểm chứng |
| --- | --- | --- | --- |
| `crates/hexscope-core/src/{file,lib,jobs,modules}.rs` | Đánh dấu tài liệu mất hiệu lực, kiểm soát lượt chờ và thu hồi ngoài khóa, tái sử dụng đường đọc | Tránh giữ handle, dữ liệu cũ và panic timestamp | job_safety, lifecycle, core, state tests |
| `src-tauri/src/{state,commands,main,export}.rs` | Đồng bộ enqueue với close, dùng Weak cho nguồn còn chờ, kiểm tra đôi Diff, giới hạn export, tách kết nối rule | Tránh race và giữ mutex khi I/O dài | 7 test adapter, WebView2 |
| `storage.rs`, `yara.rs` | Đăng ký lô, xác minh phiên trước commit, ghi theo workspace và stamp, transaction collection chia sẻ compiled rules | Chống cập nhật một phần | storage_safety, persistence, rule batch |
| `report.rs`, Cargo manifests, Cargo.lock | Tempfile cùng thư mục, công bố không ghi đè, writer giới hạn, cảnh báo file thiếu | Chặn file dở và cấp phát dư | Test StorageFull, CSV, HTML, PDF |
| `src/stores/state.ts`, `Shell.tsx`, `Home.tsx`, `NoteEditor.tsx` | Tuần tự hóa đổi phiên, dọn listener muộn, pin ghi chú, debounce, thu hẹp subscription | Giữ dữ liệu qua lỗi async | Vitest và WebView2 A–E |
| `src/features/hex`, `src/components/Data.tsx`, `src/lib/rowRange.ts` | LRU tách in-flight, hàng theo định danh, range BigInt, hủy theo job | Đúng selection và giảm đọc trùng | 5 GiB thật và test response ngắn, eviction |
| `Inspection.tsx`, `Charts.tsx`, `Overview.tsx`, `StructureTree.tsx`, `Diff.tsx` | Tách render hàng, dùng lại màu và histogram, bảo vệ cặp nguồn | Giảm công việc lặp và dữ liệu cũ | 20 test viewer và probe cuộn |
| `src/main.tsx`, `Manage.tsx`, `src/lib/{ipc,i18n}.ts`, CSS | Lazy import, tách hủy import rule, cảnh báo báo cáo, token tương phản và nhãn | Tải đầu, lỗi và khả năng đọc | Build, Manage.test, Playwright |
| `scripts/`, `examples/audit.rs` và test | Đo cây process, IPC, render, throughput, phục hồi lỗi | Lặp được và tách chế độ đo | Scripts thực chạy, kết quả trong thư mục này |

Giữ hai package Cargo. Không đổi profile release. JavaScript gồm 13 chunk, 12 file WOFF2 chiếm 303.056 byte. Một số chunk nhỏ phát sinh do Vite tách các icon dùng chung. Không bỏ subset ngôn ngữ hay font TTF cho PDF. Tổng JS và CSS tăng dù Home tải ít mã hơn.

## 5. Kiểm thử và build

| Bộ kiểm tra | Trước | Sau | Trạng thái |
| --- | ---: | ---: | --- |
| fmt, check, Clippy -D warnings, cargo build workspace | Đạt | Đạt | Windows MSVC |
| Cargo test workspace | 26 | 48 | Đạt |
| pnpm lint, typecheck, build | Đạt | Đạt | Production assets |
| Vitest | 10 | 47 | Đạt |
| Playwright | 7 | 22 | Đạt, DPI mô phỏng |
| Debug WebView2 A–E | Đạt | Đạt | Đủ hai bản và lượt trung gian |
| Smoke WebView2 đóng gói với identifier thử nghiệm | 3/3 | 3/3 | Home, About, Settings, giấy phép |
| Tauri release + NSIS | Exe chạy, bundle lỗi OS 32 | Mã thoát 0 | Production 157,25 s, cache build đã có |

Cấu hình thử nghiệm sau sửa mất 200,36 s để build và bundle. Lần đầu chạy Tauri cho mốc gốc mất 174,05 s rồi báo lỗi khóa file sau khi chạy makensis. Không so sánh tốc độ build giữa lần thất bại, build lại và build với cache. Production đã chạy `pnpm tauri build` với CARGO_TARGET_DIR riêng, identifier gốc `app.hexscope.desktop`. Xác thực MZ/PE, version 0.1.0 và SHA-256 khớp giữa nguồn build và bản giao. Trình nạp NSIS có PE machine i386, ứng dụng có PE machine AMD64.

| File trong `target/audit-release` | SHA-256 |
| --- | --- |
| `hexscope.exe` | `DAC1EBBAAC22DF9EFEDFD0B78B1FE766C4295B255A6E25399B873287A519B3E0` |
| `bundle/nsis/HexScope_0.1.0_x64-setup.exe` | `274CA14101519672AAEC57A4317A945128675EEE1BE1721FADCDEEF4E0F99C52` |

## 6. Giới hạn còn lại

- A09 và A10 cần profile sâu hơn. Chưa đo peak liên tục hoặc bộ nhớ theo từng allocator. Chưa có kết quả startup cold sau reboot. Hex 8/16 B có một số mốc chậm hơn dù nằm trong mục tiêu của lượt đo.
- Kiểm tra Windows theo kích thước, ngày tạo và ngày sửa có thể bỏ sót thay đổi cố tình giữ nguyên mọi thuộc tính. Không tự động hash toàn bộ mỗi lần hiển thị. SQLite có thể phải chờ writer khi nhập nhiều collection. Một lệnh engine YARA đang chạy có thể cần chờ điểm kiểm tra timeout để dừng.
- Bản đầy đủ còn tạo Value và phần văn bản trung gian, giới hạn 32 MiB chỉ áp dụng cho đầu ra báo cáo. Các giới hạn engine và số kết quả không đổi.
- Chromium 125% và 150% không thay thế thử nghiệm DPI Windows. Chưa xác minh ACL từ chối thật, volume đầy thật, kéo thả qua Explorer, cài/gỡ, nâng cấp installer hay nền tảng khác. Không dùng database thật cho kiểm thử. Không tuyên bố đã ký số hoặc phát hành.

## 7. Mức sẵn sàng phát hành

**INTERNAL TESTING**. Kiểm thử tự động và bundle đã qua. Chưa có đủ bằng chứng để gọi là Public Beta do RAM vượt mục tiêu, độ trễ hỗn hợp và thiếu ma trận cài đặt, khôi phục dữ liệu và DPI native. Không còn finding P0/P1 đã xác nhận mà chưa có thay đổi xử lý trong đợt này.

## 8. Việc cần làm tiếp

1. Đo phân bổ private bytes theo tiến trình và thời gian từng chặng IPC khi mở, đóng và đổi file. Lặp nhiều phiên độc lập trên máy không chạy build, lưu trace cục bộ không chứa byte hoặc đường dẫn riêng.
2. Kiểm tra cài mới, nâng cấp và gỡ trên VM Windows sạch với bản sao SQLite thử nghiệm. Thử DPI 125/150%, kéo thả từ Explorer, quyền từ chối và volume nhỏ có kiểm soát.
3. Thử phiên sử dụng dài hơn với nhiều file có cấu trúc lớn. Xác minh giải phóng sau GC và sau khi dừng worker trước khi thay đổi cache hoặc profile.
