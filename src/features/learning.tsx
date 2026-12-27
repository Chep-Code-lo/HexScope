import { useT } from "../lib/i18n";
import { prefs } from "../stores/state";
import type { Row } from "../lib/types";
const lessons: Record<string, [string, string]> = {
  e_magic: [
    "Two-byte DOS signature. MZ identifies a candidate DOS image.",
    "Chữ ký DOS hai byte. MZ cho biết đây có thể là ảnh DOS.",
  ],
  e_lfanew: [
    "File offset of the PE signature, measured from byte zero.",
    "Offset của chữ ký PE, tính từ byte đầu tiên.",
  ],
  Machine: [
    "COFF identifier for the target machine architecture.",
    "Mã COFF xác định kiến trúc bộ xử lý đích.",
  ],
  AddressOfEntryPoint: [
    "Relative virtual address. Add the image base to obtain the preferred virtual address.",
    "Địa chỉ ảo tương đối. Cộng ImageBase để có địa chỉ ảo ưu tiên.",
  ],
  EI_CLASS: [
    "ELF address width. Value 1 denotes 32-bit, 2 denotes 64-bit.",
    "Độ rộng địa chỉ ELF. Giá trị 1 là 32-bit, 2 là 64-bit.",
  ],
  EI_DATA: [
    "Selects the byte order used for multibyte ELF values.",
    "Quy định thứ tự byte của số nhiều byte trong ELF.",
  ],
  NumberOfSections: [
    "The number of records in the PE section table.",
    "Số bản ghi trong bảng section của PE.",
  ],
  ImageBase: [
    "Preferred base address of the image in memory. Actual placement can differ.",
    "Địa chỉ cơ sở ưu tiên của ảnh trong bộ nhớ. Vị trí thực tế có thể khác.",
  ],
  FileAlignment: [
    "Alignment of raw PE section data on disk.",
    "Đơn vị căn chỉnh dữ liệu section PE trên đĩa.",
  ],
  e_phoff: [
    "File offset of the ELF program header table.",
    "Offset trên đĩa của bảng program header ELF.",
  ],
  e_shoff: [
    "File offset of the ELF section header table.",
    "Offset trên đĩa của bảng section header ELF.",
  ],
  sub: [
    "Subtracts the source from the destination according to the selected syntax.",
    "Trừ giá trị nguồn khỏi đích theo cú pháp đã chọn.",
  ],
  call: [
    "Transfers control to a subroutine and preserves a return location.",
    "Chuyển điều khiển đến chương trình con và lưu vị trí trở về.",
  ],
  xor: [
    "Computes the bitwise exclusive OR of its operands.",
    "Tính phép XOR theo từng bit trên hai toán hạng.",
  ],
  lea: [
    "Computes an effective address without reading the addressed data.",
    "Tính địa chỉ hiệu dụng mà không đọc dữ liệu tại địa chỉ đó.",
  ],
  e_entry: [
    "Virtual address of the ELF entry point. It may be zero in an object file.",
    "Địa chỉ ảo của điểm vào ELF. Giá trị này có thể bằng 0 trong file đối tượng.",
  ],
  mov: [
    "Copies a value between operands. Intel syntax lists the destination first.",
    "Sao chép giá trị giữa hai toán hạng. Cú pháp Intel đặt đích trước.",
  ],
  nop: [
    "No operation. The instruction occupies space in the instruction stream.",
    "Không thực hiện phép tính. Lệnh vẫn chiếm byte trong luồng mã.",
  ],
  ret: [
    "Returns control to the calling routine.",
    "Trả quyền điều khiển về chương trình gọi.",
  ],
  add: [
    "Adds operands and records the result in the destination.",
    "Cộng các toán hạng rồi ghi kết quả vào đích.",
  ],
  push: ["Places a value on the stack.", "Đưa một giá trị lên ngăn xếp."],
  pop: ["Reads a value from the stack.", "Lấy một giá trị khỏi ngăn xếp."],
  instruction: [
    "The mnemonic identifies the operation. Operands may denote registers, constants or memory.",
    "Mnemonic cho biết thao tác. Toán hạng có thể là thanh ghi, hằng số hoặc bộ nhớ.",
  ],
  field: [
    "A field is interpreted according to its file format, byte width and byte order.",
    "Ý nghĩa của trường phụ thuộc vào định dạng file, độ rộng và thứ tự byte.",
  ],
};
export function Lessons({
  row,
  arch,
  syntax,
}: {
  row: Row;
  arch?: string;
  syntax?: string;
}) {
  const t = useT();
  const vi = prefs((s) => s.lang === "vi"),
    key = String(row.mnemonic ?? row.field ?? row.name ?? ""),
    mnemonic =
      syntax === "AT&T" &&
      /^(mov|sub|add|xor|lea|push|pop|ret|call)[bwlq]$/.test(key)
        ? key.slice(0, -1)
        : key;
  return (
    <div className="lesson">
      <strong>
        {arch} {key} · {row.type} {row.size} B
      </strong>
      <code>
        {row.raw ?? row.bytes} → {row.value ?? row.operands}
      </code>
      <p>
        {
          (lessons[mnemonic] ?? lessons[arch ? "instruction" : "field"])[
            vi ? 1 : 0
          ]
        }
      </p>
      {arch && (
        <>
          {row.operandTypes && (
            <p>
              {t("operandTypes")} ·{" "}
              {String(row.operandTypes).split(", ").map(t).join(", ")}
            </p>
          )}
          {row.registers && (
            <code>
              {t("registers")} · {row.registers}
            </code>
          )}
          {["I386", "X86_64"].includes(arch) && (
            <p>{t(syntax === "AT&T" ? "attHint" : "intelHint")}</p>
          )}
        </>
      )}
    </div>
  );
}
