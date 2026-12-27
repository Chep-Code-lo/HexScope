# Kiểm tra Hex Viewer, Assembly và các bảng dữ liệu

Ngày 27-12-2026. Đối chiếu với mã nguồn tại `5304b1a`. Có 10 phát hiện đã sửa ở frontend, gồm 4 P0, 4 P1 và 2 P2. Từng mục phân biệt bằng chứng đọc mã với kết quả chạy test. Các thay đổi giữ nguyên Capstone, YARA-X, thuật toán phân tích, dung lượng cache mặc định 8 MiB và trang 64 KiB.

## Phạm vi xác minh

Đã chạy lệnh sau trong workspace sau khi sửa.

```sh
pnpm exec vitest run src/components/Data.test.tsx src/features/hex/cache.test.ts src/features/viewers.test.tsx --maxWorkers=1
```

Kết quả là **20/20 test đạt** trong 37,59 giây, gồm 19 test mới và 1 test cache đã có. ESLint các tệp TypeScript liên quan và `git diff --check` trong phạm vi viewer đều đạt. Thời gian chạy test phụ thuộc tải máy và không dùng để tính cải thiện hiệu suất.

| Ký hiệu | Bộ test | Phạm vi |
| --- | --- | --- |
| D | [Data.test.tsx](../../src/components/Data.test.tsx) | 3 test về chọn hàng, khoảng byte và dựng bảng với TanStack Virtual |
| C | [cache.test.ts](../../src/features/hex/cache.test.ts) | 7 test về LRU, đọc qua ranh giới trang, IPC đang chờ và vòng đời cache |
| V | [viewers.test.tsx](../../src/features/viewers.test.tsx) | 10 trường hợp về định vị, đồng bộ giao diện, hủy tác vụ, Diff và Binary Map |

Các test dùng jsdom và mô phỏng phản hồi IPC để kiểm soát thứ tự hoàn thành, độ dài và lỗi. Chúng không đo RAM tiến trình, thời gian dựng khung hình, độ trễ Tauri thật hay khả năng hủy tức thời của engine. Xem [báo cáo tổng hợp](OPTIMIZATION_REPORT.md) để đối chiếu phép đo độc lập.

## V01 · P0 · Sao chép sai bản ghi sau sắp xếp hoặc lọc

- **Vị trí** — `src/components/Data.tsx`, `Table`, các biến `multi`, `filtered`, `chosen` và menu ngữ cảnh.
- **Bằng chứng và nguyên nhân** — Bản gốc lưu chỉ số hàng rồi tra lại bằng `filtered[i]`. Nếu chọn Zeta ở dòng đầu trước khi sắp xếp Alpha lên trên, chỉ số 0 chuyển sang Alpha. Đổi trang cũng tái sử dụng chỉ số. Trong split view, dấu chọn nội bộ có thể cùng tồn tại với vị trí Hex mới.
- **Tác động** — Người dùng có thể sao chép dòng khác với nội dung đã chọn, hoặc nhìn thấy nhiều vị trí được đánh dấu sau khi dịch con trỏ.
- **Đã sửa** — Dùng định danh đối tượng hàng, loại hàng đã rời danh sách, xóa menu không còn hợp lệ và bỏ lựa chọn cục bộ khi con trỏ Hex chuyển đi. Giữ thứ tự lựa chọn khi chọn nhiều hàng.
- **Xác minh** — D đạt `copies the selected record after sorting, drops filtered and replaced records`. Test D về khoảng 64-bit cũng kiểm tra thao tác đổi vị trí từ ngoài bảng. Chưa đo clipboard hệ điều hành với mọi tổ hợp Ctrl và Shift.

## V02 · P0 · Mất khoảng byte hoặc nhảy tới vị trí cũ

- **Vị trí** — `src/components/Data.tsx`, `Table` và `DataRow`. `src/features/StructureTree.tsx`, `choose` và `jump`. Hàm chung mới nằm ở `src/lib/rowRange.ts`.
- **Bằng chứng và nguyên nhân** — Trước đây click thường tính khoảng, còn double-click và menu ngữ cảnh gọi `select(id, offset)` nên mất độ dài. Tree kiểm tra sự hiện diện của offset trước khi mở Hex, dù lần chọn trước đó đã bỏ qua một offset ngoài file.
- **Tác động** — Một trường nhiều byte có thể thành bookmark một byte. Khi gặp offset không ánh xạ được, giao diện có thể chuyển sang Hex tại vị trí trước đó.
- **Đã sửa** — Dùng chung `rowRange` trên mọi đường chọn và nhảy. Giữ phép tính bằng BigInt, dùng số byte cho chuỗi Unicode, chặn offset không hợp lệ. Nếu chỉ điểm đầu hợp lệ, giữ một byte tại đó thay vì tạo khoảng vượt cuối file.
- **Xác minh** — D đạt `preserves a 64-bit field range on double-click and maps byte lengths for Unicode`, gồm offset lớn hơn 2⁵³, UTF-16 LE, offset âm, thiếu hoặc bằng kích thước file. Đường menu ngữ cảnh và cây được đối chiếu bằng mã dùng chung, chưa có test tương tác riêng cho từng đường.

## V03 · P0 · Inspector ghép nhãn mới với giá trị trước đó

- **Vị trí** — `src/features/hex/Hex.tsx`, `Inspector`.
- **Bằng chứng và nguyên nhân** — Dữ liệu cũ chỉ bị xóa bằng `set({})` sau khi React commit. Trong lần cập nhật đầu tiên của tài liệu, offset hoặc thứ tự byte mới, nhãn có thể thay đổi trong khi giá trị còn thuộc yêu cầu cũ.
- **Tác động** — Có thể đọc hoặc sao chép cách diễn giải byte của vị trí khác.
- **Đã sửa** — Mỗi kết quả mang ID tài liệu, offset và thứ tự byte. Chỉ hiển thị khi cả ba khớp ngay lúc render. Trong khi chờ, hiển thị trạng thái tải và loại phản hồi của yêu cầu đã hết hiệu lực.
- **Xác minh** — V đạt `never commits one document's inspector values under another document's offset`. Test dùng `useLayoutEffect` đọc DOM ngay sau commit khi chuyển A → B → C rồi cho B trả về muộn. Test chưa duyệt toàn bộ tổ hợp endian và kiểu số.

## V04 · P0 · Binary Diff có thể trình bày byte của cặp cũ

- **Vị trí** — `src/features/Diff.tsx`, `Diff`, hiệu ứng nạp byte, `jump`, `seek` và xử lý cuộn.
- **Bằng chứng và nguyên nhân** — Mảng byte của hai phía thiếu định danh. Khi đổi file bên phải hoặc offset, bản gốc dựng tiêu đề mới rồi mới gọi `load([])` trong effect. Nhánh lỗi không kiểm tra vòng đời. Lệnh tìm chênh lệch có thể trả về sau khi job bị thay thế.
- **Tác động** — Dữ liệu, vùng tô sáng hoặc lần nhảy có thể thuộc cặp so sánh trước đó. Cuộn ngang với deltaY bằng 0 còn làm giảm offset.
- **Đã sửa** — Khóa kết quả theo hai ID tài liệu và offset đầu. Loại phản hồi cũ, đối chiếu job khi tìm chênh lệch và chặn tài liệu đã được đánh dấu thay đổi. Chỉ dịch cửa sổ dữ liệu tại biên cuộn dọc.
- **Xác minh** — V đạt `hides old diff bytes as soon as the partner changes and ignores a stale right side`. Khi A/B → A/C → A/B, C trả về muộn không thay thế byte của B. Test nhận đúng ba yêu cầu đọc. Cần dựa vào kiểm tra desktop riêng cho bánh xe chuột và touchpad thật.

## V05 · P1 · Kết quả tìm kiếm muộn ghi đè lựa chọn mới

- **Vị trí** — `src/features/hex/Hex.tsx`, `Hex.search`, `show`, `next` và cleanup theo ID tài liệu.
- **Bằng chứng và nguyên nhân** — Mã cũ chỉ cấp số thứ tự khi tải trang kết quả. Nếu rời Hex trong lúc chờ `run`, job vẫn có thể hợp lệ vì tài liệu còn mở. Khi hoàn thành, `show` có thể gọi `select` trên tài liệu đang được xem ở module khác.
- **Tác động** — Inspector và vị trí lưu trong phiên bị dịch chuyển ngoài thao tác của người dùng.
- **Đã sửa** — Kiểm tra thế hệ yêu cầu từ lúc bắt đầu tìm kiếm đến lúc nhận trang. Khi rời viewer, vô hiệu hóa thế hệ cũ. Gắn bộ đếm kết quả với job tương ứng và kiểm tra ID trước khi báo lỗi.
- **Xác minh** — V đạt `does not apply a late search after leaving Hex Viewer`. Sau khi unmount và đổi lựa chọn, test cho job cũ hoàn thành, xác nhận không tải thêm trang và không thay offset. Việc thực thi hoặc hủy job trong Rust thuộc phạm vi kiểm tra backend.

## V06 · P1 · LRU không giới hạn các lượt đọc đang chạy

- **Vị trí** — `src/features/hex/cache.ts`, `PageCache.get`, `range`, `clear` và `resize`.
- **Bằng chứng và nguyên nhân** — Bản gốc đặt cả Promise chưa xong vào LRU. Với dung lượng một trang, A → B → A có thể phát hai lần đọc A. Lỗi từ A cũ xóa khóa vô điều kiện, kể cả sau khi tạo lại yêu cầu. Giới hạn số khóa trong LRU không giới hạn số IPC đã gửi. Nhánh ghép trang cũng chưa kiểm tra độ dài phản hồi.
- **Tác động** — Khi nhảy xa liên tục, yêu cầu trùng có thể tích tụ. Một phản hồi ngắn bất thường có thể để lại byte 0 trong vùng ghép đã cấp phát. Chưa có bằng chứng native trả byte thiếu trong thực tế.
- **Đã sửa** — Tách trang hoàn tất khỏi yêu cầu đang đọc. Dùng chung Promise theo tài liệu và trang. Kiểm tra đúng lượt đọc trước khi ghi hoặc xóa. Giới hạn 6 IPC đồng thời và 48 lượt chờ, trả lỗi rõ ràng nếu đầy. Khoảng 1 MiB chưa căn trang có thể chạm 17 trang, do đó hàng đợi đủ cho hai lần sao chép và các vùng đang xem. Khi đóng, loại lượt chờ và bỏ kết quả đang bay. Từ chối phản hồi sai độ dài, bỏ qua vùng rỗng và kiểm tra dung lượng cache.
- **Xác minh** — C đạt cả 7 test, gồm `deduplicates in-flight pages independently of the finished-page LRU`, `does not let a failure before clear evict a replacement request`, `caps concurrent reads, discards old completions and cancels queued reads on close`, `preserves actual bytes at an unaligned 5 GiB boundary and rejects truncated IPC`, `evicts old pages, isolates documents and fetches distant bytes directly`, `bounds a burst of distant reads and releases queued document references` và `releases all cached pages after 100 document lifecycles with distant reads`.
- **Giới hạn** — Trong 55 yêu cầu mô phỏng, 6 lượt đã gửi, 48 lượt chờ, 1 lượt nhận RangeError. Sau clear, 54 lượt không còn hợp lệ. Qua 100 vòng với 4 lượt đọc xa mỗi vòng, số trang đã lưu về 0 sau từng lần đóng. Đây là số đối tượng cache quan sát được. Chưa thể suy ra mức giảm RAM hoặc hủy một IPC đã chuyển sang Rust. Các ngưỡng mới là giới hạn tài nguyên, chưa có kết luận tối ưu về throughput.

## V07 · P1 · Kéo chọn tiếp diễn sau khi mất thao tác trỏ

- **Vị trí** — `src/features/hex/Hex.tsx`, `Hex.selectByte`, `HexLine`, đăng ký và gỡ listener.
- **Bằng chứng và nguyên nhân** — Trước đây chỉ `pointerup` xóa điểm neo. `pointerenter` trên từng ô tiếp tục chọn nếu còn neo, dù nút chuột đã nhả bên ngoài cửa sổ.
- **Tác động** — Di chuột sau một thao tác bị gián đoạn có thể thay đổi điểm đầu và độ dài của vùng sao chép.
- **Đã sửa** — Xử lý sự kiện tại vùng cuộn, kiểm tra trạng thái nút chính, xóa neo khi `pointerup`, `pointercancel` hoặc `blur`. Xóa toàn bộ listener khi unmount. Ô đệm cuối file không nhận offset. Dùng lại bảng ký tự hex và ASCII cho hiển thị và sao chép.
- **Xác minh** — V đạt `stops dragging on pointer cancellation and keeps the keyboard selection in sync` và ba trường hợp `requests only the last byte of a sparse 5 GiB file at %i bytes per row`. Mỗi cấu hình 8, 16, 32 byte trên dòng chỉ phát một yêu cầu đọc 1 byte tại offset 5 GiB của file mô phỏng dài 5 GiB + 1. Chưa mô phỏng riêng mất tiêu điểm giữa hai ứng dụng Windows.

## V08 · P1 · UI gửi hủy lặp và không phân biệt YARA đang chờ hủy

- **Vị trí** — `src/components/Data.tsx`, `Progress`. Thông điệp song ngữ nằm trong `src/lib/i18n.ts`.
- **Bằng chứng và nguyên nhân** — Nút hủy vẫn hoạt động cho tới khi trạng thái job thay đổi ở lần poll tiếp theo. Mã gốc hiển thị nguyên văn lỗi Timeout và không cho biết yêu cầu hủy đã gửi.
- **Tác động** — Người dùng có thể gửi lặp IPC hoặc hiểu nhầm rằng scan đã dừng ngay.
- **Đã sửa** — Khóa nút theo ID job khi yêu cầu hủy đang chờ, cho thử lại nếu IPC thất bại và job còn hoạt động. Với YARA, thông báo engine có thể cần hoàn tất lượt hiện tại và tách riêng trạng thái quá thời gian. Giữ thanh tiến độ vô định khi không có phần trăm thực.
- **Xác minh** — V đạt `blocks duplicate cancellation and reports timeouts separately from cancellation` và `allows retry if cancellation fails while a job is still active`. Hai lần click liên tiếp trong cùng Progress phát một lệnh. Phạm vi kiểm tra là component Progress đang gắn trên màn hình, chưa bảo đảm loại lệnh trùng từ nhiều nút độc lập hoặc sau khi rời rồi mở lại module.

## V09 · P2 · Bảng Assembly dựng lại hàng và tạo phần tử dư

- **Vị trí** — `src/components/Data.tsx`, `Table`, `DataRow`, `Cell`. `src/features/Inspection.tsx`, `Assembly` và `Editors`. `src/features/features.css`, `.datagrid`.
- **Bằng chứng và nguyên nhân** — Bản gốc tạo JSX của mọi hàng trong cửa sổ khi cuộn, tạo phần tử b cho cả đoạn trống giữa các token, lặp tùy chọn so sánh chuỗi và dò danh sách ghi chú cho từng lệnh. Mỗi hàng còn nhận lại chiều rộng cột riêng.
- **Tác động** — Thêm công việc React và DOM trong lúc cuộn, thay đổi lựa chọn hoặc kéo vách.
- **Đã sửa** — Tách hàng có memo và callback ổn định, truyền kích thước cột qua CSS variable, giữ văn bản thường trực tiếp trong ô, dùng lại Intl.Collator. Lập chỉ mục ghi chú và các offset của cửa sổ hiện tại bằng Map và Set. Giữ nguyên logic decode và giới hạn kết quả.
- **Xác minh** — D đạt `keeps overlapping assembly rows mounted without formatting them again on scroll`. Với 512 hàng, viewport 192 px và cuộn 64 px, hàng kiểm tra vẫn giữ DOM, không phát sinh lần đọc thuộc tính operands mới. Chuỗi `eax, [ebx + 2]` có 2 phần tử con được tô màu. Chỉ số này không đại diện cho FPS, P95 hay tổng số lần render toàn ứng dụng.

## V10 · P2 · Nạp dữ liệu ẩn và tính lại biểu đồ khi rê chuột

- **Vị trí** — `src/features/Charts.tsx`, `Charts`, `Plot` và `Histogram`. `src/features/Overview.tsx`, `Structure`. `src/features/Diff.tsx`, `Diff`. `src/components/Data.tsx`, `useJob`. `src/features/StructureTree.tsx`, `StructureTree`.
- **Bằng chứng và nguyên nhân** — Binary Map gọi hook entropy cả khi có bản đồ cấu trúc. Structure hỏi trang sections khi ở module khác. Diff có thể hỏi cùng trang hash hai lần khi chưa chọn đối tác. Plot đọc CSS theo từng điểm và tính max toàn histogram cho từng cột ở mỗi lần cập nhật hover. Tree gom nhóm lại khi người dùng chỉ mở hoặc đóng nhánh.
- **Tác động** — Giao diện phát sinh IPC không có dữ liệu cần hiển thị, lặp công việc trên luồng dựng hình và có thể hiện nhầm biểu đồ entropy khi khoảng bản đồ không hợp lệ.
- **Đã sửa** — Chỉ đăng ký job của phần đang dùng và giải phóng trang cũ khi khóa thay đổi. Đọc bảng màu một lần mỗi lượt vẽ, bỏ lượt vẽ trùng kích thước, tách histogram có memo và tính đỉnh một lần. Tách nhóm cây khỏi trạng thái mở nhánh và trì hoãn lọc văn bản.
- **Xác minh** — V đạt `does not fetch a hidden entropy page when displaying a structural map`. Test đặt sẵn job entropy hoàn thành, mở bản đồ có section rồi đưa khoảng về trạng thái lỗi, xác nhận không gọi IPC. Các nhánh giảm tính toán CSS, histogram và nhóm cây được đối chiếu qua mã. Chưa có phép đo riêng về thời gian vẽ của từng nhánh.
