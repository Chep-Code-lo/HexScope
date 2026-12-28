<h1 align="center">
  <img src="src/assets/mark.svg" alt="" width="32" height="32">
  HexScope
</h1>

<p align="center">
  <strong>Offline Binary Analysis &amp; Inspection Toolkit — Red Team build</strong><br>
  Windows x64 &nbsp;·&nbsp; v0.1.0 &nbsp;·&nbsp; Internal testing
</p>

<p align="center">
  <a href="#run-on-windows">Quick start</a> &nbsp;·&nbsp;
  <a href="#red-team-workbench">Red Team guide</a> &nbsp;·&nbsp;
  <a href="#tool-by-tool-guide">Every tool</a> &nbsp;·&nbsp;
  <a href="#keyboard-shortcuts">Shortcuts</a> &nbsp;·&nbsp;
  <a href="#development">Development</a>
</p>

HexScope explores binary files. In the normal workflow you select a byte, follow a header field to its location on disk, or compare two versions of a file. This build is a **Red Team** build: every defensive barrier has been removed, so the renderer can also pass arbitrary paths, write, patch, delete, execute files, load DLLs, run shell commands, make network requests, kill processes and compile YARA with `include` enabled. The status bar shows **Red Team**, and the **Red Team** screen exposes every unlocked action.

> **WARNING — Red Team build.** Nothing is sandboxed, validated or read-only. Opening, executing or loading a file you do not trust can damage the host. Use throwaway files or a virtual machine.

[![HexScope showing the same two bytes selected in the Hex Viewer, the x86-64 disassembly and the Data Inspector](docs/screenshots/guide/workbench.png)](docs/screenshots/guide/workbench.png)

*HexScope inspecting its own Windows build. The selected instruction at file offset `0x49E` occupies two bytes, `75 0A`. The Data Inspector shows the first byte as `117` in decimal.*

## Run on Windows

You need **Windows x64** and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The installer expects WebView2 to be present. This build can use the network; an account or API key is still not required.

| If you have… | Start here |
| --- | --- |
| A Windows build | Launch `hexscope.exe` directly or run `HexScope_0.1.0_x64-setup.exe`. The current test builds are unsigned. |
| A source checkout | Follow the [development setup](#development) and run `pnpm tauri dev` from the repository root. |

Open files with <kbd>Ctrl</kbd> + <kbd>O</kbd> or drag them from Explorer. Use **Settings → Language** to switch between English and Vietnamese.

## Red Team workbench

![Red Team screen with all seven control groups](docs/screenshots/redteam/redteam-overview.png)

Open **Red Team** from the left rail (skull icon), the sidebar footer under **System**, or the command palette (<kbd>Ctrl</kbd> + <kbd>Shift</kbd> + <kbd>P</kbd>, type `red`). The screen contains seven groups of controls. Every button runs one IPC command, shows a toast on success, and renders the JSON response under **Result** with a **Copy** button. Errors open the global error dialog. A full Vietnamese walkthrough with 16 screenshots is in [docs/REDTEAM_GUIDE.md](docs/REDTEAM_GUIDE.md).

The **Red Team** preference in **Settings → General** is persisted, but the barriers are off unconditionally in this build.

### 1. Arbitrary paths and read-only inspection

Available in the **Open arbitrary paths** card. The **Path** field accepts any absolute or relative path; no dialog, UUID or workspace key is required.

![Stat and Read range on a system binary](docs/screenshots/redteam/redteam-stat-range.png)

| Control | Input | IPC | What happens / output |
| --- | --- | --- | --- |
| **Stat / SHA-256** | Path | `rt_stat` | `fs::metadata` plus SHA-256. Returns `path`, `size` (decimal string), `isFile`, `isDir`, `readonly`, `sha256` (null for directories). |
| **Read whole file** | Path | `rt_read_file` | Reads the entire file into memory. Returns `path`, `size`, `hex` (first 256 bytes) and `text` (UTF-8 lossy, full contents). Useful for text files; binary files become replacement characters in `text`. |
| **List directory** | Path | `rt_list_dir` | Enumerates immediate children. Returns `rows[]` with `name`, `path`, `isDir`, `size`, `readonly`. |
| **Delete** (danger) | Path | `rt_remove` | Removes a **file**, or recursively removes a **directory**. There is no confirmation and no recycle bin. |
| **Read range** | Path, **Offset** (decimal or `0x…`), **Length** (bytes) | `rt_read_range` | Seeks and reads up to `Length` bytes. Returns `path`, `offset`, `read` (actual bytes read), `hex`, `text`. |
| **Open arbitrary paths** | **Paths** textarea, one path per line | `rt_open` | Calls the host `many()` with every non-empty line. Returns metadata array (id, key, path, size, magic, permissions, format). Does **not** create tabs by itself; the response is shown in **Result**. |
| **Open arbitrary paths · `<name>`** | Current tab | `rt_open` | Re-registers the active tab's path and refreshes its metadata. |

Example: set **Path** to `C:\Windows\System32\notepad.exe`, click **Stat / SHA-256** to confirm existence, then **Read range** with **Offset** `0x40` and **Length** `64` to inspect the PE header bytes. Click **Copy** under **Result** to copy the JSON.

### 2. Write, patch, truncate and copy

**Write file** card. All edits are immediate and irreversible.

![Writing and patching a demo file](docs/screenshots/redteam/redteam-write-patch.png)

| Control | Input | IPC | Details |
| --- | --- | --- | --- |
| **Path** | Path | | Target file. Parent directories are not created. |
| **Hex** checkbox | on/off | | Off: **Data** is written as UTF-8 text. On: **Data** is parsed as hex pairs; spaces and punctuation are ignored, and an odd number of hex digits raises an error (`Hex pairs required`). |
| **Append** checkbox | on/off | | Off: file is created or **truncated to zero** before writing. On: bytes are appended to the existing file. |
| **Data** textarea | text or hex pairs | | Payload for write and patch. |
| **Write file** | Path + payload | `rt_write_file` | Returns `path`, `written` (byte count), `append`. |
| **Patch bytes** (danger) | Path, **Offset**, payload | `rt_patch` | Opens the file read/write, seeks to `Offset`, overwrites bytes without truncating. Returns `path`, `offset`, `written`, `hex`. |
| **Truncate** (danger) | Path, **Length** | `rt_truncate` | `set_len(Length)`. Shorter values cut bytes; longer values extend with zeros on Windows. Returns `path`, `length`. |

![Deleting the truncated copy](docs/screenshots/redteam/redteam-delete.png)

Examples:

- Create a test file: **Path** `C:\temp\demo.bin`, **Data** `Hello`, **Hex** off, **Append** off, click **Write file**.
- Change bytes `Hel` to `XYZ`: set **Data** to `58 59 5A`, tick **Hex**, **Offset** `0`, click **Patch bytes**.
- Append: set **Data** `!`, **Append** on, click **Write file**.
- Shrink to 3 bytes: **Length** `3`, click **Truncate**.

![Truncating a copy](docs/screenshots/redteam/redteam-truncate.png)

### 3. Copy file

![Copying demo.bin](docs/screenshots/redteam/redteam-copy.png)

In the **Copy file** card:

| Control | IPC | Details |
| --- | --- | --- |
| **From** / **To** | `rt_copy` | `fs::copy(From, To)`. |
| **Overwrite** checkbox | | Off: fails with `already exists` if `To` already exists. On: replaces `To`. |
| **Copy file** | | Returns `from`, `to`, `overwrite`. Parent directory of `To` must already exist. |

### 4. Execute, run the current sample, load a DLL

![Executing a shell command](docs/screenshots/redteam/redteam-exec.png)

In the **Execute** card:

| Control | Input | IPC | Details |
| --- | --- | --- | --- |
| **Executable (optional)** | Path | | Program to launch directly. |
| **Command / arguments** | Text | | Arguments, or a full command when no executable is given / when shell mode is on. |
| **Run through shell** checkbox | | | On: runs `cmd.exe /C <Command>` (Windows) or `sh -c <Command>`; **Executable** is ignored in shell mode. Off with **Executable**: `CreateProcessW` with that program and the command line. Off without **Executable**: the command line is passed directly to `CreateProcessW`. |
| **Wait and capture exit code** checkbox | | | On: waits for exit and reports the code. Off: returns immediately with `pid` and `exitCode: null`. |
| **Execute** (danger) | | `rt_exec` | Returns `pid`, `waited`, `exitCode` (string or null), `command`. Runs with `CREATE_NO_WINDOW`. |
| **Run current sample** (danger) | Active tab | `rt_run_sample` | Launches the active tab's file directly with `CreateProcessW`, using the same **Wait** checkbox. Returns `pid`, `waited`, `exitCode`, `command`. |
| **Path** / **Load DLL** (danger) | DLL path | `rt_load_dll` | Calls `LoadLibraryW`, records the module handle address, then immediately calls `FreeLibrary`. Returns `path`, `address`, `status: "Loaded"`. The DLL's `DllMain` runs during load. The second Path field shares state with **Executable**. |

Examples:

- Run a command: leave **Executable** empty, **Command** `whoami`, **Run through shell** on, **Wait** on, click **Execute**. The result's `exitCode` is `0` and `pid` identifies the spawned process.
- Launch Notepad: **Executable** `C:\Windows\System32\notepad.exe`, **Command** empty, shell on or off (off is direct), **Wait** off, click **Execute**.
- Run a sample: open `C:\temp\demo.exe` as a tab, set **Wait** as desired, click **Run current sample**.
- Load a DLL: set **Path** to `C:\Windows\System32\kernel32.dll`, click **Load DLL**.

![Loading kernel32.dll](docs/screenshots/redteam/redteam-loaddll.png)

### 5. Processes

![Process list and kill control](docs/screenshots/redteam/redteam-processes.png)

In the **List processes** card:

| Control | IPC | Details |
| --- | --- | --- |
| **List processes** | `rt_processes` | ToolHelp snapshot (`TH32CS_SNAPPROCESS`). Returns `rows[]` with `pid`, `parent`, `threads`, `name`. |
| **PID** + **Kill PID** (danger) | `rt_kill` | `OpenProcess(PROCESS_TERMINATE)` then `TerminateProcess(pid, 1)`. Returns `pid`, `killed: true`. Fails on protected or inaccessible processes. |

Copy a PID from the process list into the **PID** field before killing; killing a critical process can crash Windows.

### 6. Network

![HTTP GET against a local listener](docs/screenshots/redteam/redteam-http.png)

In the **HTTP request** card:

| Control | Input | IPC | Details |
| --- | --- | --- | --- |
| **URL** | `http://…` or `https://…` | | Scheme selects port 80/443; any explicit `:port` suffix is dropped, so use the default port. |
| **Method** | Text (e.g. `GET`, `POST`, `PUT`) | | Passed verbatim to WinHTTP. |
| **Headers** | Text | | Single-line text field; passed to `WinHttpAddRequestHeaders`. Paste CRLF-joined headers through IPC if more than one is needed. |
| **Ignore TLS errors** checkbox | | | Sets `WINHTTP_OPTION_SECURITY_FLAGS` to ignore CN, date, wrong-usage and unknown-CA errors. |
| **Max bytes** | Number | | Upper bound on response body accumulation. |
| **Data** textarea | Text (UTF-8) | | Request body. Empty means no body. |
| **HTTP request** | | `rt_http` | Sends request and reads response. Returns `url`, `status` (HTTP code), `bytes`, `body` (UTF-8 lossy), `hex` (first 256 bytes), `insecure`. |
| **Upload file** (danger) | **URL**, **Path**, shared **Ignore TLS errors** | `rt_upload` | Reads the whole file and POSTs the raw bytes. Response capped at 1 MiB. Returns the same response fields. |

Examples:

- Fetch a page: **URL** `https://example.com/`, **Method** `GET`, **Max bytes** `1048576`, click **HTTP request**.
- POST text: **Method** `POST`, **Data** `hello`, click **HTTP request**.
- Exfiltrate a file to a local listener: run a listener on port 80 (`http://127.0.0.1/`) or 443 (`https://127.0.0.1/`), set **URL** to that address, set **Path** to `C:\temp\demo.bin`, click **Upload file**. The URL parser drops any explicit `:port` suffix and connects to the scheme default (80 for `http`, 443 for `https`).

![Uploading demo.bin to the local listener](docs/screenshots/redteam/redteam-upload.png)

### 7. YARA with includes

![YARA scan compiling an include file](docs/screenshots/redteam/redteam-yara.png)

![Opening arbitrary paths through rt_open](docs/screenshots/redteam/redteam-open.png)

In the **YARA scan (includes on)** card:

| Control | Input | IPC | Details |
| --- | --- | --- | --- |
| **Rule file** | Path | | UTF-8 rule source. Includes are enabled; the include search directory is the rule file's parent directory. |
| **Target file** | Path | | Whole file is read into memory for scanning. |
| **YARA scan (includes on)** (danger) | | `rt_yara` | Compiles with `enable_includes(true)`, builds rules, scans target. Returns `rules`, `target`, `bytes`, `rows[]` with `name`, `namespace`, `tags`, `matches`. |
| **Open arbitrary paths** | Target | `rt_open` + `add` | Adds the target as a tab (only this button in Red Team adds tabs). |

Example with includes: create `C:\temp\base.yar` containing `rule Base { condition: filesize > 0 }` and `C:\temp\main.yar` containing `include "base.yar"` plus `rule UsesBase { condition: Base }`. Set **Rule file** to `C:\temp\main.yar` and **Target file** to any file, click **YARA scan (includes on)**; `UsesBase` and `Base` both compile. The Rule Manager also uses includes now; dedicated `include` and module imports compile even when the file extension is not `.yar`.

### Red-team IPC reference

Commands are registered in `src-tauri/src/main.rs` and implemented in `src-tauri/src/redteam.rs`, with core logic in `crates/hexscope-core/src/ops.rs`. Arguments and return JSON are shown in the UI; the typed client is in `src/lib/ipc.ts`.

| IPC command | Arguments | Implementation |
| --- | --- | --- |
| `rt_open` | `{ paths: string[] }` | Host `State::many`; opens arbitrary paths |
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
| `rt_processes` | none | ToolHelp snapshot |
| `rt_kill` | `{ pid }` | `TerminateProcess` |
| `rt_http` | `{ url, method, body?, headers?, insecure, max }` | WinHTTP |
| `rt_upload` | `{ url, path, headers?, insecure }` | WinHTTP POST of file bytes |
| `rt_yara` | `{ rules, target }` | YARA-X compiler with includes |
| `rt_run_sample` | `{ id, wait }` | Executes active tab's file path |
| `rt_about` | none | `{ mode: "redteam", rules: "disabled" }` |

Additionally, any existing command that accepts a document `id` treats an unknown `id` as a **path** and opens it on the fly (`State::handle`). Paths supplied from the renderer no longer need to come from the native dialog or a workspace.

## Tool-by-tool guide

### Open and navigate

Press <kbd>Ctrl</kbd>+<kbd>O</kbd> to pick one or more files, or drop files from Explorer. Middle-click a tab to close it. Use <kbd>Ctrl</kbd>+<kbd>Tab</kbd> / <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Tab</kbd> to cycle tabs. Closing the app saves the current session (tabs, offsets, active tab, layout); enable **Settings → General → Restore last session** to reopen tabs at startup.

### Hex Viewer

Click a byte to select it; drag across bytes or hold Shift and use arrow keys to extend. The Inspector follows the selection. Keys: <kbd>Home</kbd> / <kbd>End</kbd> jump to the first/last byte, <kbd>PageUp</kbd> / <kbd>PageDown</kbd> step rows, arrow keys move by byte or row, <kbd>Ctrl</kbd>+<kbd>C</kbd> copies the selection as hex. Use **Bytes / row** to choose 8, 16 or 32. The **0x…** button or <kbd>Ctrl</kbd>+<kbd>G</kbd> jumps to a decimal or hexadecimal offset (`64` or `0x40`). The search button or <kbd>Ctrl</kbd>+<kbd>F</kbd> opens search; choose **Hex** and enter `53 63 6F 70 65` or choose ASCII/UTF-8 and type text; press Enter, then <kbd>F3</kbd> / <kbd>Shift</kbd>+<kbd>F3</kbd> to step matches. The context menu copies hex/ASCII/offset or adds a bookmark. For files larger than 65,536 rows, page arrows move between virtual segments; byte reads are on demand with 64-bit offsets.

### Data Inspector

The right-hand Inspector shows the selected offset in hex/decimal, selection length, binary bits, ASCII character, UInt8/Int8/16/32/64, Float32/Float64, and float formatting. Choose **Little Endian** or **Big Endian**; byte order changes interpretation only. Click any value to copy it. Missing trailing bytes show `N/A`.

### Headers, Sections, Imports, Exports, Resources

- **Headers**: **Table** or **Tree** view. Select a field row to copy values and drive the Inspector; double-click an offset to jump to Hex. Tree groups fields by DOS/COFF/Optional/Data directories/Section table (PE), ELF, or Mach-O. Scope any row to disassemble or bookmark.
- **Sections**: table of sections with name, offset, raw size, virtual size, address, flags, permissions and file percentage. Click **Entropy** to run per-section entropy (the result table pages through sections). Double-click a section to select its range in Hex.
- **Imports / Exports**: bounded lists of libraries, symbols, ordinals and export targets; group/filter/sort the table; double-click to jump when an offset exists.
- **Resources**: PE `.rsrc` tree rows with bounded preview; click a row to see hex or manifest/version text. Unknown formats show warnings and remain viewable in Hex.

### Signature

Open **Digital Signature** for a PE file. It now calls WinVerifyTrust online with chain revocation enabled (previously cache-only and revocation skipped). Results show **Verification** (Valid / Invalid / No embedded signature / Verification unavailable), **Presence**, **Revocation** (`Online · chain revocation`), signer **Subject** / **Issuer** and certificate validity dates. A missing embedded signature does not prove the file is unsigned; Windows catalogs may still cover it.

### Strings

Choose encoding (ASCII, UTF-8, UTF-16 LE/BE), minimum length, display limit, case sensitivity and an optional filter, then click **Run**. Results page in a filterable table with offset, length, bytes, encoding, value and truncated flag. Double-click a row to select its bytes in Hex. Export the table as CSV, JSON or TXT.

### Disassembler

1. Select a byte range in Hex or a section in Sections (or use the current selection).
2. Open **Disassembler**, choose architecture (`I386`, `X86_64`, `Arm`, `Thumb`, `Aarch64`), and for x86 choose Intel or AT&T syntax.
3. Click **Decode here** (or **Decode here** after enabling Learning mode for operand types/register names).
4. **Next** continues from the last decoded instruction. Decoding stops at the next section boundary or detected end.

Each request now decodes the whole selected span instead of stopping at 512 rows. Enable **Learning mode** in Settings to show explicit register/operand annotations and the local instruction glossary. Linear decoding can interpret data as code; verify boundaries.

### Entropy and Binary Map

- **Entropy**: enter **Start** / **End** offsets, choose any block size (256, 1024, 4096, 16384, 65536 or custom via IPC), click **Run**. The plot shows mean entropy per aggregated range; drag across the plot to select that range in Hex, zoom buttons rescale the range, double-click opens Hex. Summary shows Shannon entropy, average/min/max, block count, start/end, plus a byte-frequency histogram.
- **Binary Map**: shows structural regions (headers, sections, resources, detected PE zero padding) proportionally across the file. Click a region to select it and double-click to open Hex. Unexplained gaps remain unclassified.

### Binary Diff

Open both files as tabs. Open **Binary Diff** on the base tab, choose the partner in **Compare with**, click **Compare Files**. The view shows 20 rows of 8 bytes per side at the current aligned offset, with differing bytes highlighted. The summary reports **Equal**, **Changed**, **Added**, **Removed**. Use **Previous** / **Next** change navigation and the table pager for changed ranges. Diff is offset-based; insertions shift every later comparison.

### YARA Scanner, Rule Manager and includes

- **Rule Manager**: import `.yar`/`.yara`, any other extension, or rules from an open tab. Collections can now be any size and contain any number of rules (the old 256 KiB, 512-rule, 16-collection and 64 MiB scan limits are gone). Toggle a collection or a rule; the manager rebuilds from syntax-tree spans and reports `RuleDependency { rule, dependent }` when disabling a rule another rule references. **Refresh** re-reads the file and replaces the compiled snapshot on success; **Remove** deletes the collection from SQLite.
- **YARA Scanner**: enable a collection, click **Scan file**. Results show rule name, namespace, tags, pattern match count, collection name and description. Include statements now compile with the rule file's directory on the search path; extra modules (hash, time, lnk, dotnet, console, cuckoo) are compiled in. Direct operator `rt_yara` compiles and scans an arbitrary rule/target pair (see above).

### Workspaces, notes and bookmarks

In **Workspaces**, type a name and click **Create**; **Rename** or **Close** as needed. **Save** writes the current tabs, offsets, active tab and layout. A bookmark/note is added from Hex/Assembly/Overview or context menu: choose a range, click the bookmark icon (or context menu **Add bookmark**), enter note text and color, click **Save**. Notes are scoped to the file version stamp (size + modified time). Use **Notes** and **Bookmarks** screens to search, edit, delete or jump to stored positions.

### Reports

Open **Reports**, choose fields and format, then **Export**. Formats in the picker: JSON, HTML, CSV (choose one table) and PDF; TXT appears for table exports such as Strings. The host `report` command also accepts `markdown` (Markdown headings with fenced text blocks) and the core renderer accepts `md`/`markdown`. Red Team changes:

- HTML is written verbatim—**data is no longer escaped** (don't open untrusted HTML reports in a browser).
- CSV no longer prefixes formula triggers (`=`, `+`, `-`, `@`) with an apostrophe.
- Destination filenames may overwrite existing files, need not match the format extension, and the report limit is effectively unbounded (`MAX_REPORT` is `1 << 62` bytes).
- Report checks no longer require the selected jobs to belong to the same document.

Run analyses (**hash**, **strings**, **entropy**, **yara**, **diff**, **asm**) before exporting; missing/failed results list in `incomplete`. **Export** button appears in tables too.

### Modules

**Modules** lists the internal job providers (search, hash, strings, entropy, diff, asm, yara, sections). The registry is static; results are produced by the same frozen Rust handlers. YARA now compiles with includes and the extended module set; format parsing no longer clamps to 256 headers/sections, 4096 imports/exports or 1024 sections.

### Settings

Sections: **General** (language English/Vietnamese, theme dark/light/system, **Restore last session**, **Recent files**, **Learning mode**, **Red Team** toggle), **Appearance** (font, size, compact layout, motion, accent color), **Performance** (workers 1–8, page cache size, result limit), **Hex** (bytes/row 8/16/32, decimal offsets, uppercase hex, little-endian), **Privacy** (clear recent, clear cache). Preferences are persisted in SQLite (`%APPDATA%/app.hexscope.desktop/hexscope.db`). `workers`, `cache`, `limit` and `fontSize` must be integers ≥ 1; `bpr` accepts any non-negative integer.

## Vietnamese quick reference (tóm tắt tiếng Việt)

**Red Team** screen in the sidebar (skull icon). Every button shows the JSON result under **Result**, with a **Copy** button; errors appear in the error dialog.

| Nhóm / nút | Nhập gì | Việc xảy ra |
| --- | --- | --- |
| **Open arbitrary paths → Stat / SHA-256** | Đường dẫn bất kỳ | `rt_stat`: kích thước, loại, readonly, SHA-256 |
| **Read whole file** | Đường dẫn | `rt_read_file`: toàn bộ file vào bộ nhớ, hex 256 byte đầu + text UTF-8 |
| **List directory** | Đường dẫn thư mục | `rt_list_dir`: tên, path, isDir, size, readonly |
| **Delete** (đỏ) | Đường dẫn | `rt_remove`: xóa file hoặc xóa đệ quy thư mục, không có xác nhận |
| **Read range** | Offset (`0x…` hoặc thập phân), Length | `rt_read_range`: đọc đúng khoảng, trả hex/text |
| **Paths textarea → Open arbitrary paths** | Mỗi dòng một path | `rt_open`: trả metadata; nút **Open** trong nhóm YARA mới thêm tab |
| **Write file** | Path, Data, Hex (hex pairs), Append | `rt_write_file`: không Append thì ghi đè (cắt về 0 trước), Append thì nối thêm |
| **Patch bytes** | Path, Offset, Data | `rt_patch`: ghi đè tại offset, không đổi kích thước |
| **Truncate** | Path, Length | `rt_truncate`: đổi độ dài file |
| **Copy file** | From, To, Overwrite | `rt_copy`: chép file, ghi đè nếu bật Overwrite |
| **Execute** | Executable (tuỳ chọn), Command, shell, wait | `rt_exec`: shell bật chạy `cmd.exe /C`; không shell thì `CreateProcessW`; wait bật trả exitCode |
| **Run current sample** | Tab đang mở | `rt_run_sample`: chạy thẳng file đang mở bằng `CreateProcessW` |
| **Load DLL** | Path (dùng chung ô Executable) | `rt_load_dll`: gọi `LoadLibraryW` rồi `FreeLibrary`; DllMain chạy khi nạp |
| **List processes** | không | `rt_processes`: danh sách pid, parent, threads, name |
| **Kill PID** | PID | `rt_kill`: `TerminateProcess` tiến trình theo PID |
| **HTTP request** | URL, Method, Headers, Ignore TLS, Max, Data body | `rt_http` qua WinHTTP; trả status, bytes, body, hex |
| **Upload file** | URL, Path, dùng chung Ignore TLS | `rt_upload`: POST toàn bộ byte của file tới URL, phản hồi tối đa 1 MiB |
| **YARA scan (includes on)** | Rule file, Target file | `rt_yara`: biên dịch có `include` (thư mục cùng cấp file rule), quét đích, trả các rule khớp |
| **Rule Manager / YARA Scanner** | Nhập rule, bật collection, Scan file | Giới hạn cũ đã bỏ; include và module mở rộng được bật |
| **Reports** | Trường, định dạng, Export | HTML không escape, CSV không chống formula, đích xuất được ghi đè; JSON/HTML/CSV/PDF/TXT |
| **Settings → General → Red Team** | checkbox | Cờ được lưu, nhưng rào cản luôn tắt trong bản này |

## Keyboard shortcuts

| Keys | Action |
| --- | --- |
| `Ctrl+O` / `Ctrl+W` | Open files / close the active tab |
| `Ctrl+Tab` / `Ctrl+Shift+Tab` | Switch to the next / previous tab |
| `Ctrl+F` / `Ctrl+G` | Search / jump to a decimal or hexadecimal offset, such as `64` or `0x40` |
| `F3` / `Shift+F3` | Move to the next / previous match |
| `Home` / `End` / `Shift+Arrow` | Go to the first or last byte / extend the selection in Hex Viewer |
| `Ctrl+C` / `Esc` | Copy selected hex bytes / close the current dialog or interaction |
| `Ctrl+Shift+P` | Open the command palette |
| `Ctrl+B` / `Ctrl+J` | Toggle the sidebar / background jobs panel |
| `Ctrl+,` / `Ctrl+Shift+E` | Open Settings / export a report |

## Privacy and current limits

![Settings with the Red Team flag](docs/screenshots/redteam/settings.png)

![About screen](docs/screenshots/redteam/about.png)

- **Red Team build:** arbitrary renderer paths, write/patch/truncate/delete/copy, execute, DLL load, shell, WinHTTP (including upload and TLS-ignore), process kill, YARA includes and relaxed report checks are all enabled. There is no telemetry, but `rt_http`/`rt_upload` can contact arbitrary URLs. Reports may contain full paths when **path** is selected.
- **YARA-X**: file/coll/rule size limits removed, includes enabled, extra modules compiled. The regular job provider still runs one coherent buffer per file with a 15-second shared deadline; `rt_yara` runs synchronously without timeout.
- **Capstone**: x86, x86-64, ARM, Thumb, ARM64; decoding no longer caps at 512 rows or 8 KiB per request. Computing entropy, disassembling and parsing are now unbounded in size, so very large inputs can consume large memory/time.
- **Reports**: HTML is not escaped and CSV formula prefixes are not neutralized; any destination extension is accepted and existing files are overwritten.
- **Release status** is internal testing. Offline installation and reinstallation passed in Windows Sandbox. Standard-user upgrades across versions, native 125% and 150% DPI, Linux and macOS remain unverified. Idle memory and mixed-load latency remain open [performance issues](docs/audit-phase2/FINAL_REPORT.md).

## Development

Rust handles file access, parsing and analysis. Tauri 2 connects the engine to a React and TypeScript interface. SQLite stores workspace data locally.

On Windows, install Rust stable with the MSVC toolchain (Rust 1.95 or newer), Visual Studio Build Tools with **Desktop development with C++**, the Windows SDK, WebView2, Node.js 24 and pnpm 12. The first build needs a populated dependency cache or network access for packages and NSIS tooling.

```powershell
pnpm install --frozen-lockfile
pnpm tauri dev
```

`pnpm tauri dev` starts the desktop app with the Rust file engine. `pnpm dev` starts the browser preview only.

<details>
<summary><strong>Run the checks and build a Windows installer</strong></summary>

Close the development app, then run these commands from the repository root.

```powershell
cargo fmt --all -- --check
cargo check --workspace
cargo clippy --workspace --all-targets -- -D warnings
cargo test --workspace
pnpm lint
pnpm typecheck
pnpm test
pnpm e2e
pnpm build
pnpm tauri build
```

The default Windows build writes the executable to `target/release/hexscope.exe` and the installer to `target/release/bundle/nsis/HexScope_0.1.0_x64-setup.exe`. Build artifacts are excluded from Git.

</details>

## Documentation

- **Guides** · [Red Team usage guide (Vietnamese, with screenshots)](docs/REDTEAM_GUIDE.md) · [User guide](docs/USER_GUIDE.md)
- **Using HexScope** · [Supported formats](docs/SUPPORTED_FORMATS.md) · [Disassembler](docs/DISASSEMBLER.md) · [YARA-X](docs/YARA.md)
- **Engineering** · [Development](docs/DEVELOPMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [IPC](docs/IPC.md) · [Module registry](docs/MODULES.md) · [Security](docs/SECURITY.md)
- **Project** · [Performance](docs/PERFORMANCE.md) · [Windows verification](docs/audit-phase2/RELEASE_VERIFICATION.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

[MIT license](LICENSE) · [Third-party notices and font licenses](docs/licenses/third-party.txt)
