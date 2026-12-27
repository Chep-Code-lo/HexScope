use crate::{
    Error, Result,
    file::{Source, hex},
    jobs::{Control, Output},
};
use capstone::{Endian, prelude::*};
use serde_json::{Value, json};
fn describe_operands(cs: &Capstone, ins: &capstone::Insn<'_>) -> Result<(String, String)> {
    use capstone::arch::{
        ArchOperand, arm::ArmOperandType as A, arm64::Arm64OperandType as B,
        x86::X86OperandType as X,
    };
    let details = cs
        .insn_detail(ins)
        .map_err(|e| Error::ParseFailed(e.to_string()))?;
    let mut types = vec![];
    let mut names = vec![];
    for op in details.arch_detail().operands() {
        let (kind, regs) = match op {
            ArchOperand::X86Operand(x) => match x.op_type {
                X::Reg(r) => ("register", vec![r]),
                X::Imm(_) => ("immediate", vec![]),
                X::Mem(m) => ("memory", vec![m.segment(), m.base(), m.index()]),
                X::Invalid => ("unknown", vec![]),
            },
            ArchOperand::ArmOperand(x) => match x.op_type {
                A::Reg(r) => ("register", vec![r]),
                A::Imm(_) | A::Cimm(_) | A::Pimm(_) => ("immediate", vec![]),
                A::Mem(m) => ("memory", vec![m.base(), m.index()]),
                A::Fp(_) => ("float", vec![]),
                _ => ("other", vec![]),
            },
            ArchOperand::Arm64Operand(x) => match x.op_type {
                B::Reg(r) => ("register", vec![r]),
                B::Imm(_) | B::Cimm(_) => ("immediate", vec![]),
                B::Mem(m) => ("memory", vec![m.base(), m.index()]),
                B::Fp(_) => ("float", vec![]),
                _ => ("other", vec![]),
            },
        };
        types.push(kind);
        for reg in regs {
            if let Some(name) = cs.reg_name(reg)
                && !names.contains(&name)
            {
                names.push(name);
            }
        }
    }
    Ok((types.join(", "), names.join(", ")))
}
pub fn decode(src: &dyn Source, c: &Control, at: u64, opts: &Value) -> Result<Output> {
    c.check()?;
    let arch = opts["arch"].as_str().unwrap_or("");
    let learning = opts["learn"] == true;
    let att = opts["syntax"] == "AT&T";
    let endian = if opts["big"] == true {
        Endian::Big
    } else {
        Endian::Little
    };
    let cs = match arch {
        "I386" | "X86_64" => Capstone::new()
            .x86()
            .mode(if arch == "I386" {
                arch::x86::ArchMode::Mode32
            } else {
                arch::x86::ArchMode::Mode64
            })
            .syntax(if att {
                arch::x86::ArchSyntax::Att
            } else {
                arch::x86::ArchSyntax::Intel
            })
            .detail(learning)
            .build(),
        "Arm" | "Thumb" => Capstone::new()
            .arm()
            .mode(if arch == "Arm" {
                arch::arm::ArchMode::Arm
            } else {
                arch::arm::ArchMode::Thumb
            })
            .endian(endian)
            .detail(learning)
            .build(),
        "Aarch64" => Capstone::new()
            .arm64()
            .mode(arch::arm64::ArchMode::Arm)
            .endian(endian)
            .detail(learning)
            .build(),
        _ => return Err(Error::UnsupportedFormat("Unknown architecture".into())),
    }
    .map_err(|e| Error::Internal(e.to_string()))?;
    let end = opts["end"]
        .as_str()
        .map(crate::offset)
        .transpose()?
        .unwrap_or(src.size());
    if end > src.size() {
        return Err(Error::InvalidRange);
    }
    let n = end.checked_sub(at).ok_or(Error::InvalidOffset)?.min(8192) as usize;
    if n == 0 {
        return Err(Error::InvalidOffset);
    }
    let data = src.read(at, n)?;
    let address = opts["address"]
        .as_str()
        .map(crate::offset)
        .transpose()?
        .unwrap_or(at);
    address.checked_add(n as u64).ok_or(Error::InvalidRange)?;
    let mut out = Output::default();
    let mut pos = 0;
    while pos < n && out.rows.len() < 512 {
        c.check()?;
        let va = address + pos as u64;
        let batch = cs
            .disasm_count(&data[pos..], va, 64.min(512 - out.rows.len()))
            .map_err(|e| Error::ParseFailed(e.to_string()))?;
        if batch.is_empty() {
            out.rows.push(json!({"offset":(at+pos as u64).to_string(),"address":format!("0x{va:X}"),"bytes":hex(&data[pos..(pos+8).min(n)]),"mnemonic":"Undecodable","operands":"","size":0}));
            break;
        }
        for ins in batch.iter() {
            let size = ins.bytes().len();
            if size == 0 {
                return Err(Error::InvalidRange);
            }
            let mut row = json!({"offset":(at+pos as u64).to_string(),"address":format!("0x{:X}",ins.address()),"bytes":hex(ins.bytes()),"mnemonic":ins.mnemonic(),"operands":ins.op_str(),"size":size});
            if learning {
                let (types, regs) = describe_operands(&cs, ins)?;
                row["operandTypes"] = json!(types);
                row["registers"] = json!(regs);
            }
            out.rows.push(row);
            pos += size
        }
    }
    let next = at + pos as u64;
    out.summary = json!({"arch":arch,"syntax":if att{"AT&T"}else{"Intel"},"start":at.to_string(),"next":if next<src.size()&&out.rows.last().is_some_and(|v|v["size"]!=0){Some(next.to_string())}else{None},"mapped":opts["address"].is_string()});
    Ok(out)
}
