use crate::{
    Result,
    file::{Document, Source},
};
use serde_json::{Value, json};
#[cfg(not(windows))]
pub fn verify(doc: &Document) -> Result<Value> {
    doc.check()?;
    Ok(json!({"Verification":"Unsupported"}))
}
#[cfg(windows)]
pub fn verify(doc: &Document) -> Result<Value> {
    use std::{os::windows::ffi::OsStrExt, ptr::null_mut};
    use windows_sys::Win32::Security::{Cryptography::*, WinTrust::*};
    doc.check()?;
    if doc.info.format != "MZ / PE candidate" {
        return Ok(json!({"Verification":"Unsupported"}));
    }
    let path: Vec<u16> = doc.path.as_os_str().encode_wide().chain([0]).collect();
    let mut file = WINTRUST_FILE_INFO {
        cbStruct: size_of::<WINTRUST_FILE_INFO>() as u32,
        pcwszFilePath: path.as_ptr(),
        ..Default::default()
    };
    let mut data = WINTRUST_DATA {
        cbStruct: size_of::<WINTRUST_DATA>() as u32,
        dwUIChoice: WTD_UI_NONE,
        fdwRevocationChecks: WTD_REVOKE_NONE,
        dwUnionChoice: WTD_CHOICE_FILE,
        Anonymous: WINTRUST_DATA_0 { pFile: &mut file },
        dwStateAction: WTD_STATEACTION_VERIFY,
        dwProvFlags: WTD_CACHE_ONLY_URL_RETRIEVAL | WTD_REVOCATION_CHECK_NONE,
        ..Default::default()
    };
    let mut action = WINTRUST_ACTION_GENERIC_VERIFY_V2;
    // SAFETY: the UTF-16 path, FILE_INFO and DATA outlive both synchronous calls.
    // The provider owns chain pointers until STATEACTION_CLOSE. We check every
    // optional pointer and copy strings into a fixed-size buffer before closing.
    let result = unsafe {
        let code = WinVerifyTrust(
            null_mut(),
            &mut action,
            (&mut data as *mut WINTRUST_DATA).cast(),
        ) as u32;
        // WTD_CHOICE_FILE does not check Windows security catalogs.
        const NO_EMBEDDED: &str = "No embedded signature";
        let status = match code {
            0 => "Valid",
            0x800b0100 => NO_EMBEDDED,
            0x80096010 | 0x800b0004 | 0x800b0101 | 0x800b0111 => "Invalid",
            0x800b0001 | 0x800b0003 => "Verification unavailable",
            _ => "Unknown",
        };
        let mut out = json!({
            "Verification": status,
            "Presence": if code == 0x800b0100 { NO_EMBEDDED } else { "Unknown" },
            "WinTrust": format!("0x{code:08X}"),
            "Revocation": "Offline · skipped"
        });
        if !data.hWVTStateData.is_null() {
            let prov = WTHelperProvDataFromStateData(data.hWVTStateData);
            if !prov.is_null() {
                let signer = WTHelperGetProvSignerFromChain(prov, 0, 0, 0);
                if !signer.is_null() {
                    out["Presence"] = json!("Present");
                    let cert = WTHelperGetProvCertFromChain(signer, 0);
                    if let Some(cert) = cert.as_ref().and_then(|p| p.pCert.as_ref()) {
                        for (field, flags) in [("Subject", 0), ("Issuer", CERT_NAME_ISSUER_FLAG)] {
                            let mut buf = [0u16; 1024];
                            let n = CertGetNameStringW(
                                cert,
                                CERT_NAME_SIMPLE_DISPLAY_TYPE,
                                flags,
                                null_mut(),
                                buf.as_mut_ptr(),
                                buf.len() as u32,
                            );
                            if n > 1 && n <= 1024 {
                                out[field] = json!(String::from_utf16_lossy(&buf[..n as usize - 1]))
                            }
                        }
                        if let Some(info) = cert.pCertInfo.as_ref() {
                            for (k, ft) in [
                                ("Valid from", info.NotBefore),
                                ("Valid until", info.NotAfter),
                            ] {
                                let ticks =
                                    (u64::from(ft.dwHighDateTime) << 32) | ft.dwLowDateTime as u64;
                                if let Ok(v) = time::OffsetDateTime::from_unix_timestamp(
                                    (ticks / 10_000_000) as i64 - 11_644_473_600,
                                ) {
                                    out[k] = json!(v.to_string())
                                }
                            }
                        }
                    }
                }
            }
            data.dwStateAction = WTD_STATEACTION_CLOSE;
            WinVerifyTrust(
                null_mut(),
                &mut action,
                (&mut data as *mut WINTRUST_DATA).cast(),
            );
        }
        out
    };
    doc.check()?;
    Ok(result)
}
