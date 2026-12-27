# Kiểm thử hồi quy Windows x64

Ngày 27-12-2026. Tất cả test dùng dữ liệu do dự án tạo, snapshot mã nguồn hoặc file tạm. Không dùng malware, không thực thi đầu vào phân tích. Bộ test ứng dụng tự khởi chạy chính host HexScope với profile kiểm thử, không đóng tiến trình desktop ban đầu.

## Kết quả cuối

| Lệnh | Gốc | Sau sửa | Kết quả |
| --- | --- | --- | --- |
| `cargo fmt --all -- --check` | 0 | 0 | Đạt |
| `cargo check --workspace` | 0 | 0 | Đạt |
| `cargo clippy --workspace --all-targets -- -D warnings` | 0 | 0 | Đạt |
| `cargo test --workspace` | 26 | 48 | Đạt, gồm job, SQLite, long path Unicode, lỗi I/O, lỗi ghi báo cáo |
| `cargo build --workspace` | 0 | 0 | Debug native |
| `pnpm lint` và `pnpm typecheck` | 0 | 0 | Đạt |
| `pnpm test` | 10 | 47 | Đạt, 8 tệp |
| `pnpm build` | 0 | 0 | Đạt, kiểm tra TypeScript trước Vite |
| `pnpm e2e` | 7 | 22 | Đạt, Chromium |
| `node scripts/native-check.mjs` với Vite chạy | N/A trong lần audit gốc | 0 | WebView2 debug, 19 ảnh chụp và không có lỗi ghi nhận |
| `node scripts/release-check.mjs` | 3/3 | 3/3 | Tài nguyên đóng gói, không cần Vite, profile cách ly |
| `node scripts/audit-summary.mjs before-paired optimized` | Cùng harness | 0 | Đối chiếu viewport, số mẫu, hủy và trạng thái sau khi đóng |

Các dòng ghi 0 biểu thị mã thoát. Không cộng các lượt chạy lại hoặc các probe vào số test. Khi phát triển, Clippy từng bắt một clone trong test SQLite. Đã sửa thành tham chiếu. Hai ca Playwright đầu bị timeout tại Settings trong khi source đang cập nhật. Test khởi động nay đợi Home hiện trước khi gửi phím. Chạy lại cả bộ trên cây mã ổn định đạt 22/22. Tên truy cập mới của nút phân trang Next khiến selector chung trong smoke test khớp cả nút chuyển vùng Diff. Đã giới hạn selector vào thanh công cụ Diff và chạy lại hết kịch bản. Không sửa giá trị mong đợi để bỏ qua lỗi.

## Vòng đời A–E

Debug WebView2 1.360 × 850, devicePixelRatio 1, Vite local, profiling qua CDP. Trình điều khiển hoàn tất 3 lượt độc lập gồm gốc, trung gian và bản tối ưu. Đợi 1,5 giây tại các mốc settled. Test tạm dừng luồng tự động hóa lúc lấy mẫu, không gắn cờ GC cưỡng bức. Bảng hiển thị private MiB của hai bản. Các cột khác là của bản tối ưu. WS là tổng working set MiB. H là tất cả handle của cây tiến trình, không phải số handle file. T/J/P/S lần lượt là tab, job tồn tại ở store, trang cache đã giải quyết và lựa chọn. DOM là số phần tử hiện hữu. Listener là JSEventListeners do CDP báo. Long task là số lần tích lũy trên 50 ms.

| Mốc | Private gốc | Private mới | WS mới | Process / luồng / H | T / J / P / S | DOM / listener | Long task |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| open | 285.50 | 281.27 | 527.18 | 8 / 195 / 3127 | 12 / 0 / 2 / 0 | 1945 / 1474 | 1 |
| split | 476.73 | 474.36 | 727.48 | 8 / 203 / 3156 | 12 / 1 / 2 / 1 | 1957 / 790 | 12 |
| closed | 490.84 | 482.91 | 740.45 | 8 / 204 / 3251 | 0 / 0 / 0 / 0 | 682 / 1168 | 12 |
| A25 | 513.88 | 510.06 | 780.61 | 8 / 202 / 3333 | 0 / 0 / 0 / 0 | 682 / 271 | 49 |
| A50 | 534.24 | 509.95 | 779.62 | 8 / 202 / 3337 | 0 / 0 / 0 / 0 | 682 / 1470 | 83 |
| A75 | 533.82 | 516.41 | 784.52 | 8 / 202 / 3334 | 0 / 0 / 0 / 0 | 682 / 661 | 116 |
| A100 | 518.99 | 502.27 | 768.75 | 8 / 198 / 3312 | 0 / 0 / 0 / 0 | 682 / 1756 | 152 |
| Asettled | 517.42 | 499.68 | 766.46 | 8 / 198 / 3316 | 0 / 0 / 0 / 0 | 682 / 1756 | 152 |
| B10 | 517.62 | 500.05 | 765.37 | 8 / 198 / 3332 | 10 / 0 / 0 / 0 | 598 / 354 | 153 |
| Bsettled | 515.82 | 505.61 | 770.51 | 8 / 198 / 3316 | 0 / 0 / 0 / 0 | 682 / 557 | 153 |
| Csettled | 515.72 | 504.45 | 770.61 | 8 / 198 / 3316 | 0 / 0 / 0 / 0 | 682 / 2213 | 153 |
| Dsettled | 512.36 | 497.65 | 764.97 | 8 / 199 / 3322 | 0 / 0 / 0 / 0 | 682 / 2351 | 153 |
| E150 | 574.44 | 561.01 | 828.22 | 8 / 198 / 3327 | 1 / 0 / 128 / 1 | 529 / 342 | 234 |
| Esettled | 569.95 | 557.27 | 823.09 | 8 / 198 / 3320 | 0 / 0 / 0 / 0 | 682 / 439 | 234 |

- **A** mở cùng file Unicode, đợi hai frame Overview, mở Hex và đợi có hàng rồi đóng, lặp 100 lần. Sau mỗi 25 vòng, cache và selection đều bằng 0. Private có biến động, không tăng đơn điệu. Median mở qua recent và quan sát sau hai frame 140,40 → 76,45 ms, P95 181,10 → 122,50 ms. Đây là đường đã nóng của file nhỏ, gồm cả IPC và lịch React.
- **B** mở 10 file, có file rỗng và một byte, chuyển tab 50 lần rồi đóng hết. **C** đổi theme, thay chiều rộng sidebar, qua Settings và About 24 vòng. Ghi settings 24 → 1 trong burst này, có test flush riêng khi lưu.
- **D** mười lượt bắt đầu hash file lớn rồi gửi cancel và đợi phản hồi Cancelled trước khi đóng. Test Rust độc lập kiểm tra đóng khi job đang chờ và đang chạy, dùng Weak để xác nhận handle được giải phóng. Không suy diễn từ số job của frontend.
- **E** file tạm 5 GiB + 1, 150 lần đổi vùng cách nhau 32 MiB, xác nhận A5 tại 5.368.709.120 ở cả 8/16/32 byte mỗi hàng. LRU đạt 128 trang, về 0 khi đóng. Private sau đóng còn 557,27 MiB trong cây debug có CDP, cao hơn mốc ngay sau D. Số phần tử DOM hiện hữu quay về 682, không có bằng chứng đủ để kết luận hết leak hoặc có leak. Phải phân biệt bộ cấp phát, vùng dùng chung, GC WebView2 và các tham chiếu còn sống. Không coi đỉnh lấy mẫu rời rạc là peak tuyệt đối.

## Cuộn tổng hợp

Đơn vị ms, mean / P95 của 270 frame mỗi ô, không ép máy chạy 60 Hz. Lượt trung gian có thay đổi viewer và xác minh ngay sau mỗi lần mở. Bản cuối giảm thêm lượt đọc recent và xác minh trùng. Mỗi nhãn là một lượt chạy ứng dụng nên phải tính tới sai khác do lịch máy và tần số màn hình.

| Vùng | Gốc | Trung gian | Cuối | P95 từng lượt cuối | Node con trong vùng cuộn |
| --- | ---: | ---: | ---: | ---: | ---: |
| hex16 | 8.49 / 10.60 | 10.78 / 16.10 | 8.52 / 11.20 | 9.0 · 9.0 · 12.7 | 1420 → 1420 |
| hex8 | 11.32 / 14.40 | 12.10 / 15.30 | 11.92 / 14.70 | 15.6 · 14.0 · 13.3 | 772 → 772 |
| hex32 | 12.97 / 19.40 | 12.77 / 17.50 | 13.08 / 19.30 | 19.8 · 15.9 · 23.8 | 2649 → 2649 |
| asm | 14.12 / 23.70 | 11.25 / 14.30 | 10.93 / 14.10 | 15.2 · 14.5 · 11.8 | 289 → 240 |
| split | 12.80 / 16.80 | 12.08 / 15.00 | 12.30 / 15.40 | 14.6 · 14.7 · 17.9 | 1245 → 1245 |

Số lần gọi hàm component được đếm trong harness, không phải số commit hay thời gian CPU. Sidebar 933 → 509, Tabs 974 → 736, Inspector 1.100 → 704, Overview 436 → 408. App 682 → 693, Shell 933 → 944, Hex 1.760 → 1.787, Table 281 → 281. Không có cơ sở nói mọi component đều render ít hơn. Test riêng với getter xác nhận hàng còn trong viewport không phải đọc lại operands sau khi cuộn. Xem [VIEWER_REVIEW.md](VIEWER_REVIEW.md).

## Tương tác thực

- WebView2 debug đi qua Home, Overview, Hex, Go to, Header tree, Sections, Assembly, Split, Binary Map, Rule Manager, hash, scan, Strings, Entropy, Diff, bookmark, đổi và khôi phục workspace, Settings, About. Kiểm tra giấy phép offline. Lần chạy riêng qua phím End tới A5 mất 33,29 ms. IPC 30 mẫu của script cũ đạt median 5,10 và P95 7,60 ms, khác với bài 90 mẫu ở [báo cáo](OPTIMIZATION_REPORT.md).
- Đã xem ảnh từ phiên test gồm các viewer, Settings, About, Diff và cuối file. Ảnh cục bộ ở `.local/native`, `.local/browser`, `.local/release`. Không đưa đường dẫn riêng của file đã mở vào báo cáo chia sẻ.
- Chromium chạy Home, bảng lệnh, giao diện tiếng Việt, chuyển theme và kiểm tra chiều rộng ở 1280×720, 1366×768, 1536×864, 1920×1080, 1920×1200 và 2560×1440. Mỗi kích thước có 100%, 125%, 150% theo viewport CSS chia hệ số và deviceScaleFactor tương ứng. Giữ thêm 900×600 và 1093×614. Đây là mô phỏng Chromium. Chưa đổi scaling của Windows hay thử nhiều màn hình DPI thật. Test bổ sung xác nhận màu chữ system light và phím tắt khi đang gõ trong dialog.
- Lỗi thiếu dung lượng được mô phỏng bằng StorageFull sau ghi dở. Windows kiểm tra file đang bị mở độc quyền (os error 32), không đồng nghĩa từ chối ACL. Kiểm thử mở lại tên dài, Unicode, file chỉ đọc, file bị chuyển/xóa và thay đổi file Diff. Không thay ACL hệ thống, không làm đầy ổ thật. Dialog lưu/ghi, thao tác thả từ Explorer và đóng Windows khi đang ghi lỗi chưa có thử nghiệm end-to-end bằng chuột. Có test riêng framework cho event và lỗi ghi. Không cài/gỡ trên máy của người dùng.
