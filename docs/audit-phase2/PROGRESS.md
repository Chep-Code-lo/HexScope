# Nhật ký audit hiệu năng đợt 2

Cập nhật 27-12-2026, 23:03 giờ máy thử. `main` tại `9ce0a9bb05b53fadef35fcaaef162fdf3f5f9ea5` trùng `origin/main` ở thời điểm kiểm tra. Cây sạch ở đầu đợt. Giữ nguyên thay đổi chưa commit khi tiếp tục phiên. Không sửa `docs/audit/` hoặc lockfile, không commit, không push.

**Phase hiện tại — 12.** Đã tổng hợp [báo cáo cuối](FINAL_REPORT.md). Trạng thái **INTERNAL TESTING**. Các phép thử Windows còn thiếu và hai mục tiêu A09, A10 vẫn mở. Không cần đo lại những phần đã xác minh khi mã và môi trường không đổi.

| Phase | Tiến độ và bằng chứng |
|---|---|
| 0 | Đã đọc và đối chiếu tài liệu, source, manifest, lockfile, scripts, 43 finding và 117 test cũ tại [BASELINE](BASELINE.md). |
| 1 | [M01 và M02](MEMORY_PROFILING.md) đo cây tiến trình release hơn 5 phút mỗi lượt. Private 205,38 MiB → 202,10 và 207,39 MiB. GPU 114,82 MiB ở lượt cuối. CPU idle 0,03472%. A09 chưa đạt. |
| 2–4 | [IPC01–07](IPC_PROFILING.md) ghép invoke với worker, SQL, render qua ID. [DB](DATABASE_PROFILING.md) xác nhận chờ mutex P95 0,9 µs khi đọc notes mixed. Recent từ 5 xuống 1 SELECT. Chặn kết quả Inspector muộn và đọc trùng, giảm DOM tạm và render không cần thiết. A10 vẫn mở. |
| 5 | [J01, J02](JOBS.md) đã sửa hủy output lớn dưới khóa và Failed giả khi dọn cache. 294 poll, 0 poll muộn. Không thay nhịp 160 ms. |
| 6 | Đối chiếu chunk ban đầu, font, màn hình ẩn, license và startup. JS entry 363,68 kB, gzip 118,08 kB. Không thay cờ bảo vệ, giới hạn hay cấu hình GPU. |
| 7 | [Xuất báo cáo](REPORT_MEMORY.md) dùng chung snapshot và ghi dần JSON, HTML, CSV, TXT qua file tạm. Peak WS trung vị dữ liệu lớn giảm 52,42%, 56,14% và 25,30% ở JSON, HTML và CSV. PDF còn dùng bộ nhớ trung gian. |
| 8 | 3 phiên A–E đầy đủ trước, 4 sau và 1 lượt quick trước. Cặp cuối chạy B trước A khi không còn build và Sandbox, inspect P95 136,4 → 99,6 ms, notes 173,7 → 104,2 ms. Kết quả khác dao động. Báo cáo giữ cả lượt xấu. |
| 9 | [Vòng đời](RESOURCE_LIFECYCLE.md) M03–M07, 601 và 600 chu kỳ trong hai lượt ít nhất 15 phút. Thêm 4 lượt 200 chu kỳ có/không kết nối CDP. Store và trang về 0, renderer tăng trong tải dài. Chưa chứng minh leak. |
| 10 | [Windows](RELEASE_VERIFICATION.md) 14 ảnh WebView2 96 DPI, sửa tràn 2 px. Hai Windows Sandbox ngoại tuyến xác minh cài sạch, thay bản dựng cùng version, restart, gỡ, giữ DB, cài lại. Không còn máy ảo thử đang chạy. |
| 11 | [Hồi quy](REGRESSION_REPORT.md) Rust 59, Vitest 55, Playwright 22, profiler 5 đạt. fmt, check, Clippy, lint, typecheck, build và desktop dev đạt. `pnpm tauri build` mã 0 trong 173,03 s. Đã xác minh hash, PE, NSIS, UI offline và giấy phép. |
| 12 | Đã tổng hợp [FINAL_REPORT](FINAL_REPORT.md), kiểm tra liên kết, checksum và trạng thái Git. Không công bố release. |

## Mã và hiện vật

- Rust ở `crates/hexscope-core/src/{jobs,storage,storage/profiling,report,pdf}.rs` và `src-tauri/src/{commands,main,timing,export}.rs`. Benchmark trong `crates/hexscope-core/examples/{profile_database,profile_cancel,report_peak}.rs`. Test `tests/{job_safety,database_profile}.rs` của crate cùng test nội bộ.
- Giao diện ở `src/main.tsx`, `src/components/Shell.tsx`, `src/stores/state.ts`, `src/lib/ipc.ts`, `src/features/hex/{Hex.tsx,hex.css}`, `src/styles.css`, `src/features/viewers.test.tsx` và `src/stores/state.test.ts`. Hợp đồng ở [IPC](../IPC.md).
- Công cụ ở `scripts/profile-*`, `summarize-*`, `join-lifecycle.mjs`, `verify-release.mjs`, `verify-installer.ps1`, `sandbox-guest.ps1`, `report-peak.ps1`, `BenchmarkWindow.cs` và `ProcessSnapshot.cs`. Tất cả log thử ở `.local/phase2`, A–E ở `.local/audit/phase2-*-native.json`. Không đưa hồ sơ trình duyệt, DB hoặc thư mục kết quả vào Git.
- Gói production trong `target/phase2-release` gồm `hexscope.exe`, `bundle/nsis/HexScope_0.1.0_x64-setup.exe` và `SHA256SUMS.txt`. Máy chủ chỉ chạy bản thử tách profile. Bản production được cài và chạy trong Sandbox.

## Phần còn mở và bước có thể chạy tiếp

1. **A09 và renderer**. Đối chứng dài trên release riêng không gắn debugger, dùng UI Automation hoặc Windows Performance Recorder trong máy thử, theo dõi private và chuỗi tham chiếu sau nhiều lần nghỉ. Không hạ giới hạn engine. Xem `node scripts/join-lifecycle.mjs .local/phase2/M03-M07-after` để đọc lại marker đã có.
2. **A10**. `node scripts/audit-summary.mjs phase2-reverse-A phase2-reverse-B` để đối chiếu dữ liệu đã thu. Nếu thay đổi cách lập lịch, chạy lại đúng nhóm `node scripts/profile-ipc.mjs <nhãn-mới> --bundled` và `node scripts/summarize-ipc.mjs <nhãn-mới>`. Bản này vẫn dùng Rust debug. Cần đo transport riêng trên host release trong máy kiểm soát tải.
3. **Windows**. `node scripts/verify-release.mjs --production --static` chỉ đọc gói. Cần máy thử user tiêu chuẩn, phiên bản cũ khác 0.1.0 và các mức DPI chưa có. Dùng [checklist riêng](RELEASE_VERIFICATION.md) khi có môi trường phù hợp, ưu tiên 1920×1200 ở 125%. Không thay đổi DPI hệ thống hay chạy installer trên hồ sơ thật.
