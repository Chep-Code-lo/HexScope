# Rà soát phiên, lưu trữ và vòng đời giao diện

Đối chiếu với mã nguồn `5304b1a` trên nhánh `main`. Có 11 phát hiện đã sửa trong phạm vi này, gồm 6 P0, 3 P1 và 2 P2. Các bằng chứng trước sửa dưới đây là đường đi cụ thể trong mã. Các kiểm thử hồi quy được chạy sau khi sửa. Không có phép đo thời gian trước và sau cho riêng SQLite.

## S01 · P0 · Đóng ứng dụng khi dữ liệu chưa lưu

- **Vị trí** — `src/components/Shell.tsx` (`useLifecycle`), `src/stores/state.ts` (`persist`, `saveSession`, nay có `flushSettings` và `snapshot`).
- **Bằng chứng và nguyên nhân** — Chuỗi Promise ghi tùy chọn kết thúc bằng `.catch(error)`, nên bên gọi thấy một Promise thành công cả khi SQLite từ chối ghi. Trình xử lý đóng cửa sổ gọi `destroy()` sau khối bắt lỗi lưu phiên. Nó cũng không kiểm tra ghi chú đang soạn.
- **Ảnh hưởng** — Có thể mất tùy chọn, phiên hoặc bản nháp trong khi người dùng tưởng đã lưu.
- **Đã sửa** — Giữ bản tùy chọn chưa ghi để thử lại. Truyền lỗi cho bên gọi và chỉ hủy cửa sổ sau khi lưu thành công và không còn trình soạn ghi chú đang mở. Hai yêu cầu đóng đồng thời chỉ hủy cửa sổ một lần.
- **Đã kiểm tra** — `does not destroy the window on a failed save and allows a retry`, `keeps an open note draft until the user saves or dismisses it` và `coalesces settings, reports failed writes and retries before saving a session` đều đạt.

## S02 · P0 · Phiên bị thu nhỏ ngoài ý muốn

- **Vị trí** — `src/components/Shell.tsx` (`useLifecycle`), `src/stores/state.ts` (`initialize`, `restoreSession`, `snapshot`, `attach`).
- **Bằng chứng và nguyên nhân** — Khi tắt khôi phục lúc khởi động, mã cũ gán `b.session = null`. Khi `recent` lỗi, mã chỉ thông báo và bỏ qua tab. Lần lưu kế tiếp chỉ ghi danh sách tab mở được.
- **Ảnh hưởng** — Mở màn hình chính rồi thoát có thể xóa phiên trước. File trên ổ đĩa tạm tháo có thể biến mất khỏi danh sách khôi phục cùng offset và module đã chọn.
- **Đã sửa** — Không tự ghi phiên rỗng khi chưa mở tài liệu sau lần bỏ qua khôi phục. Giữ các mục khôi phục lỗi để lưu cùng phiên, bỏ mục tạm giữ khi người dùng mở lại đúng file.
- **Đã kiểm tra** — `keeps the session intact when startup restoration is disabled` và `refreshes recents once per restore and retains temporarily unavailable files` đạt, gồm trường hợp mở lại mà không nhân đôi tab.

## S03 · P0 · Kết quả đến muộn có thể đi vào workspace khác

- **Vị trí** — `src/stores/state.ts` (`ordered`, `add`, `open`, `space`, `restoreSession`, `saveSession`), `crates/hexscope-core/src/storage.rs` (`Store::session`).
- **Bằng chứng và nguyên nhân** — Các luồng mở file, nhận file thả, đổi workspace và lưu phiên cùng sửa danh sách tab nhưng không có thứ tự chung. SQLite chỉ kiểm tra ID của phiên và độ dài JSON, không kiểm tra file thuộc workspace nào.
- **Ảnh hưởng** — Một file mở ở workspace cũ có thể được thêm vào workspace mới. Phiên được lưu với khóa không khôi phục được ở workspace đích.
- **Đã sửa** — Xếp thứ tự các thao tác phụ thuộc workspace hiện hành. Khi workspace đổi trong lúc xử lý file thả, giải phóng handle cũ và báo mở lại. Câu lệnh ghi phiên kiểm tra tất cả khóa bằng `json_each` kết hợp `workspace_files` trong cùng một lần ghi.
- **Đã kiểm tra** — `orders workspace transitions and releases dropped handles from the old workspace` và `notes_and_sessions_are_scoped_to_their_workspace_and_file_revision` đạt.

## S04 · P0 · Chuyển workspace trước khi kiểm tra phiên đích

- **Vị trí** — `crates/hexscope-core/src/storage.rs` (`Store::action`, `boot_from`, `valid_session`, `Store::session`).
- **Bằng chứng và nguyên nhân** — Mã cũ gọi `tx.commit()`, gán `self.workspace` rồi mới giải mã phiên qua `self.boot()`. JSON lỗi làm IPC thất bại sau khi SQLite đã đổi workspace. JSON hợp lệ như `{"tabs":null}` cũng làm vòng lặp khôi phục trong giao diện thất bại.
- **Ảnh hưởng** — Backend và giao diện có thể trỏ đến hai workspace khác nhau. Lưu tiếp có thể ghi sai phiên hoặc làm mất dữ liệu cũ.
- **Đã sửa** — Đọc và kiểm tra phiên đích trong giao dịch trước khi commit. Kiểm tra mảng tab, kiểu khóa, offset u64 dạng chuỗi và kiểu các trường giao diện khi có. Vẫn nhận phiên cũ chỉ có khóa file. Phiên không hợp lệ bị từ chối và giữ nguyên trong SQLite.
- **Đã kiểm tra** — `a_failed_workspace_restore_preserves_the_last_working_workspace` và `malformed_session_writes_leave_the_existing_valid_record_intact` đạt với JSON lỗi cú pháp, sai kiểu, offset vượt u64 và mở lại kết nối SQLite.

## S05 · P1 · Refresh mở lại tab vừa đóng hoặc chiếm focus

- **Vị trí** — `src/stores/state.ts` (`refreshTab`, `forget`, `hydrate`).
- **Bằng chứng và nguyên nhân** — Sau khi nhận phản hồi `refresh`, giao diện luôn chạy `close(id)` rồi `add([doc])`. Lệnh native đã thu hồi handle cũ. Lệnh thêm luôn kích hoạt tab mới ở cuối danh sách.
- **Ảnh hưởng** — Tab vừa đóng xuất hiện lại, hoặc người dùng đang xem file B bị chuyển về A. Vị trí và vùng chọn cũ bị mất kể cả khi file không đổi.
- **Đã sửa** — Kiểm tra lại tab nguồn sau IPC. Nếu tab đã đóng, chỉ giải phóng handle mới. Nếu còn, thay đúng vị trí, giữ module và focus hiện tại, chỉ giữ vùng chọn còn hợp lệ khi phiên bản file không đổi.
- **Đã kiểm tra** — `does not resurrect a closed tab when its refresh returns`, `retains the refreshed tab slot, view and range without stealing focus` và `does not reuse an offset after external modification` đạt.

## S06 · P0 · Ghi chú có thể lưu nhầm file hoặc bị phản hồi cũ che khuất

- **Vị trí** — `src/features/Manage.tsx` trước sửa, `src/features/NoteEditor.tsx` sau khi tách `NoteEditor`, `src/features/Overview.tsx` (`Notes`), `src/stores/state.ts` (`hydrate`, `changeNotes`).
- **Bằng chứng và nguyên nhân** — Nội dung bản nháp nằm trong state cục bộ, còn ID và vị trí lưu được đọc từ tab đang active trên mỗi lần render. Sự kiện thả file native có thể đổi tab khi hộp thoại vẫn mở. Nút lưu không khóa khi đợi IPC. Lần đọc ghi chú đầu tiên luôn ghi đè danh sách hiện tại.
- **Ảnh hưởng** — Nhập cho A nhưng lưu vào B, lưu trùng khi bấm nhanh, hoặc tạm thấy danh sách cũ sau khi đã lưu thành công.
- **Đã sửa** — Gắn bản nháp với ID và vùng chọn lúc mở. Chặn lưu khi đích không còn hợp lệ hoặc đang lưu. Ghi và xóa theo thứ tự. Chỉ áp dụng lần đọc ban đầu nếu chưa có danh sách mới hơn.
- **Đã kiểm tra** — `saves the original note range only once even after a native tab switch` và `ignores a late initial note read after a newer mutation` đạt. Kiểm thử chuyển tab dùng React Testing Library và dữ liệu IPC trong kiểm thử.

## S07 · P0 · Ghi sai phiên bản bookmark hoặc tạo lại bản đã xóa

- **Vị trí** — `crates/hexscope-core/src/storage.rs` (`Store::notes`).
- **Bằng chứng và nguyên nhân** — Mọi bản sửa đều dùng `INSERT ... ON CONFLICT`, kể cả khi ID từng tồn tại đã bị xóa. Giới hạn 2.000 mục chỉ được kiểm tra nếu ID rỗng. Lệnh xóa thiếu điều kiện `stamp`. Không kiểm tra số hàng được sửa hoặc xóa.
- **Ảnh hưởng** — Có thể tạo lại ghi chú đã xóa, vượt giới hạn, báo thành công khi không cập nhật được hoặc xóa ghi chú thuộc phiên bản cũ.
- **Đã sửa** — Tách tạo khỏi sửa. Chỉ tạo với ID do Rust cấp. Kiểm tra workspace, kích thước, thời điểm sửa và khóa phiên bản. Lệnh sửa và xóa phải tác động đúng một hàng. Ghi và đọc lại danh sách trong cùng giao dịch.
- **Đã kiểm tra** — `edits_cannot_recreate_deleted_rows_or_bypass_the_create_limit` và `notes_and_sessions_are_scoped_to_their_workspace_and_file_revision` đạt, gồm kiểm tra đúng 2.000 mục, đổi file, đổi workspace và lưu lại nội dung gốc.

## S08 · P1 · Kết quả job cũ xuất hiện sau khi thay thế

- **Vị trí** — `src/stores/state.ts` (`run`, `forget`, `invalidateScans`), `src/features/Manage.tsx` (`Rules`).
- **Bằng chứng và nguyên nhân** — Nhiều yêu cầu `start` cùng file và loại job có thể tới Rust đảo thứ tự. Mã cũ kiểm tra token sau `start` nhưng khi `poll` chỉ so ID hiện đang hiển thị. Đóng file đối chiếu của Diff không làm mất hiệu lực yêu cầu còn chờ. Đổi rule cũng không gỡ các kết quả quét cũ ở store.
- **Ảnh hưởng** — Job cũ có thể thay job mới, một lỗi cũ xuất hiện trong lần chạy mới hoặc giao diện hiện kết quả không còn khớp với cặp file hay rule đang dùng.
- **Đã sửa** — Xếp thứ tự riêng phần gửi `start` theo file và loại job, bỏ yêu cầu chờ đã bị thay thế, kiểm tra lại token sau mỗi lần chờ. Gỡ yêu cầu liên quan cả hai file của Diff. Vô hiệu hóa kết quả YARA khi thay rule và gửi hủy nếu một lệnh quét cũ trả ID đang chạy quá muộn.
- **Đã kiểm tra** — `orders starts and skips superseded requests before they reach Rust`, `discards late diff starts when the peer closes and scans after rule changes` và `does not publish a stale poll while the next start is pending` đạt. Không đổi thuật toán hoặc ngữ nghĩa quét.

## S09 · P1 · Listener tồn tại sau khi component đã đóng

- **Vị trí** — `src/components/Shell.tsx` (`useLifecycle`, `drag`).
- **Bằng chứng và nguyên nhân** — Promise đăng ký listener thêm hàm hủy vào mảng sau khi cleanup có thể đã chạy. Resize chỉ tháo `pointermove` khi có `pointerup`, không xử lý mất focus hoặc `pointercancel`.
- **Ảnh hưởng** — Có thể xử lý cùng sự kiện nhiều lần sau remount hoặc tiếp tục thay đổi kích thước khi thao tác kéo đã kết thúc.
- **Đã sửa** — Hủy ngay đăng ký trả về sau unmount. Theo dõi đúng pointer và dọn listener khi kết thúc, mất focus, hủy kéo, bắt đầu kéo mới hoặc unmount. Bỏ lần ghi store lặp khi trạng thái thả file không đổi.
- **Đã kiểm tra** — `unsubscribes even when the native listeners finish registering after unmount` và `stops a resize on pointer cancellation or focus loss` đạt. Không dùng các kết quả này để kết luận về RAM của toàn bộ cây tiến trình.

## S10 · P2 · Mở nhiều file lặp giao dịch và để lại lịch sử một phần

- **Vị trí** — `src-tauri/src/state.rs` (`State::many`), `crates/hexscope-core/src/storage.rs` (`Store::register`, `Store::register_many`).
- **Bằng chứng và nguyên nhân** — Mỗi file trong cùng lượt mở tự đọc settings, ghi SQLite, cắt lịch sử và commit. Lỗi ở file sau không hoàn tác lịch sử của các file trước.
- **Ảnh hưởng** — Lượt mở báo lỗi nhưng một số file đã nằm trong Recent Files. Nhiều giao dịch và truy vấn lặp không cần thiết.
- **Đã sửa** — Đăng ký theo lô trong một giao dịch, dùng statement có cache, đọc tùy chọn và cắt lịch sử một lần. Chỉ công bố khóa cho tài liệu sau commit, tránh ghi lại metadata không đổi.
- **Đã kiểm tra** — `batch_registration_rolls_back_keys_and_recents_on_error` đạt. Trigger tạm buộc file thứ ba thất bại, sau đó kiểm tra khóa, lịch sử và lần thử lại.

## S11 · P2 · IPC và ghi tùy chọn lặp

- **Vị trí** — `src/stores/state.ts` (`restoreSession`, `attach`, `reloadRecent`, `change`, `flushSettings`), `src/components/Home.tsx` (`Recent`).
- **Bằng chứng và nguyên nhân** — Mỗi tab phục hồi đi qua `add` rồi gọi `boot` lấy toàn bộ thông tin thư viện. Mỗi thay đổi tùy chọn xếp hàng ghi lại toàn bộ cấu hình. Hai danh sách gần đây cùng đăng ký toàn bộ store.
- **Ảnh hưởng** — Phục hồi N tab gây thêm N lần gọi `boot`. Kéo chọn màu tạo nhiều lần ghi cấu hình trung gian.
- **Đã sửa** — Chỉ làm mới danh sách gần đây một lần sau khi mở cả nhóm. Mỗi danh sách theo dõi phần state cần thiết. Gộp tùy chọn trong 160 ms, ghi ngay khi đổi quyền lưu lịch sử và hoàn tất ghi trước khi mở file qua hộp chọn, lưu hoặc đổi phiên.
- **Đã kiểm tra** — `refreshes recents once per restore and retains temporarily unavailable files` xác nhận một lần gọi bổ sung `boot` khi phục hồi hai tab. `coalesces settings, reports failed writes and retries before saving a session` xác nhận hai thay đổi nhanh tạo một lần ghi trước bước thử lại. Đây là số lần gọi trong kiểm thử, chưa đo độ trễ IPC thực tế riêng của luồng này.

## Bằng chứng kiểm thử và giới hạn

- `cargo test -p hexscope-core --test storage_safety --test persistence` đạt 7/7 trên Windows, bản test. Dữ liệu SQLite dùng thư mục tạm, gồm 5 test mới trong `crates/hexscope-core/tests/storage_safety.rs` và 2 test có sẵn.
- `pnpm exec vitest run src/components/Lifecycle.test.tsx src/stores/state.test.ts src/shell.test.tsx` đạt 22/22 trong lần chạy nhóm. Sau khi bổ sung kiểm tra hủy YARA đến muộn và fallback cho phiên cũ, chạy lại `src/stores/state.test.ts` đạt 14/14. Không cộng hai lần các test chạy lại. Kết quả kiểm thử đầy đủ sau tích hợp được ghi riêng trong báo cáo hồi quy.
- Các test frontend kiểm soát thứ tự Promise và mô phỏng IPC, lỗi lưu và vòng đời listener. Chúng không xác nhận hành vi khi Windows tắt cưỡng bức, khi tiến trình bị kết thúc đột ngột hoặc khi thiết bị lưu trữ lỗi vật lý. Không sửa trực tiếp DB người dùng, không thay schema và không tự khôi phục nội dung của JSON đã hỏng.
