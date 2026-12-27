# Performance measurements

## Environment and method

2026-12-27, Windows 11 Pro 10.0.26300 x64, Intel Core Ultra 5 125H, 18 logical processors, approximately 32 GB installed RAM, Rust 1.100.1 MSVC, HexScope 0.1.0. Storage type and SSD cache state were not independently verified. Development tools were also running. No OS cache flush or cold-boot isolation.

Build with cargo build --release --workspace --example profile. Run target/release/examples/profile.exe from a workspace with more than 6 GiB free. The temporary files contain 8 KiB of 0x90 followed by zero-filled space created via set_len. They measure I/O and computation on a highly uniform input. They do not model packed or high-cardinality data. No binary is executed. File creation is outside timing.

## Rust Core, optimized build, milliseconds

Open includes metadata, magic and a 64 KiB range, averaged over ten sequential opens. Tail is a single direct 64 KiB read. The other columns each cover one run. Hash includes MD5, SHA-1, SHA-256, SHA-512 and overall entropy. Entropy uses 4096-byte blocks with aggregation. ASCII scans all input. Capstone includes engine setup and formatting 512 x86-64 instructions. YARA-X uses tests/fixtures/learning.yar. Rule import with compilation and SQLite took 17.101 ms in one run.

| MiB | Open | Tail | Hash | Entropy | ASCII | YARA-X | Capstone |
|---:|---:|---:|---:|---:|---:|---:|---:|
|1|1.387|0.164|14.214|4.343|11.048|2.673|2.553|
|10|1.241|0.096|141.015|37.005|101.325|17.178|2.491|
|100|1.438|0.137|1377.311|249.456|1123.490|over cap|2.927|
|1024|1.595|0.184|13829.408|2912.466|11910.699|over cap|2.843|
|5120|1.701|0.147|72060.960|13813.609|58952.285|over cap|2.084|

## Desktop

- Release build, one launch, scripts/idle.ps1. The OS exposed a main window handle after 992 ms. This does not measure first meaningful paint. After an 8 s wait the seven-process tree had 436.27 MiB summed working set and 208.61 MiB private memory. The second sample had 436.72 and 208.70 MiB. The working-set sum can count shared pages more than once. CPU increased by 0.0625 CPU seconds over 12.523 seconds, or 0.0277% normalized to 18 processors. The memory goal was missed.
- Development WebView2, single run in scripts/native-check.mjs, sample text, a roughly 59 MiB PE and a temporary 5 GiB + 1 file. End key to visible A5 at offset 5368709120 took 72.7 ms. This includes automation and loaded-file navigation. It does not measure opening the file.
- Synthetic scrolling added 24 pixels per requestAnimationFrame for 90 frames. Mean and 95th-percentile intervals were 13.50 / 26.40 ms for hex, 18.47 / 54.70 ms for assembly, 12.33 / 33.90 ms for the hex pane in horizontal split. Render scheduling, display refresh rate, engineering instrumentation and WebView2 throttling affect the numbers. These are not proof of sustained 60 FPS.

## Follow-up measurements on the same host

All samples below are from 0.1.0 development iterations on the same day. The debug harness opened four files including the project's own PE, a text fixture, a rule collection, and the 5 GiB + 1 byte tail fixture. Each cell below is the mean / p95 interval in ms for 90 synthetic scroll steps. End measures the time from the key press to seeing the expected last byte. The host was also used for development and build work.

| Debug WebView2 run | Hex | Assembly | Split | End (ms) |
| --- | ---: | ---: | ---: | ---: |
| Before memoizing rows and sharing table context menu | 16.35 / 50.20 | 29.55 / 64.00 | 30.26 / 77.00 | 103.18 |
| After changes | 8.24 / 9.90 | 11.76 / 20.30 | 12.62 / 16.70 | 73.46 |
| With tree and workspace regression checks | 8.24 / 9.90 | 12.69 / 19.00 | 12.53 / 15.60 | 60.01 |
| With diff navigation | 8.25 / 9.20 | 8.39 / 9.70 | 8.18 / 9.70 | 48.89 |
| With IPC probe | 8.21 / 9.40 | 12.96 / 20.60 | 13.02 / 17.70 | 72.11 |

The IPC probe measured 30 consecutive 64 KiB reads after one warm-up, using a separate handle on a 59.79 MiB debug PE through the typed invoke client. It bypassed the renderer page cache. Median 5.90 ms, p95 10.20 ms. Includes Rust validation, disk or OS cache reads, binary IPC transfer and WebView scheduling. It is not an isolated serialization benchmark.

A second standalone release launch exposed a window handle at 971 ms. In the seven-process tree, summed working sets were 432.84 and 433.33 MiB, private bytes were 207.55 and 207.68 MiB, normalized idle CPU was 0.0139% over 12.514 s. A separate attempt while a debug WebView was active exited before measurement and was excluded. Test programs were then run sequentially. The release renderer uses Motion's smaller animation entry point for toast transitions and loads Diff and Charts on demand. The main JavaScript bundle went from 609.17 kB to 495.90 kB before gzip during these changes.

## Multiple open tabs and process-tree memory

Two Windows debug runs used `HEXSCOPE_MEASURE_TREE=1` with the same native test script, 19 screenshot checkpoints per run, and eight processes observed at each checkpoint. Each sample was taken after a screen transition and a screenshot. Four tabs were initially open. The large file was closed before the workspace round trip and Settings. Group totals below use private bytes in MiB.

| Checkpoint | Full notice textarea | Paged notices |
| --- | ---: | ---: |
| Overview | 292.59 | 287.32 |
| Hex | 320.09 | 311.44 |
| Assembly | 359.04 | 362.71 |
| Split | 389.96 | 405.94 |
| Binary Map | 413.55 | 415.01 |
| YARA results | 344.48 | 318.75 |
| Diff | 361.95 | 335.53 |
| 5 GiB tail | 368.13 | 345.00 |
| Settings | 421.65 | 348.91 |
| About with license text | 510.06 | 352.19 |

The largest sampled totals were 510.06 and 415.01 MiB private, 801.80 and 675.50 MiB summed working set. These are sampled maxima and can miss short peaks. The final transition rose 88.41 MiB in the first run and 3.28 MiB in the second. The new control renders 120 lines at a time and the test searched for the YARA-X notice. The prior test displayed the whole archive. These observations include WebView2 garbage collection, process changes, debug automation and timing effects. They do not isolate the effect of the UI change. Use the release idle measurements separately. The main bundle after this change is 496.87 kB before gzip.

## Packaged build check

The final 2026-12-27 Windows x64 executable was also launched with the Vite server stopped. WebView2 opened Home, the bundled license text and Settings using local application resources. In a separate run without the automation port, scripts/idle.ps1 observed a main window handle at 985 ms. The seven-process tree had 434.73 / 435.25 MiB summed working set and 210.46 / 210.61 MiB private bytes. System-normalized CPU was 0.0279% over 12.452 seconds. This is one observed run of the delivered build. The process-tree memory objective remains unmet.

## Targets still under evaluation

Cold start under 2 s, first meaningful byte for 1 GiB within 1 s on NVMe, idle CPU below 1%, total idle memory under 180 MB, and smooth 60 FPS scrolling. Measure repeated launches, individual IPC round trips, peak memory, real content, high match counts, and longer idle intervals on an otherwise quiet machine. No threshold is used as a correctness shortcut.

## Decisions

Streaming uses a reusable 256 KiB buffer. Hex paging uses 64 KiB blocks and one adjacent prefetch. Virtual scrolling segments are capped at 65,536 rows to avoid CSS layout limits. The byte cache defaults to 8 MiB. Searching preserves overlapping hits at chunk boundaries. The Vite watcher and Tailwind source scan exclude build output and large fixture directories after an observed development-server stall during a multi-GiB benchmark. No frontend runtime processing uses Node.js.
