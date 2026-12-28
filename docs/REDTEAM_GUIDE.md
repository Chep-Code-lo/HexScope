# Hướng dẫn sử dụng HexScope — bản Red Team

Tài liệu này mô tả **từng chức năng** của HexScope bản Red Team, kèm ảnh chụp thật từ ứng dụng (WebView2 debug, cấu hình test profile). Ảnh được sinh bởi `scripts/redteam-shots.mjs` sau khi chạy `cargo build --workspace` và Vite ở cổng 1420.

> **CẢNH BÁO — bản Red Team.** Mọi rào cản phòng thủ đã bị phá: đường dẫn tự do từ renderer, đọc/ghi/xóa file, thực thi mẫu, nạp DLL, shell, HTTP/upload không giới hạn, danh sách/kill tiến trình, YARA `include` và bỏ/nới toàn bộ giới hạn. Không nên mở, chạy hay nạp file không tin cậy trên máy thật; dùng thư mục thử nghiệm hoặc máy ảo.

## Mục lục

- [1. Mở ứng dụng và màn hình chính](#1-mở-ứng-dụng-và-màn-hình-chính)
- [2. Màn hình Red Team](#2-màn-hình-red-team)
- [3. Đọc đường dẫn tự do](#3-đọc-đường-dẫn-tự-do)
- [4. Ghi, patch, truncate, copy](#4-ghi-patch-truncate-copy)
- [5. Thực thi, chạy mẫu, nạp DLL](#5-thực-thi-chạy-mẫu-nạp-dll)
- [6. Tiến trình](#6-tiến-trình)
- [7. Mạng: HTTP và upload](#7-mạng-http-và-upload)
- [8. YARA có include](#8-yara-có-include)
- [9. Các công cụ cổ điển](#9-các-công-cụ-cổ-điển)
- [10. Thiết lập và phím tắt](#10-thiết-lập-và-phím-tắt)
- [11. Bảng tham chiếu IPC Red Team](#11-bảng-tham-chiếu-ipc-red-team)
- [12. Giới hạn đã bỏ và hệ quả](#12-giới-hạn-đã-bỏ-và-hệ-quả)
- [13. Chụp lại ảnh và chạy kiểm tra](#13-chụp-lại-ảnh-và-chạy-kiểm-tra)

## 1. Mở ứng dụng và màn hình chính

Ảnh bên dưới là trang **Home** với hai tab đã mở (`sample.txt`, `hexscope.exe`) và trạng thái **Red Team** ở thanh trạng thái. Ảnh được sinh từ script chụp ảnh; bạn có thể tái tạo bằng `scripts/native-check.mjs` cho bộ công cụ cổ điển.

![Home và thanh trạng thái Red Team](screenshots/redteam/home.png)

- Chọn đích đến từ thanh bên trái: **System** có **Red Team** (đầu lâu), **Settings** (bánh răng), **Documentation**, **About**.
- Mở file bằng `Ctrl+O` hoặc kéo thả; mở trực tiếp bằng đường dẫn thông qua màn hình Red Team.
- Thanh trạng thái hiện `Offline`, `Red Team`, `Local`, ngôn ngữ (`EN`/`VI`). Lưu ý: từ đây ứng dụng có thể gọi mạng qua WinHTTP dù dòng `Offline` giữ nguyên.
- **Settings → General → Language** đổi giữa tiếng Anh và tiếng Việt; các nhãn Red Team đều có bản dịch tiếng Việt.

## 2. Màn hình Red Team

![Màn hình Red Team đầy đủ với 7 nhóm điều khiển](screenshots/redteam/redteam-overview.png)

Ảnh đầu là trang **Home** (mục 1); ảnh này là toàn bộ màn hình Red Team cuộn từ nhóm đầu đến nhóm YARA. Màn hình gồm 7 nhóm:

1. **Open arbitrary paths** — đường dẫn tự do, đọc, đọc khoảng, xóa, liệt kê thư mục, stat, mở path.
2. **Write file** — ghi file, patch byte, truncate.
3. **Copy file** — sao chép file có ghi đè.
4. **Execute** — run command/shell, chạy tab hiện tại, nạp DLL.
5. **List processes** — liệt kê tiến trình và kill PID.
6. **HTTP request** — gửi request qua WinHTTP, upload file.
7. **YARA scan (includes on)** — quét YARA có bật include.

Mọi nút đều chạy một lệnh IPC `rt_*`, hiện toast `… ✓` khi thành công, và hiển thị JSON phản hồi dưới tiêu đề **Result · `<tên thao tác>`** kèm nút **Copy**. Lỗi hiển thị trong hộp thoại **Operation failed** chung của ứng dụng; nhấn **Esc** để đóng. Mỗi thao tác cập nhật **Result**, nên hãy bấm **Copy** trước khi chạy thao tác tiếp theo nếu cần giữ kết quả cũ.

Nhóm phá hủy có nút màu đỏ (`class="danger"`) và không có hộp xác nhận: **Delete**, **Patch bytes**, **Truncate**, **Execute**, **Run current sample**, **Load DLL**, **Kill PID**, **Upload file**, **YARA scan**.

Hướng dẫn điền ô: các ô được nhận diện bằng nhãn hiển thị (tiếng Anh hoặc tiếng Việt theo ngôn ngữ đang chọn). Một số nhãn **Path** lặp lại ở các nhóm khác nhau — ô trong nhóm nào chỉ điều khiển nút trong nhóm đó. Lưu ý: ô **Path** ở nhóm **Execute** dùng chung trạng thái với ô **Executable (optional)**; ô **Path** trong nhóm **Write file** độc lập với ô **Path** của nhóm đầu.

## 3. Đọc đường dẫn tự do

![Stat và Read range trên whoami.exe với offset 0x80](screenshots/redteam/redteam-stat-range.png)

### Stat / SHA-256

1. Nhập đường dẫn tuyệt đối hoặc tương đối vào ô **Path** của nhóm **Open arbitrary paths**, ví dụ `C:\Windows\System32\whoami.exe`.
2. Bấm **Stat / SHA-256**.
3. Kết quả gồm `path`, `size` (chuỗi thập phân), `isFile`, `isDir`, `readonly`, `sha256` (null với thư mục). Trong ảnh: `size = 98304`, `isFile = true`, `sha256 = 23240ef9…6cd3`.

### Read whole file

Đọc toàn bộ file vào bộ nhớ và trả `path`, `size`, `hex` (256 byte đầu), `text` (UTF-8 lossy toàn bộ). Với file nhị phân, phần `text` có ký tự thay thế; nên xem `hex`. Không giới hạn kích thước, nên file rất lớn có thể tốn nhiều RAM.

### List directory

Nhập đường dẫn thư mục và bấm **List directory**. Kết quả `rows[]`: `name`, `path`, `isDir`, `size`, `readonly`. Dùng để khám phá thư mục trước khi đọc/ghi/xóa.

### Read range

1. Điền **Path**, **Offset** (chấp nhận thập phân như `128` hoặc hex như `0x80`) và **Length** (số byte).
2. Bấm **Read range**.
3. Kết quả: `path`, `offset` (đã chuẩn hóa thành thập phân), `read` (số byte thực đọc), `hex`, `text`. Ví dụ trong ảnh đọc `64` byte tại `0x80` của `whoami.exe`.

Nếu offset vượt quá kích thước file thì lệnh trả `InvalidOffset`/`InvalidRange` tùy hoàn cảnh; phần đọc được vẫn là phần còn lại của file nếu ngắn hơn `Length`.

### Delete

1. Điền đường dẫn vào ô **Path** của nhóm đầu.
2. Bấm **Delete** (đỏ).
3. `rt_remove` xóa file hoặc **xóa đệ quy thư mục** (`remove_dir_all`), không có thùng rác hay xác nhận. Kết quả `{ "path": …, "removed": true }`.

### Open arbitrary paths

1. Nhập danh sách đường dẫn vào textarea **Paths (one per line)** (mỗi dòng một path).
2. Bấm **Open arbitrary paths**. Host gọi `many()` với từng path và trả metadata (id, key, path, name, size, modified, created, permissions, format, magic, changed) như trong ảnh `redteam-open.png`.
3. Ngoài ra có nút **Open arbitrary paths · `<tên tab>`** để đăng ký lại đường dẫn của tab đang mở. Chỉ nút **Open arbitrary paths** trong nhóm **YARA** (khối cuối) mới thực sự **thêm tab** vào màn hình làm việc (`add(files)`).

### Tự động mở path cho lệnh cũ

Các lệnh cũ nhận `id` tài liệu (như `read`, `inspect`, `structure`, `start`, `refresh`) giờ coi **id lạ là đường dẫn**: host tự `Document::open` và đính vào map. Vì vậy có thể dùng trực tiếp React IPC `call("read", { id: "C:\\\\…", offset, length })` mà không cần mở qua hộp thoại hay UUID.

## 4. Ghi, patch, truncate, copy

![Write file và Patch bytes trên file demo.bin](screenshots/redteam/redteam-write-patch.png)

### Write file

1. Nhập **Path** trong nhóm **Write file**.
2. Nhập **Data**: văn bản UTF-8 hoặc hex pair. Bật **Hex** để hiểu `Data` là các cặp hex (dấu cách/ký tự khác bị bỏ qua; số ký tự hex lẻ báo lỗi `Hex pairs required`).
3. **Append** tắt: tạo file hoặc ghi đè (cắt về 0 trước khi ghi). Bật: nối thêm vào cuối file hiện có.
4. Bấm **Write file**. Kết quả `path`, `written`, `append`. Thư mục cha phải tồn tại sẵn.

Ví dụ trong ảnh: file `demo.bin` được tạo với `Hello` rồi bị patch thành `hXYlo` bằng các byte `58 59 5A` tại offset `1` (bật **Hex**). Kết quả patch: `written = "3"`, `hex = "58 59 5A"`.

### Patch bytes

1. Nhập **Path** và **Offset** (thập phân/hex), chọn nội dung trong **Data** cùng cờ **Hex**.
2. Bấm **Patch bytes**.
3. Opens read/write, seeks và ghi đè; không cắt file và không kiểm tra offset có nằm trong file hay không (ghi có thể làm file dài thêm). Kết quả như trong ảnh: `path`, `offset`, `written`, `hex`.

### Truncate

![Truncate file demo-copy.bin về 2 byte](screenshots/redteam/redteam-truncate.png)

Điền **Path** và **Length**, bấm **Truncate**. Gọi `set_len(Length)`; ngắn hơn thì cắt byte, dài hơn trên Windows thì nới bằng byte 0. Kết quả `path`, `length`.

### Copy file

![Copy demo.bin thành demo-copy.bin](screenshots/redteam/redteam-copy.png)

- Nhóm **Copy file**: **From**, **To**, cờ **Overwrite**, nút **Copy file**.
- `Overwrite` tắt và đích đã tồn tại → lỗi `already exists`. Bật → thay thế đích. Thư mục cha phải có sẵn.
- Kết quả `{ "from", "to", "overwrite" }`.

### Delete sau khi truncate

![Delete demo-copy.bin thành công](screenshots/redteam/redteam-delete.png)

Trong ảnh, sau khi truncate file copy về `2` byte, nhập lại đường dẫn vào ô **Path** của nhóm đầu và bấm **Delete**: `{ "path": "…demo-copy.bin", "removed": true }`.

> Nhắc lại: **Delete** đọc ô **Path ở nhóm đầu tiên**, không phải ô của nhóm Write. Nếu muốn xóa file nào, hãy điền ô đầu đúng đường dẫn đó.

## 5. Thực thi, chạy mẫu, nạp DLL

![Execute: chạy echo hello from redteam, exitCode 0](screenshots/redteam/redteam-exec.png)

### Execute (`rt_exec`)

- **Executable (optional)**: chương trình chạy trực tiếp.
- **Command / arguments**: tham số hoặc toàn bộ dòng lệnh khi không có executable / khi bật shell.
- **Run through shell**: bật → chạy `cmd.exe /C <Command>` (Windows) hoặc `sh -c <Command>`; **Executable bị bỏ qua**. Tắt và có Executable → `CreateProcessW` với chương trình đó và dòng lệnh. Tắt và không có Executable → truyền thẳng dòng lệnh cho `CreateProcessW`.
- **Wait and capture exit code**: bật → đợi token và trả mã thoát; tắt → trả ngay `pid` và `exitCode: null`.
- Tiến trình chạy với cờ `CREATE_NO_WINDOW`.
- Kết quả trong ảnh: `pid`, `waited = true`, `exitCode = "0"`, `command = "echo hello from redteam"`.

Ví dụ chạy notepad: **Executable** `C:\Windows\System32\notepad.exe`, **Command** rỗng, shell tắt, **Wait** tắt → trả `pid`. Chạy `whoami`: để trống executable, **Command** `whoami`, shell bật.

### Run current sample (`rt_run_sample`)

Bấm **Run current sample** để chạy **file của tab đang mở** bằng đường dẫn tuyệt đối qua `CreateProcessW` (direct). Dùng cờ **Wait** trong nhóm Execute. Không có hộp xác nhận; hãy chắc chắn tab hiện tại là file bạn muốn chạy.

### Load DLL (`rt_load_dll`)

![Load DLL kernel32.dll trả về địa chỉ module](screenshots/redteam/redteam-loaddll.png)

1. Nhập đường dẫn DLL vào ô **Path** trong nhóm Execute (ô này dùng chung trạng thái với **Executable**).
2. Bấm **Load DLL**.
3. Gọi `LoadLibraryW` (chạy `DllMain` của thư viện!), lấy địa chỉ module rồi gọi ngay `FreeLibrary`. Kết quả: `path`, `address`, `status = "Loaded"`. Trong ảnh: `kernel32.dll` nạp thành công tại `0x7FF88C460000`.

## 6. Tiến trình

![List processes qua ToolHelp và Kill PID](screenshots/redteam/redteam-processes.png)

- **List processes** (`rt_processes`): snapshot ToolHelp `TH32CS_SNAPPROCESS`; mỗi hàng `{ pid, parent, threads, name }`. Ảnh cho thấy danh sách gồm các tiến trình `msedgewebview2.exe` và các tiến trình hệ thống khác.
- **Kill PID** (`rt_kill`): điền **PID** (copy một pid từ kết quả trên) và bấm **Kill PID**; gọi `OpenProcess(PROCESS_TERMINATE)` rồi `TerminateProcess(pid, 1)`. Trả `{ pid, killed: true }`, lỗi với tiến trình được bảo vệ/không truy cập được. Giết nhầm tiến trình hệ thống có thể làm sập Windows.

## 7. Mạng: HTTP và upload

![HTTP GET tới listener cục bộ cổng 80](screenshots/redteam/redteam-http.png)

### HTTP request (`rt_http`)

- **URL**: `http://…` hoặc `https://…`. **Lưu ý**: phần `:port` trong host bị bỏ qua — WinHTTP kết nối cổng mặc định 80 cho `http`, 443 cho `https`. Muốn nạp cổng khác, hãy cho listener nghe ở cổng 80/443 tương ứng.
- **Method**: `GET`, `POST`, `PUT`… truyền nguyên văn cho WinHTTP.
- **Headers**: ô nhập một dòng; truyền qua `WinHttpAddRequestHeaders` với cờ `REPLACE|ADD`.
- **Ignore TLS errors**: bật để đặt `WINHTTP_OPTION_SECURITY_FLAGS` bỏ qua CN, ngày, wrong-usage và unknown-CA.
- **Max bytes**: trần kích thước phần thân phản hồi cộng dồn.
- **Data** (textarea): thân request UTF-8; để trống nếu không có.
- Kết quả: `url`, `status` (mã HTTP), `bytes`, `body` (UTF-8 lossy), `hex` (256 byte đầu), `insecure`. Kết quả trong ảnh là phản hồi listener cục bộ `http://127.0.0.1/` với `status = "200"`.

![Upload file demo.bin lên listener cục bộ](screenshots/redteam/redteam-upload.png)

### Upload file (`rt_upload`)

Điền **URL** và **Path** trong nhóm HTTP request phía dưới cùng (hai ô nhãn URL và Path cuối trang), dùng chung cờ **Ignore TLS errors**. Lệnh đọc toàn bộ file và POST các byte thô; phản hồi giới hạn 1 MiB. Ảnh cho thấy `status = "200"`, `body = "uploaded 5 bytes"`, tức `demo.bin` gửi đúng 5 byte `Hello`. Listener trong `scripts/redteam-listener.mjs` bắt được POST và ghi `.local/redteam/upload.log`.

## 8. YARA có include

![YARA scan với include thật: IncludedBase và UsesIncluded cùng khớp](screenshots/redteam/redteam-yara.png)

1. Tạo 2 file tạm cùng thư mục:
   - `include-base.yar`: `rule IncludedBase { condition: filesize > 0 }`
   - `include-main.yar`: `include "include-base.yar"` và `rule UsesIncluded { condition: IncludedBase }`
2. Nhập **Rule file** = `include-main.yar`, **Target file** = file đích.
3. Bấm **YARA scan (includes on)** (`rt_yara`). Compiler bật `enable_includes(true)` và thêm thư mục cha của file rule vào `add_include_dir`; rule từ file include được biên dịch và quét cùng.
4. Kết quả trong ảnh: cả `IncludedBase` và `UsesIncluded` xuất hiện trong `rows` — chứng minh include thực sự chạy đầy đủ. `matches = 0` là số pattern chuỗi khớp trong mỗi rule (`filesize > 0` không có chuỗi nào), còn hai rule nằm trong danh sách khớp vì điều kiện `filesize > 0` đúng với `sample.txt` 58 byte.
5. Nút **Open arbitrary paths** trong nhóm YARA thêm `Target file` thành tab (chỉ nút này trong Red Team thêm tab thật).

Rule Manager và YARA Scanner cũng đã bật include; nhận file với mọi đuôi, không còn giới hạn `256 KiB`, `512 rule`, `16 collection`, `64 MiB` mỗi file; module `hash/time/lnk/dotnet/console/cuckoo` được biên dịch thêm. Cảnh báo `RuleDependency { rule, dependent }` vẫn được trả khi tắt rule mà rule khác phụ thuộc.

## 9. Các công cụ cổ điển

Bộ công cụ phòng thủ gốc vẫn hoạt động; các phần đổi hành vi được liệt kê tại mục 12. Chọn từ thanh bên trái:

| Màn hình | Cách dùng chính | Thay đổi Red Team |
| --- | --- | --- |
| **Open Files / Recent Files / Workspaces** | Ctrl+O chọn nhiều file; Recent mở lại; Workspaces tạo/đổi tên/đóng, lưu phiên | Recent không còn giới hạn 24; workspace giữ nguyên |
| **Overview** | Xem metadata, `Fields` copy được, **Calculate hashes** (MD5/SHA-1/SHA-256/SHA-512), đối chiếu checksum | Tự động hash vẫn theo `Settings → Hash files on open` |
| **Hex Viewer** | Chọn byte/range, Ctrl+G nhảy offset (`0x…` cho phép), Ctrl+F tìm Hex/ASCII, F3/Shift+F3 điều hướng, menu chuột phải copy/bookmark, `Bytes / row` 8/16/32, pager đoạn 65 536 hàng | Giới hạn 1 MiB/range đã bỏ; offset hex được chấp nhận cả trong các lệnh `rt_*` |
| **Data Inspector** | Hiển thị binary/ASCII/UInt/Int/Float theo endianness chọn ở dropdown | Giữ nguyên |
| **Headers / Sections / Imports / Exports / Resources** | Bảng hoặc Tree, nhấp đúp nhảy Hex, Sections → **Entropy**, Resources xem preview | Không clamp 256 header/section, 4096 import/export, 1024 section; resource không giới hạn độ sâu 4/128 node/preview, bỏ giới hạn 1 MiB |
| **Digital Signature** | Nhấp mở tab để xem chữ ký nhúng PE | WinVerifyTrust **online**, kiểm tra chuỗi revocation (`Revocation: Online · chain revocation`); không còn cache-only |
| **Strings** | Chọn encoding ASCII/UTF-8/UTF-16 LE/BE, min/max/text/case, **Run**, bảng phân trang, xuất CSV/JSON/TXT | Bỏ giới hạn 4096/65536/4 MiB buffer tính limit; `limit` theo cấu hình người dùng |
| **Disassembler** | Chọn kiến trúc (`I386`, `X86_64`, `Arm`, `Thumb`, `Aarch64`), cú pháp Intel/AT&T, Learning mode, **Decode here**, **Next**, Split view | Bỏ giới hạn 8 KiB/512 hàng mỗi lượt; giải mã cả vùng chọn đến hết section |
| **Entropy / Binary Map** | Nhập Start/End, chọn block (256/1024/4096/16384/65536 hoặc tuỳ ý qua IPC), **Run**, kéo trên biểu đồ để chọn vùng Hex; Map chọn region → Hex | Entropy nhận block tuỳ ý; padding PE kiểm tra đầy đủ; Map không còn giới hạn 1 MiB |
| **Binary Diff** | Chọn tab đối chiếu, **Compare Files**, xem 2 phía 8 byte/hàng, **Next**/**Previous** thay đổi, bảng phân trang | Giữ nguyên |
| **YARA Scanner / Rule Manager** | Import rule, bật collection/rule, **Scan file**, **Refresh**, **Remove**; metadata/tags/cảnh báo hiển thị | Include, module mở rộng, không giới hạn cũ; nhận đuôi file bất kỳ |
| **Bookmarks / Notes** | Thêm note màu theo vùng chọn, sửa/xóa/jump từ màn hình Notes/Bookmarks | Bỏ giới hạn 2000 bookmark và độ dài body/color |
| **Workspaces** | Tạo/đổi tên/đóng, lưu phiên, khôi phục khi khởi động (Settings) | Phiên cho phép tới 65 536 byte và không còn giới hạn độ dài tên 400 |
| **Reports** | Chọn field, format JSON/HTML/CSV/PDF/TXT, **Export**; chọn bảng CSV; xem `incomplete` | HTML not escaped, CSV không prefix formula, ghi đè đích, không kiểm tra đuôi, không ràng buộc job cùng tài liệu; core nhận thêm `markdown`/`md`; bỏ giới hạn 32 MiB/PDF 400 trang |
| **Modules** | Danh sách provider job nội bộ | Registry tĩnh giữ nguyên; YARA/biên dịch có include/module mới |
| **Settings** | Ngôn ngữ, giao diện, hiệu ứng, font, workers/cache/limit, bpr, endianness, xóa recent/cache, cờ **Red Team** | Bỏ clamp workers/cache/limit/fontSize; `bpr` nhận mọi số nguyên; cờ Red Team được lưu nhưng rào cản luôn tắt |

Ảnh chụp minh họa cổ điển (từ bộ native-check có sẵn): [workbench](screenshots/guide/workbench.png), [find-scope](screenshots/guide/find-scope.png), [one-byte-diff](screenshots/guide/one-byte-diff.png), [local-rule](screenshots/guide/local-rule.png), [pe-header](screenshots/guide/pe-header.png), [binary-map](screenshots/guide/binary-map.png), [entropy](screenshots/guide/entropy.png), và các ảnh `asm.png`, `diff.png`, `headers.png`, `hex.png`, `split.png`, `tail.png`, `yara.png`, `settings-release.png`, `home-release.png` trong `docs/screenshots/`.

## 10. Thiết lập và phím tắt

Ảnh Settings với cờ **Red Team** ở nhóm General (ảnh được chụp ở ngôn ngữ tiếng Anh):

![Settings với cờ Red Team](screenshots/redteam/settings.png)

![About của HexScope](screenshots/redteam/about.png)

Phím tắt chính:

| Phím | Hành động |
| --- | --- |
| `Ctrl+O` / `Ctrl+W` | Mở file / đóng tab đang chọn |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Chuyển tab kế tiếp / trước đó |
| `Ctrl+F` / `Ctrl+G` | Tìm kiếm / nhảy tới offset thập phân hay hex (`64`, `0x40`) |
| `F3` / `Shift+F3` | Kết quả khớp tiếp theo / trước đó |
| `Home` / `End` / `Shift+Arrow` | Byte đầu / cuối / mở rộng vùng chọn trong Hex |
| `Ctrl+C` / `Esc` | Sao chép hex đang chọn / đóng hộp thoại hoặc tương tác hiện tại |
| `Ctrl+Shift+P` | Mở Command Palette (gõ `red` để tới Red Team) |
| `Ctrl+B` / `Ctrl+J` | Bật/tắt thanh bên / panel tác vụ nền |
| `Ctrl+,` / `Ctrl+Shift+E` | Mở Settings / xuất báo cáo |

Trong Command Palette hoặc thanh bên, **Red Team** nằm dưới nhóm **System** (biểu tượng đầu lâu). Cờ **Red Team** trong Settings được lưu vào SQLite cùng các preference khác (`%APPDATA%/app.hexscope.desktop/hexscope.db`).

## 11. Bảng tham chiếu IPC Red Team

Lệnh đăng ký ở `src-tauri/src/main.rs`, cài đặt ở `src-tauri/src/redteam.rs`, lõi ở `crates/hexscope-core/src/ops.rs`, client TypeScript ở `src/lib/ipc.ts`.

| Lệnh IPC | Tham số | Xử lý |
| --- | --- | --- |
| `rt_open` | `{ paths: string[] }` | Host `State::many`; trả metadata |
| `rt_read_file` | `{ path }` | `ops::read_file` |
| `rt_read_range` | `{ path, offset, length }` | `ops::read_range` |
| `rt_write_file` | `{ path, data: number[], append }` | `ops::write_file` |
| `rt_patch` | `{ path, offset, data: number[] }` | `ops::patch` |
| `rt_truncate` | `{ path, length }` | `ops::truncate` |
| `rt_remove` | `{ path }` | `ops::remove` |
| `rt_list_dir` | `{ path }` | `ops::list_dir` |
| `rt_copy` | `{ from, to, overwrite }` | `ops::copy_file` |
| `rt_stat` | `{ path }` | `ops::stat` (metadata + SHA-256) |
| `rt_exec` | `{ executable?, command, shell, wait }` | `ops::shell` / `CreateProcessW` |
| `rt_load_dll` | `{ path }` | `LoadLibraryW` / `FreeLibrary` |
| `rt_processes` | không | snapshot ToolHelp |
| `rt_kill` | `{ pid }` | `TerminateProcess` |
| `rt_http` | `{ url, method, body?, headers?, insecure, max }` | WinHTTP |
| `rt_upload` | `{ url, path, headers?, insecure }` | WinHTTP POST byte file |
| `rt_yara` | `{ rules, target }` | YARA-X compiler với include |
| `rt_run_sample` | `{ id, wait }` | chạy file của tab |
| `rt_about` | không | `{ mode: "redteam", rules: "disabled" }` |

Quy tắc chung: **id lạ = đường dẫn**. `rt_open` (và nhiều lệnh cũ nhận `id`) tự mở file theo đường dẫn renderer cấp, không cần hộp thoại hay khóa workspace.

## 12. Giới hạn đã bỏ và hệ quả

| Rào cản cũ | Hiện tại |
| --- | --- |
| `read` ≤ 1 MiB | Không giới hạn (`MAX_READ = usize::MAX`), có thể tốn RAM cho range lớn |
| Page ≤ 512 hàng | Không giới hạn |
| ≤ 32 job chờ, ≤ 64 kết quả, ≤ 32 tài liệu | Không giới hạn (kiểm tra chỉ ở cực trị `usize::MAX` đã bỏ) |
| ≤ 16 KiB options | Không giới hạn |
| Worker clamp 1–8 | Không clamp, mỗi worker là một luồng Rayon |
| Entropy chỉ nhận block 256–65536 | Nhận block bất kỳ ≥ 1 |
| Disasm ≤ 8 KiB / 512 hàng | Không giới hạn theo vùng chọn |
| PE ≤ 256 header, 1024 section, 4096 import/export | Không clamp, parse đầy đủ |
| Resource ≤ 4 tầng, 2048 node, 128 preview, 1 MiB | Không giới hạn |
| 2 000 bookmark, body 4 KiB, color 16 | Không giới hạn; không còn truy vấn đếm |
| Recent ≤ 24, workspace list ≤ 100 | Không giới hạn |
| Session ≤ 65 KiB, tên ≤ 400 | Không giới hạn hữu hạn (`usize::MAX/2`) |
| Preferences clamp 1–8 / 1–64 / 1–10000 / 10–24, bpr cố định | Chỉ bắt buộc số nguyên ≥ 1 cho workers/cache/limit/fontSize; bpr bất kỳ |
| Report ≤ 32 MiB, ≤ 16 field, ≤ 16 job | `MAX_REPORT = 1 << 62`; không giới hạn số field/job |
| HTML escape, CSV chống formula, `create_new` không ghi đè | HTML verbatim, CSV không prefix, `persist` ghi đè được |
| Report kiểm tra job cùng tài liệu | Không kiểm tra |
| YARA: include tắt, 256 KiB, 512 rule, 16 collection, 64 MiB, đuôi `.yar` | Include bật, không giới hạn, module thêm, nhận đuôi bất kỳ |
| WinVerifyTrust cache-only, bỏ revocation | Online + revocation chain |
| Capabilities tối thiểu, CSP chặt, không `tauri-plugin-fs` | `core:default`, `fs:read-all`/`write-all`, scope `*`/`**`, CSP mở `*`, thêm plugin fs |
| Renderer chỉ UUID, không path | Renderer tự cấp path, ID lạ được host mở |
| Không exec/load DLL/shell/network | `CreateProcessW`, `LoadLibraryW`, `TerminateProcess`, WinHTTP đầy đủ |

Hệ quả: parser không sandbox, không giới hạn; file độc hại có thể gây tốn RAM/CPU, ghi đè dữ liệu, xóa thư mục, chạy mã, nạp DLL (DllMain), giết tiến trình, gửi/nhận dữ liệu qua mạng và ghi đè báo cáo. Dùng thận trọng.

## 13. Chụp lại ảnh và chạy kiểm tra

1. Chạy kiểm tra toàn bộ:
   ```powershell
   cargo fmt --all -- --check
   cargo check --workspace
   cargo clippy --workspace --all-targets -- -D warnings
   cargo test --workspace
   pnpm lint
   pnpm typecheck
   pnpm test
   pnpm build
   ```
2. Build executable debug: `cargo build --workspace`.
3. Chạy Vite ở cổng 1420: `pnpm dev` (để cửa sổ khác hoặc terminal khác).
4. Chụp lại ảnh Red Team: `node scripts/redteam-shots.mjs`. Script cần cổng 80 rảnh cho listener tạm và ghi ảnh vào `docs/screenshots/redteam/`, sidecar vào `.local/redteam-shot/`.
5. Chụp bộ công cụ cổ điển: `node scripts/native-check.mjs` (ảnh vào `.local/native/`).

Ảnh trong tài liệu này được sinh ngày 28-12-2026 trên Windows 11 x64, WebView2 debug, với `tests/fixtures/sample.txt`, `target/debug/hexscope.exe`, `learning.yar` và hệ thống file cục bộ. Đường dẫn tuyệt đối trong ảnh chỉ là minh họa.
