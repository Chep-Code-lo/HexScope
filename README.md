<h1 align="center">
  <img src="src/assets/mark.svg" alt="" width="32" height="32">
  HexScope
</h1>

<p align="center">
  <strong>Offline Binary Analysis &amp; Inspection Toolkit</strong><br>
  Windows x64 &nbsp;·&nbsp; v0.1.0 &nbsp;·&nbsp; Internal testing
</p>

<p align="center">
  <a href="#run-on-windows">Quick start</a> &nbsp;·&nbsp;
  <a href="#follow-one-byte">Visual walkthrough</a> &nbsp;·&nbsp;
  <a href="#inspect-an-executable">PE inspection</a> &nbsp;·&nbsp;
  <a href="#keyboard-shortcuts">Shortcuts</a> &nbsp;·&nbsp;
  <a href="#development">Development</a>
</p>

HexScope is a read-only desktop app for exploring binary files. Select a byte to see its numeric value, follow a header field to its location on disk, or compare two versions of a file. All analysis runs locally. HexScope never executes the files you open.

[![HexScope showing the same two bytes selected in the Hex Viewer, the x86-64 disassembly and the Data Inspector](docs/screenshots/guide/workbench.png)](docs/screenshots/guide/workbench.png)

*HexScope inspecting its own Windows build. The selected instruction at file offset `0x49E` occupies two bytes, `75 0A`. The Data Inspector shows the first byte as `117` in decimal.*

## Run on Windows

You need **Windows x64** and the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/). The installer expects WebView2 to be present. Once installed, HexScope works offline without an account or API key.

| If you have… | Start here |
| --- | --- |
| A Windows build | Launch `hexscope.exe` directly or run `HexScope_0.1.0_x64-setup.exe`. The current test builds are unsigned. |
| A source checkout | Follow the [development setup](#development) and run `pnpm tauri dev` from the repository root. |

Open files with <kbd>Ctrl</kbd> + <kbd>O</kbd> or drag them from Explorer. Use **Settings → Language** to switch between English and Vietnamese.

## Follow one byte

What changes when you replace the capital `S` in `HexScope` with a lowercase `s`? You can check the same byte three ways with the [sample text](tests/fixtures/sample.txt) and [learning rules](tests/fixtures/learning.yar) in this repository.

### 1. Find the word in hex

Open `sample.txt`, choose **Hex Viewer**, and press <kbd>Ctrl</kbd> + <kbd>F</kbd>. Select **Hex**, enter `53 63 6F 70 65` and press <kbd>Enter</kbd>.

![Hex search highlighting the five bytes of Scope, with the Inspector showing offset 3, ASCII S and UInt8 83](docs/screenshots/guide/find-scope.png)

The five highlighted bytes spell **Scope**. Offsets start at zero, so the `S` is at `0x03`, just after `Hex`. The Inspector reads that byte as `0x53`, decimal `83`, or ASCII `S`.

### 2. Compare two versions

Make a copy named `sample-v2.txt`. In a text editor, change only `HexScope` to `Hexscope` in the copy. Keep the original UTF-8 encoding and line endings.

Open both files in HexScope. With `sample.txt` active, choose **Binary Diff**, select `sample-v2.txt` and click **Compare Files**.

<p align="center">
  <img src="docs/screenshots/guide/one-byte-diff.png" alt="Binary Diff highlighting 53 on the left and 73 on the right, with 57 equal bytes and one changed byte">
</p>

The two files are still 58 bytes long. **One byte changed** from `53` to `73` at offset `0x03`. Binary Diff compares matching offsets, so inserting a byte in the middle can shift every comparison that follows.

### 3. Check the same change with a local rule

In **Rule Manager**, import [`learning.yar`](tests/fixtures/learning.yar). Return to `sample.txt`, open **YARA Scanner**, enable the collection and click **Scan file**. Repeat with `sample-v2.txt`.

![YARA Scanner showing one LocalText match from the learning.yar collection on the original sample](docs/screenshots/guide/local-rule.png)

The `LocalText` rule looks for the exact, case-sensitive string `HexScope`. It matches the original once. The edited copy returns **No matches**. A match alone cannot establish whether a file is safe.

## Inspect an executable

Open a program you built yourself, such as `target/debug/hexscope.exe`. The screenshots below use a Windows PE build of HexScope. Your offsets and section sizes may differ.

### From a header field to its bytes

Choose **Headers → Tree**, expand **DOS**, and select `e_magic`. Click **Hex Viewer** to jump to the two bytes at the start of the file.

![The DOS e_magic field at offset zero has the value 0x5A4D. The little-endian Inspector shows UInt16 23117.](docs/screenshots/guide/pe-header.png)

On disk, `4D 5A` spells `MZ`. Read as a little-endian unsigned 16-bit integer, those same bytes become `0x5A4D`, or `23117`. Switching byte order changes how the Inspector reads the value. The file stays untouched.

### Explore the layout and byte distribution

| Binary Map | Entropy |
| --- | --- |
| [![Proportional map of the PE sections, with .text selected](docs/screenshots/guide/binary-map.png)](docs/screenshots/guide/binary-map.png) | [![Shannon entropy across 9,279 blocks of 4,096 bytes, with a low-entropy region near the end](docs/screenshots/guide/entropy.png)](docs/screenshots/guide/entropy.png) |
| Select a region to locate it in Hex Viewer. Here `.text` occupies about two thirds of the file. | Choose a block size and click **Run**. Drag across a dip or peak to inspect that range in Hex Viewer. |

To reproduce the split view at the top, select a known code region in **Sections**, open **Disassembler**, choose **Decode here**, then enable **Split view**. Selecting an instruction highlights its bytes. Capstone decodes linearly from your starting offset, so verify the instruction boundary before interpreting the result.

## Other tools

| Task | Where to look |
| --- | --- |
| Verify a checksum | **Overview → Calculate hashes** computes MD5, SHA-1, SHA-256 and SHA-512 in one pass. Use MD5 and SHA-1 only for legacy comparisons. |
| Inspect a large file | **Hex Viewer** reads ranges on demand with 64-bit offsets. Choose 8, 16 or 32 bytes per row. [See the final byte of a 5 GiB + 1 byte test file](docs/screenshots/tail.png). |
| Read file structure | **Headers**, **Sections**, **Imports** and **Exports** cover PE32/PE32+, ELF32/ELF64 and thin Mach-O. Unknown formats still open in Hex Viewer. |
| Extract text | **Strings** finds ASCII, UTF-8 and UTF-16 LE/BE text. Set the minimum length and filter before running. Export as TXT, CSV or JSON. |
| Save your place | Use **Workspaces** to save tabs and layout. Attach notes and bookmarks to individual offsets or selected ranges. |
| Share findings | **Reports** exports JSON, HTML or PDF. Use CSV for individual tables. Run the analyses you want to include first. The report flags incomplete results. |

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

- File access is read-only. HexScope has no telemetry, cloud backend or automatic rule downloads. Local SQLite data may include file paths, notes and imported rules. Reports omit full paths by default. Review notes and extracted strings before sharing.
- **YARA-X** accepts files up to 64 MiB and collections up to 256 KiB. Scans share a best-effort 15-second deadline. External includes are disabled.
- **Capstone** supports x86, x86-64, ARM, Thumb and ARM64. Each request decodes up to 512 rows. Choose **Next** to continue. PE resource previews and offline Windows signature checks have [format-specific limits](docs/SUPPORTED_FORMATS.md).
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

- **Using HexScope** · [User guide](docs/USER_GUIDE.md) · [Supported formats](docs/SUPPORTED_FORMATS.md) · [Disassembler](docs/DISASSEMBLER.md) · [YARA-X](docs/YARA.md)
- **Engineering** · [Development](docs/DEVELOPMENT.md) · [Architecture](docs/ARCHITECTURE.md) · [IPC](docs/IPC.md) · [Module registry](docs/MODULES.md) · [Security](docs/SECURITY.md)
- **Project** · [Performance](docs/PERFORMANCE.md) · [Windows verification](docs/audit-phase2/RELEASE_VERIFICATION.md) · [Roadmap](docs/ROADMAP.md) · [Progress](docs/PROGRESS.md) · [Changelog](CHANGELOG.md) · [Contributing](CONTRIBUTING.md)

[MIT license](LICENSE) · [Third-party notices and font licenses](docs/licenses/third-party.txt)
