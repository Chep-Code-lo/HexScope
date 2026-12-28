# HexScope · nhật ký triển khai

**Ứng viên thử nghiệm 0.1.0 trên Windows x64. Chưa xác nhận toàn bộ tiêu chí nghiệm thu.** Workspace ban đầu trống. Đã khởi tạo Git cục bộ. Không đẩy lên dịch vụ bên ngoài.

## Hướng Red Team (28-12-2026)

Đã phá toàn bộ rào cản bảo mật và nới giới hạn theo yêu cầu redteam: renderer cấp đường dẫn tự do; đọc/ghi/patch/truncate/copy/remove/list/stat qua `rt_*`; thực thi file qua `rt_exec`/`rt_run_sample`; nạp DLL qua `rt_load_dll`; danh sách và kill tiến trình; HTTP/upload qua WinHTTP với tùy chọn bỏ kiểm tra TLS; WinVerifyTrust online có revocation; YARA `include` và module mở rộng; capabilities/CSP mở, thêm `tauri-plugin-fs`; bỏ/nới giới hạn kích thước, page, job, doc, options, entropy, disasm, header/import/export/resource, bookmark, recent, session, preferences, report và PDF. UI có màn hình [Red Team](src/features/RedTeam.tsx) và badge trạng thái. Kiểm thử mới ở `crates/hexscope-core/tests/redteam.rs` (6 test) cùng bộ kiểm thử cũ đã được cập nhật theo hành vi mới.

### Ảnh và hướng dẫn sử dụng (28-12-2026)

Đã chụp 16 ảnh thật từ WebView2 debug bằng `scripts/redteam-shots.mjs` cùng listener HTTP tạm `scripts/redteam-listener.mjs` trên cổng 80: `docs/screenshots/redteam/` gồm home, redteam-overview, stat-range, write-patch, truncate, delete, copy, exec, loaddll, processes, http, upload, yara (include thật với hai rule khớp), open, settings, about. `messages.json` rỗng, không lỗi JS. Đã soạn `docs/REDTEAM_GUIDE.md` (tiếng Việt, có mục lục, ảnh nhúng, ví dụ từng nút, bảng IPC, danh sách giới hạn đã bỏ, cách chụp lại) và thêm ảnh + liên kết vào `README.md`. Bộ xử lý offset nay chấp nhận cả thập phân và hex (`0x…`), có test ở `crates/hexscope-core/tests/core.rs`; báo cáo thêm định dạng `markdown`/`md` có test. Kiểm tra cuối: `cargo fmt --all -- --check`, `cargo clippy --workspace --all-targets -- -D warnings`, `cargo test --workspace`, `pnpm lint`, `pnpm typecheck`, `pnpm test`, `pnpm build` đều đạt.

| Mốc | Đã triển khai và kiểm tra | Phần cần tiếp tục |
| --- | --- | --- |
| 0 | Cargo workspace, Tauri 2, React 19, Vite 7, Tailwind 4, font cục bộ, pnpm, ESLint, Vitest | CI đa hệ điều hành |
| 1 | Shell, giao diện sáng/tối/theo hệ thống, nhóm điều hướng, tab, kéo panel, palette, Việt/Anh | Rà soát thuật ngữ và trình đọc màn hình |
| 2 | Document và Source, IPC nhị phân, SQLite, Rayon, trạng thái và hủy job | Đo thêm khi liên tục mở đóng nhiều tài liệu |
| 3 | Hex 8/16/32, trang 64 KiB, phân đoạn, tìm kiếm qua biên, Inspector, bookmark. Test đọc đúng byte tại 5 GiB trong Rust và WebView2 | Đo FPS khi tương tác thật, tối ưu chọn bằng kéo |
| 4 | object 0.41, PE/ELF, các trường chính, section và symbol. Đã chạy với PE32+ tự biên dịch, PE32 tổng hợp, ELF32 big-endian, ELF64, Mach-O x86-64 tối thiểu và file hỏng | Thêm file đầy đủ cho từng kiến trúc, hoàn thiện diễn giải từng trường |
| 5 | Bốn hash trong một lượt, bốn encoding, histogram, entropy, lớp bản đồ, zoom | Đã kiểm tra zero padding PE. Cần mở rộng phân loại ngoài PE và hiển thị vùng chồng lấn |
| 6 | Capstone, chọn kiến trúc, Intel/AT&T, chia vùng xem, phân trang theo ranh giới lệnh, dữ liệu học | Capstone cung cấp loại toán hạng và tên thanh ghi tường minh. Cần mở rộng từ điển lệnh |
| 7 | YARA-X, SQLite, quản lý bộ quy tắc và từng quy tắc, biên dịch có kiểm tra, scan có timeout. Test include, trùng tên, rule lỗi và phục hồi cache | Đo bộ rule lớn, xem giới hạn hủy trong YARA.md |
| 8 | Resource PE, WinVerifyTrust offline, diff theo offset có dải và phần dư. Đã test file không ký và so sánh byte | Chữ ký có timestamp, preview icon chuyên sâu |
| 9 | Session, workspace, recent, cài đặt, bookmark/ghi chú và vị trí. Test khởi tạo lại DB | Thử nghiệm tương tác đổi tên, xóa, thay thế nội dung trong lúc chạy |
| 10 | Registry trait Rust, khởi tạo tĩnh các provider, dispatcher thực, không tải DLL plugin | Bổ sung provider ngoài nhóm phân tích theo nhu cầu |
| 11 | Báo cáo JSON, CSV, HTML, TXT chuỗi, PDF kèm font OFL. Render PDF bằng Poppler và kiểm tra tiếng Việt | Tăng bao phủ các bảng dài và ký tự ngoài font |
| 12 | Đã đo release 1–5120 MiB, idle, IPC, cuộn và bộ nhớ khi mở bốn tab debug. Xem PERFORMANCE.md | Bộ nhớ vượt mục tiêu, cần đo lại trên nhiều máy |
| 13 | Playwright trên sáu kích thước và WebView2 thật. Đã sửa Float64 quá dài, favicon, watcher của Vite và vùng cuộn | Kiểm tra trực tiếp DPI 125/150%, thao tác native picker và kéo thả bằng tay |
| 14 | Build release và NSIS x64 thành công. Đã mở Home, About, giấy phép và Settings của bản đóng gói khi Vite đã tắt | Chưa cài installer trên máy sạch, chưa ký phát hành |

## Trạng thái kiểm tra ngày 27-12-2026

**Đang ở mốc 14, xác minh bản thử nghiệm.** Không đánh dấu toàn bộ phạm vi đã nghiệm thu. Chi tiết đo riêng debug và release trong [PERFORMANCE.md](PERFORMANCE.md).

| Nhóm | Kết quả lần kiểm tra cuối |
| --- | --- |
| Rust stable 1.100.1 MSVC | `cargo fmt --all -- --check`, `cargo check --workspace` và `cargo clippy --workspace --all-targets -- -D warnings` đều trả mã 0 |
| Kiểm thử Rust | `cargo test --workspace` qua 26 test, gồm file >4 GiB, parser, khoảng đọc, entropy, biên chuỗi, hàng đợi, hủy, disassembly, YARA, SQLite, WinTrust và báo cáo |
| Web | `pnpm install --frozen-lockfile`, lint, typecheck, build đều thành công. Vitest qua 10 test trong 4 file. Playwright Edge qua 7 test, gồm 6 kích thước viewport từ 900×600 tới 2560×1440 |
| Tauri debug | Đã chạy `pnpm tauri dev`. Chạy `cargo build --workspace` và `node scripts/native-check.mjs` với Vite. WebView2 đọc file thật, kiểm tra e_magic, các section, Hex, Capstone, split, hash, YARA, chuỗi, biểu đồ, diff và lưu ghi chú. Khôi phục đúng tab, note và offset sau khi đổi workspace. End tới byte 0xA5 ở offset 5368709120, 30 lượt đọc IPC 64 KiB đúng kích thước, danh sách lỗi JS rỗng |
| Tauri release | `pnpm tauri build` tạo EXE và installer NSIS. `node scripts/release-check.mjs` xác minh tài nguyên đóng gói khi Vite đã tắt. Đã chạy riêng `scripts/idle.ps1` |
| PDF | Test tạo PDF Unicode và kiểm tra bản xuất thật bằng pdftotext, render trang bằng Poppler. PDF giới hạn 400 trang và font hỗ trợ |
| Ảnh | [Home release](screenshots/home-release.png), [Settings release](screenshots/settings-release.png), [split debug](screenshots/split.png), [diff](screenshots/diff.png), [YARA](screenshots/yara.png), [đuôi file lớn](screenshots/tail.png). Ảnh home-preview là browser độc lập |

### Artifact cục bộ

- `target/release/hexscope.exe` có 37.953.536 byte. SHA-256 `4F36A36808C117D37EB6C4CC8F56E66B74A77FE42A978953EFDBBD0126753B56`.
- `target/release/bundle/nsis/HexScope_0.1.0_x64-setup.exe` có 8.710.573 byte. SHA-256 `988F86A7944D38FA3F49E5335B8C8673B629E45FF4C69FFB721049BD9F7BC9F4`.
- Hai file chưa ký, không được commit hoặc phát hành. Cần WebView2 đã cài. SHA-256 gắn với lần đóng gói này, có thể thay đổi khi build lại.

### Lỗi đã xử lý và giới hạn còn lại

- Đã sửa đường dẫn font, compatibility object, PE raw size, xử lý bảng dài, lỗi khi đóng file so sánh, cache, số job chờ, định dạng Float64 và Vite quét nhầm file lớn. Đã sửa kiểm tra ESLint về vòng đời callback chuyển vùng diff. Đã thêm phân trang và tìm kiếm trong giấy phép sau khi đo mức tăng bộ nhớ ở About. Tách bước build và chạy vì Windows khóa file EXE đang dùng. Lần đo idle chạy cùng debug bị thoát sớm. Chạy riêng đã thành công.
- Bộ nhớ idle của bản cuối là 210,61 MiB private và 435,25 MiB tổng working set. Chưa đạt mục tiêu 180 MB. Chưa đo cold boot tới lần vẽ đầu, peak memory trong sử dụng kéo dài hoặc cam kết FPS.
- Chưa kiểm tra DPI Windows 125%/150%, screen reader, hộp thoại Open/Save và kéo thả từ Explorer bằng tay, máy sạch, cài đặt/gỡ NSIS, Windows 10, Linux hay macOS. Luồng test tự động đưa file đã chọn vào bằng `--inspect`. Test browser chỉ kiểm tra phía renderer.
- Giới hạn hiện tại gồm parser đọc một phần trường, resource icon chỉ xem byte, thông tin timestamp và publisher chưa đầy đủ, thuật ngữ/cảnh báo chuyên ngành còn tiếng Anh, tìm kiếm tại bảng chỉ lọc trang đã tải. Binary Diff dùng offset. YARA-X tối đa 64 MiB mỗi file, dừng theo điểm kiểm tra và timeout. Registry hiện đăng ký tám job provider. Các dịch vụ parser, báo cáo, nội dung học có API riêng.
- Không có bản sao dữ liệu phân tích lưu dài hạn để xóa. Clear cache và Clear recent tác động dữ liệu riêng, liên kết file trong workspace vẫn được giữ. Còn cần đánh giá chi tiết nghĩa vụ giấy phép trước khi phát hành công khai.

## Bàn giao

Các thay đổi chính gồm Cargo.toml, Cargo.lock, package.json, pnpm-lock.yaml, crates/hexscope-core/src và tests, src-tauri/src và capabilities, src/components, src/features, src/stores, scripts, tests và docs. Dùng hai package Cargo, source theo vùng, cache có giới hạn và provider tĩnh. Mọi quyền thư mục nằm ở Rust. Các file trong .local, target, dist, node_modules và log là dữ liệu sinh ra, không commit.

Ưu tiên tiếp theo là phân tích bộ nhớ theo từng tiến trình WebView2 trong phiên release kéo dài, kiểm thử môi trường sạch và DPI, sau đó mở rộng resource, chữ ký và học liệu. Để kiểm tra lại, chạy các lệnh trong [DEVELOPMENT.md](DEVELOPMENT.md) từ thư mục gốc. Bắt đầu bằng `pnpm install --frozen-lockfile` và `cargo test --workspace`. Đóng app trước khi build lại cùng EXE. Không cần khởi tạo lại dự án.
