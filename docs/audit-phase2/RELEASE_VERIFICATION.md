# Kiểm tra bản đóng gói Windows

Ngày 27-12-2026, HexScope 0.1.0. Bản thử được build với định danh Tauri `app.hexscope.audit`. Phép chạy thử đầu dùng `.local/phase2/after-release/hexscope.exe`. Bản thử cuối và hai lượt cài bản production trong Windows Sandbox ở bên dưới. Không mở cơ sở dữ liệu production trên máy chủ.

## Kiểm tra tĩnh bản thử

Lệnh `node scripts/verify-release.mjs --static` đạt. Script đọc PE, metadata phiên bản, icon và dấu hiệu nhận diện NSIS. Cả hai file khai báo sản phẩm HexScope với `FileVersion` và `ProductVersion` bằng 0.1.0.

| File thử | Dung lượng byte | SHA-256 |
| --- | ---: | --- |
| `hexscope.exe` | 38.005.248 | `8791772ad6147c11da21f5bb35a87a97bb1c083441aa9369412f3e62413d4a4c` |
| `bundle/nsis/HexScope_0.1.0_x64-setup.exe` | 8.753.145 | `cb8e6e0509d6c977e92b713a622e2507f77ac200e16b8fd66d28b2773aa58b5d` |

- Host có Machine `0x8664` (x64). Sáu hình 16, 24, 32, 48, 64 và 256 px trong `src-tauri/icons/icon.ico` đều có dữ liệu khớp trong PE. Bootstrapper NSIS có Machine `0x014c` (x86) và dấu `NullsoftInst`.
- Bản thử chứa `app.hexscope.audit`, không chứa chuỗi định danh production. Tìm kiếm theo byte UTF-8 và UTF-16LE trong host không thấy `HEXSCOPE_PROFILE_IPC`, `HSIPC`, `x-hexscope-profile` hay `HEXSCOPE_TEST_PROFILE`. Lớp đo IPC ở `src-tauri/src/timing.rs` được điều kiện hóa bằng `cfg(debug_assertions)`. Kiểm tra chuỗi chỉ bao phủ những dấu hiệu cụ thể này.
- Cấu hình yêu cầu font cùng nguồn, giới hạn kết nối của WebView về cùng nguồn và IPC cục bộ. NSIS đặt `webviewInstallMode` thành `skip`. Máy đích cần có WebView2 Runtime. Phép kiểm tra tĩnh không chạy installer, không cài, gỡ hoặc thử nâng cấp.

## Ba lần khởi động WebView2 bản release

Đạt trên WebView2 159.0.4402.72 với tài nguyên đóng gói tại `http://tauri.localhost`. Mỗi lần dùng một tiến trình mới và một thư mục dữ liệu WebView2 mới. Ba tiến trình dùng chung hồ sơ ứng dụng audit để kiểm tra tính bền vững của cài đặt. Thao tác thay đổi tùy chọn và đóng cửa sổ đều đi qua nút trên giao diện.

| Lần | Trạng thái quan sát sau khởi động | Thao tác | Kết quả khi đóng |
| --- | --- | --- | --- |
| 1 | English, Obsidian Dark, nền `#0b0d12` | Kiểm tra About, chuyển sang tiếng Việt và giao diện sáng | Mã thoát 0 |
| 2 | Tiếng Việt, giao diện sáng, nền `#f9fafc` | Đọc lại hai điều khiển trong Cài đặt, khôi phục lựa chọn gốc | Mã thoát 0 |
| 3 | English, Obsidian Dark, nền `#0b0d12` | Nạp lại tài nguyên khi trình giám sát đã kết nối, xác nhận cài đặt ban đầu | Mã thoát 0 |

Mỗi lần đều thấy logo giải mã thành công, JavaScript và CSS từ gói cục bộ. Kiểm tra bằng `document.fonts.load` với văn bản tiếng Việt xác nhận Inter Variable và JetBrains Mono Variable. Cả hai có WOFF2 Latin và Vietnamese được WebView tải thành công.

Trang About tìm được sáu mục YARA-X, Capstone, Tauri, React, Inter và JetBrains Mono trong ô chỉ đọc. Tài liệu giấy phép do WebView nhận dài 716.593 byte với SHA-256 `7c1ca889dca39e5868c4ce4d51ff9bc258b8ccd316771eedc55e8570fc098689`, trùng `docs/licenses/third-party.txt`. Lần kiểm tra đầu qua `response.body()` của CDP trả về hash khác. Để kiểm tra byte mà ứng dụng thực nhận, script đọc cùng URL nội bộ bằng `fetch().arrayBuffer()` trong WebView rồi băm trực tiếp. Không thay nội dung hay giá trị đối chiếu.

Không ghi nhận yêu cầu ngoài ứng dụng, WebSocket bên ngoài, lỗi JavaScript hoặc phản hồi HTTP từ 400 trở lên trong luồng đã kiểm tra. Script kết hợp sự kiện request, WebSocket, Resource Timing và một lần nạp lại trang có chặn yêu cầu ngoài danh sách nội bộ. CSP bản chạy giới hạn script về cùng nguồn và các hash, font về cùng nguồn, kết nối về cùng nguồn và IPC cục bộ. Đây là kiểm tra ở phạm vi trang WebView. Chưa bắt gói toàn hệ thống hoặc xác minh lưu lượng riêng của tiến trình nền Windows và WebView2.

Dữ liệu được giữ tại `.local/phase2/verify-release-WokX6D/verification.json`, ba ảnh `home-*.png` và `licenses.png`. Lần thăm dò bị ngắt ở bước kiểm tra CDP nằm tại `.local/phase2/verify-release-c5u1bZ`, trước thao tác thay đổi tùy chọn.

## Kiểm tra bố cục native riêng trên bản debug

Sau khi sửa tràn 2 px ở footer và vùng kéo của Jobs, `node scripts/profile-dpi.mjs dpi-2` ghi 14 ảnh cùng `.local/phase2/dpi-2/matrix.json`. Cửa sổ native báo 96 DPI qua `GetDpiForWindow`, WebView2 báo `devicePixelRatio = 1`. Hai cỡ vùng nội dung 1366×768 và 1536×864 đều đạt trên cả bảy trạng thái Home, Hex cùng Inspector và Jobs, menu chuột phải, Split, Reports, Settings và Command Palette. Mức tràn tài liệu bằng 0 ở cả 14 trường hợp. Script kiểm tra ranh giới panel và đóng hộp thoại bằng Escape.

Màn hình vật lý 1920×1080 không đủ chỗ cho vùng nội dung 1920×1080 cộng khung kéo 16×9 px. Chưa xác minh native 1920×1080, 1920×1200, 2560×1440 hay mức scale Windows 125% và 150%. Việc thay đổi viewport trong trình duyệt không xác nhận các trường hợp đó.


## Gói cuối và kiểm tra độc lập

`pnpm tauri build` kết thúc với mã 0 sau 173,03 giây, có dùng lại cache Cargo qua `CARGO_TARGET_DIR`. Lưu bản sao hai hiện vật và SHA-256 tại `target/phase2-release/`. Bản triển khai dùng chính `app.hexscope.desktop`. `node scripts/verify-release.mjs --production --static` xác nhận phiên bản sản phẩm và file 0.1.0, PE host x64, sáu kích thước icon, không thấy bốn dấu hiệu debug kể trên và bootstrapper NSIS x86. Script từ chối khởi chạy tệp production trên máy chủ.

| Tệp trong target/phase2-release | Byte | SHA-256 |
|---|---:|---|
| `hexscope.exe` | 38.006.784 | `6e4eaa44c47481f07859132f0fccdf1686285a015444b05a26c79f9c7a9e8065` |
| `bundle/nsis/HexScope_0.1.0_x64-setup.exe` | 8.750.021 | `65db157048b45edd783a40840eaa5ebf70041ae9e65f2e4b1af3352443893a48` |

Bản thử cuối được build riêng với định danh audit. `node scripts/verify-release.mjs --final` xác minh lại ba lần khởi động, chuyển ngôn ngữ, theme, About, giấy phép và tài nguyên cục bộ. Host thử có SHA-256 `72bda85f41686e54b64e978fd28154cb35d1567648dd0435bc534e34e67c676c`. Hồ sơ đạt ở `.local/phase2/verify-release-rmJqPo/verification.json`. Hai lần trước (`aJNCVU`, `t1LkJ7`) không lấy được header CSP lần thứ ba khi CDP kết nối muộn. Script đã bổ sung đọc lại phản hồi nội bộ để kiểm tra CSP. Không tính hai lượt thiếu bằng chứng là đạt.

## Cài đặt cô lập trên Windows

Dùng Windows Sandbox có sẵn, mỗi lượt một máy mới, Windows 10.0.26100.0, WebView2 sẵn có, tắt mạng, clipboard, camera, microphone và printer. Thư mục đầu vào chỉ đọc chứa bộ cài, hash và bộ kiểm tra. Chỉ ghi vào thư mục kết quả mới. Chạy bằng tài khoản đăng nhập trong Sandbox, token có quyền quản trị. Cả hai máy thử đã dừng. Không chạy NSIS trên máy chủ.

| Yêu cầu | Trạng thái | Bằng chứng |
|---|---|---|
| Cài sạch offline | PASS | Kiểm tra máy chưa có EXE, khóa gỡ và DB. NSIS `/S` trả 0, ghi nhận phiên bản trong HKCU và hash đúng của EXE đã cài |
| Home, tạo SQLite, khởi động lại | PASS | Windows UI Automation thấy nút mở file của Home, cửa sổ phản hồi. Theme đổi Obsidian Dark → Light. Đóng bình thường, đọc lại Light ở tiến trình mới |
| Cập nhật trên bản dựng đợt 1 | PASS | `/S /UPDATE` chuyển payload cũ `995c222a…` sang `bac5c8aa…`. Home hiện và đọc lại Light ngay sau cập nhật và sau restart. Hai bản đều 0.1.0 |
| Gỡ, giữ dữ liệu, cài lại | PASS | Uninstaller trả 0. EXE, uninstaller và khóa HKCU biến mất. SHA-256 file DB chính giữ nguyên sau gỡ và giao diện đọc được Light sau cài lại |
| Nâng phiên bản khác, migration khi cập nhật | NOT VERIFIED | Chỉ có hai gói cùng version và cùng schema. Test trên SQLite tạm bao phủ khởi tạo schema 0 → 1 và mở lại |
| Người dùng Windows không có quyền quản trị | NOT VERIFIED | Cần phiên Windows tiêu chuẩn riêng. Cài theo người dùng trong Sandbox vẫn chạy dưới token admin |
| Thiếu runtime WebView2 | NOT VERIFIED | Cấu hình `skip` yêu cầu cài sẵn Runtime. Không gỡ runtime hệ thống |
| Log file ứng dụng | NOT APPLICABLE | Cấu hình tracing hiện tại không khởi tạo thư mục log riêng |
| DPI khác 96, kéo file bằng Explorer | NOT VERIFIED | Cần kiểm thực trên desktop phù hợp với ma trận bên dưới |

Bộ kiểm tra giải nén payload bằng 7-Zip, kiểm tra từng byte sau khi thay đúng một dấu loại bundle Tauri `__TAURI_BUNDLE_TYPE_VAR_UNK` thành đuôi `NSS`. So khớp SHA-256 payload đó với EXE đã cài. Hash file sau khi cài là `bac5c8aa89dedc56c4ca9a4ac7e44cb1965e92fefda923353cad0ea9f1e5014e`. So trực tiếp với EXE trước đóng gói gây báo sai ở phép đo đầu.

Đường dẫn bằng chứng tại `.local/phase2/sandbox-<id>/output/checks.json`. Clean cuối `e9fb72e3-5681-4dd2-b368-0709cb714924`, Update cuối `32e8a547-0a8c-44dd-bd47-4eaf62dcbbd0`. Mỗi lần mở Settings ở hai lượt cuối chỉ cần một lần invoke. Các thử nghiệm CDP ban đầu trong máy ảo không thu được endpoint. Sau khi dùng UI Automation, Clean 3 đã qua, Update 1 không đọc được control Theme ngay sau cập nhật. Script hiện chờ đúng nút Home có phím tắt, cho gọi lại điều hướng khi cây accessibility chưa sẵn sàng, không tự gọi lại thao tác ghi. Các lượt thiếu kiểm chứng giữ nguyên log riêng.

## Tái hiện

Cần Windows Sandbox đã hoạt động, CLI `wsb.exe` và 7-Zip. Không chạy trực tiếp script khách. Lệnh Update còn cần gói `target/audit-release` của đợt 1. Driver từ chối tiếp tục nếu thiếu bằng chứng và luôn yêu cầu dừng máy do nó tạo.

```powershell
node scripts/verify-release.mjs --production --static
node scripts/verify-release.mjs --final
powershell.exe -NoProfile -File scripts/verify-installer.ps1 -Scenario Clean
powershell.exe -NoProfile -File scripts/verify-installer.ps1 -Scenario Update
```

`--final` dùng `.local/phase2/final-release` cùng `idle-final.status` sau khi chạy idle xong. Công cụ CDP chỉ kết nối loopback. Xem [kiểm tra release](../../scripts/verify-release.mjs), [driver Sandbox](../../scripts/verify-installer.ps1) và [kiểm tra trong máy khách](../../scripts/sandbox-guest.ps1).

## Checklist còn lại

- Dùng máy thử sạch có tài khoản tiêu chuẩn, WebView2 cài sẵn, không kết nối mạng. Lặp lại các bước trên với bản cũ có version thấp hơn, workspace tổng hợp, notes, bookmarks và phiên lưu trước. Kiểm tra restore, migration, quyền ghi trong AppData và đọc dữ liệu sau cài lại.
- Ưu tiên 1920×1200 ở 125%. Kiểm tra cả 1366×768, 1536×864, 1920×1080, 1920×1200, 2560×1440 ở 100%, 125%, 150%. Ghi DPI native, kích thước client và màn hình, kiểm tra menu, tooltip, bảng, Inspector, Settings, report, split, thao tác kéo từ Explorer, resize, focus và chữ bị cắt. Giữ nguyên cấu hình máy cá nhân.
