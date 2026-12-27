# Điểm xuất phát và quy trình đo

Ngày 27-12-2026. `main` tại `9ce0a9bb05b53fadef35fcaaef162fdf3f5f9ea5` trùng `origin/main`, worktree sạch trước khi sửa. Các số ở cột đầu lấy từ đợt trước. Đã đối chiếu tài liệu trong `docs/audit`, lịch sử chạy các suite, source và lệnh build. Báo cáo cũ có 43 finding gồm 15 P0, 15 P1 và 13 P2. Có 41 bản sửa và hai P2 còn mở A09/A10. 48 Rust + 47 Vitest + 22 Playwright bằng 117 test trong log cũ. Đã có EXE và gói NSIS. Không xem các log này là kết quả chạy lại.

## Máy và điều kiện

- Windows 11 Pro x64, build 26300. CPU Intel Core Ultra 5 125H, 18 luồng logic. Windows báo 33.039.448 KiB RAM khả dụng cho OS, ổ Kioxia NVMe. Màn hình chính 1920×1080 ở 96 DPI, Intel Arc Pro. WebView2 159.0.4402.72.
- Rust/Cargo 1.100.1 MSVC, Node 24.13.0, pnpm 12.29.0, Vite 7.3.8. Giữ nguyên lockfile, profile release và dependency. Đã rà soát entry point, store, IPC, commands, jobs, file, storage, export, report, PDF, manifest và cấu hình Tauri. Không có thư mục `benchmarks/`, dùng `scripts/` và `crates/hexscope-core/examples/`.
- Mã trước sửa được lưu bằng Git archive tại `.local/phase2/before`. Thư mục `.local` bị Git bỏ qua. Host đo chỉ dùng hồ sơ thử. Không dùng database ứng dụng thật, không cài installer trên máy chủ, không tải mẫu ngoài.
- Các phép đo chạy trên máy phát triển có tải nền, gồm build, phiên vòng đời song song và kiểm thử khác. Cây tiến trình được tách theo PID, tải CPU và GPU vẫn chia sẻ. Không xóa cache hệ điều hành, không ép GC. Tiến trình mới với profile WebView riêng không tương đương cold boot Windows. Chênh lệch nhỏ không đủ để kết luận cải thiện ổn định.

| Chỉ số | Audit 1 | Đo lại trước sửa | Điều kiện |
|---|---:|---:|---|
| Private idle, MiB | 207,13 | 205,38 | Release cách ly, median sau 30 s |
| Working set cộng, MiB | 434,78 | 440,66 | Có thể đếm trùng trang dùng chung |
| CPU idle chuẩn hóa | 0,01374% | 0,00568% | Trung bình có trọng số, 18 luồng |
| 64 KiB P50 / P95, ms | 3,10 / 3,80 | 4,20 / 4,70 | Debug WebView2 A–E, 5 warm-up, 90 mẫu |
| inspect P95, ms | 161,50 | 143,20 | 260 invoke thật thuộc A–E |
| notes P95, ms | 186,10 | 200,70 | 133 invoke thật thuộc A–E |
| Hex 16 / 8 / 32 P95, ms | 11,20 / 14,70 / N/A | 15,50 / 14,90 / 17,70 | Lượt dài đầu, 3 × 90 frame |
| Assembly / split P95, ms | 14,10 / N/A | 12,30 / 16,20 | Cuộn tổng hợp trong cửa sổ 1360×850 |

## Kiểm soát so sánh

1. M01/M02 sử dụng bản release có identifier thử `app.hexscope.audit` đã đóng gói ở đợt trước. Đây là đối chứng Home gần nhất, không phải bản build lại từ SHA hiện tại. Các thay đổi cuối audit 1 ở bước mở và tái kích hoạt tài liệu không được gọi khi Home trống. Xem [mã băm và các mốc theo PID](MEMORY_PROFILING.md).
2. A–E dùng `scripts/audit-native.mjs` cùng debug WebView2 và PE là bản sao cố định của chính chương trình tại mốc đầu. Chỉ đọc PE. Các mẫu khác gồm file rỗng, 1 byte, Unicode, nhiều tab và sparse 5 GiB. Dùng `HEXSCOPE_AUDIT_ROOT` để thay source/host, giữ `HEXSCOPE_AUDIT_FIXTURE` trỏ cùng PE. Chạy đủ A–E và lặp lại cuộn bằng `--quick`. Lấy P95 nearest-rank trên từng tập frame, không lấy trung bình các P95.
3. IPC01–07 dùng driver riêng có correlation ID, cả hai frontend dùng cùng lớp đo Rust debug. Có cặp chạy riêng với React production qua `--bundled`. Không gộp với A–E hoặc gọi đó là latency của EXE release. Chi tiết trong [IPC_PROFILING.md](IPC_PROFILING.md).
4. Cặp đo SQLite và báo cáo dùng executable Rust release tách biệt với WebView2. Xem [database](DATABASE_PROFILING.md) và [xuất báo cáo](REPORT_MEMORY.md). Peak working set của exporter khác private commit của cây ứng dụng.
5. Mỗi nhãn benchmark cần mới. Các số đo thô, ảnh và log ở `.local/phase2`, kết quả A–E tại `.local/audit/phase2-*-native.json`. Không đưa hồ sơ trình duyệt vào Git. Tên nhãn và lệnh trong tài liệu đủ để tạo lại fixture. Không dùng số tham chiếu cũ để tính phần trăm thay đổi của lần này.
