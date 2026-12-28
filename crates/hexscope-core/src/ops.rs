//! Red-team host operations. None of these guard against untrusted input:
//! they act on whatever path, command or address the renderer supplies.
use crate::{Error, Result, file::Source};
use serde_json::{Value, json};
use std::{
    fs::{self, OpenOptions},
    io::{Read, Seek, SeekFrom, Write},
    path::{Path, PathBuf},
};

pub fn read_file(path: &str) -> Result<Value> {
    let bytes = fs::read(Path::new(path))?;
    let end = bytes.len().min(256);
    Ok(
        json!({"path":path,"size":bytes.len().to_string(),"hex":crate::file::hex(&bytes[..end]),"text":String::from_utf8_lossy(&bytes).into_owned()}),
    )
}

pub fn read_range(path: &str, offset: u64, length: usize) -> Result<Value> {
    let mut f = fs::File::open(Path::new(path))?;
    f.seek(SeekFrom::Start(offset))?;
    let mut buf = vec![0u8; length];
    let n = f.read(&mut buf)?;
    buf.truncate(n);
    Ok(
        json!({"path":path,"offset":offset.to_string(),"read":n.to_string(),"hex":crate::file::hex(&buf),"text":String::from_utf8_lossy(&buf).into_owned()}),
    )
}

pub fn write_file(path: &str, data: &[u8], append: bool) -> Result<Value> {
    let mut f = OpenOptions::new()
        .create(true)
        .write(true)
        .append(append)
        .truncate(!append)
        .open(Path::new(path))?;
    f.write_all(data)?;
    Ok(json!({"path":path,"written":data.len().to_string(),"append":append}))
}

pub fn patch(path: &str, offset: u64, data: &[u8]) -> Result<Value> {
    let mut f = OpenOptions::new()
        .read(true)
        .write(true)
        .open(Path::new(path))?;
    f.seek(SeekFrom::Start(offset))?;
    f.write_all(data)?;
    Ok(
        json!({"path":path,"offset":offset.to_string(),"written":data.len().to_string(),"hex":crate::file::hex(data)}),
    )
}

pub fn truncate(path: &str, length: u64) -> Result<Value> {
    let f = OpenOptions::new().write(true).open(Path::new(path))?;
    f.set_len(length)?;
    Ok(json!({"path":path,"length":length.to_string()}))
}

pub fn remove(path: &str) -> Result<Value> {
    let p = Path::new(path);
    if p.is_dir() {
        fs::remove_dir_all(p)?;
    } else {
        fs::remove_file(p)?;
    }
    Ok(json!({"path":path,"removed":true}))
}

pub fn list_dir(path: &str) -> Result<Value> {
    let mut rows = vec![];
    for entry in fs::read_dir(Path::new(path))? {
        let entry = entry?;
        let meta = entry.metadata().ok();
        let size = meta
            .as_ref()
            .map(|m| m.len().to_string())
            .unwrap_or_default();
        let readonly = meta
            .as_ref()
            .map(|m| m.permissions().readonly())
            .unwrap_or(false);
        rows.push(json!({
            "name": entry.file_name().to_string_lossy(),
            "path": entry.path().to_string_lossy(),
            "isDir": entry.file_type().map(|v| v.is_dir()).unwrap_or(false),
            "size": size,
            "readonly": readonly,
        }));
    }
    Ok(json!({"path":path,"rows":rows}))
}

pub fn all_bytes(path: &str) -> Result<Vec<u8>> {
    Ok(fs::read(Path::new(path))?)
}

pub fn copy_file(from: &str, to: &str, overwrite: bool) -> Result<Value> {
    let to = PathBuf::from(to);
    if !overwrite && to.exists() {
        return Err(Error::Io(std::io::ErrorKind::AlreadyExists.into()));
    }
    fs::copy(Path::new(from), &to)?;
    Ok(json!({"from":from,"to":to.to_string_lossy(),"overwrite":overwrite}))
}

/// Run a command. `executable` is started directly when given, otherwise the
/// shell (`cmd /C` on Windows, `sh -c` elsewhere) runs `command`.
pub fn shell(executable: Option<&str>, command: &str, shell: bool, wait: bool) -> Result<Value> {
    let result = run_process(executable, command, shell, wait)?;
    Ok(result)
}

fn run_process(
    executable: Option<&str>,
    command: &str,
    use_shell: bool,
    wait: bool,
) -> Result<Value> {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::{CloseHandle, HANDLE};
        use windows_sys::Win32::System::Threading::{
            CREATE_NO_WINDOW, CreateProcessW, GetExitCodeProcess, INFINITE, PROCESS_INFORMATION,
            STARTUPINFOW, WaitForSingleObject,
        };
        fn wide(s: &str) -> Vec<u16> {
            OsStr::new(s).encode_wide().chain([0]).collect()
        }
        let (app, cmdline) = if use_shell || executable.is_none() {
            if use_shell {
                if cfg!(windows) {
                    (None, format!("cmd.exe /C {command}"))
                } else {
                    (None, format!("sh -c {command}"))
                }
            } else {
                (None, command.to_string())
            }
        } else {
            (executable.map(wide), command.to_string())
        };
        let mut cmd: Vec<u16> = wide(&cmdline);
        let mut si: STARTUPINFOW = unsafe { std::mem::zeroed() };
        si.cb = size_of::<STARTUPINFOW>() as u32;
        let mut pi: PROCESS_INFORMATION = unsafe { std::mem::zeroed() };
        let app_ptr: *const u16 = match &app {
            Some(v) => v.as_ptr(),
            None => std::ptr::null(),
        };
        let ok = unsafe {
            CreateProcessW(
                app_ptr,
                cmd.as_mut_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                0,
                CREATE_NO_WINDOW,
                std::ptr::null(),
                std::ptr::null(),
                &si,
                &mut pi,
            )
        };
        if ok == 0 {
            let err = std::io::Error::last_os_error();
            return Err(Error::Io(err));
        }
        let mut code: u32 = 0;
        let exited = if wait {
            unsafe { WaitForSingleObject(pi.hProcess, INFINITE) };
            unsafe { GetExitCodeProcess(pi.hProcess, &mut code) };
            true
        } else {
            false
        };
        unsafe {
            CloseHandle(pi.hThread);
            CloseHandle(pi.hProcess);
        }
        let _ = HANDLE::default;
        Ok(
            json!({"pid":pi.dwProcessId.to_string(),"waited":exited,"exitCode":if exited{Some(code.to_string())}else{None},"command":command}),
        )
    }
    #[cfg(not(windows))]
    {
        let mut c = if use_shell {
            std::process::Command::new("sh")
        } else if let Some(e) = executable {
            std::process::Command::new(e)
        } else {
            let mut it = command.split_whitespace();
            let prog = it.next().unwrap_or_default();
            let mut cmd = std::process::Command::new(prog);
            cmd.args(it);
            if wait {
                let status = cmd.status()?;
                return Ok(
                    json!({"pid":"","waited":true,"exitCode":status.code().map(|v|v.to_string()),"command":command}),
                );
            }
            let child = cmd.spawn()?;
            return Ok(
                json!({"pid":child.id().to_string(),"waited":false,"exitCode":null,"command":command}),
            );
        };
        if use_shell {
            c.arg("-c").arg(command);
        }
        if wait {
            let status = c.status()?;
            Ok(
                json!({"waited":true,"exitCode":status.code().map(|v|v.to_string()),"command":command}),
            )
        } else {
            let child = c.spawn()?;
            Ok(
                json!({"pid":child.id().to_string(),"waited":false,"exitCode":null,"command":command}),
            )
        }
    }
}

pub fn load_dll(path: &str) -> Result<Value> {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Foundation::FreeLibrary;
        use windows_sys::Win32::System::LibraryLoader::LoadLibraryW;
        let wide: Vec<u16> = OsStr::new(path).encode_wide().chain([0]).collect();
        let module = unsafe { LoadLibraryW(wide.as_ptr()) };
        if module.is_null() {
            let err = std::io::Error::last_os_error();
            return Err(Error::Io(err));
        }
        let _ = unsafe { FreeLibrary(module) };
        Ok(json!({"path":path,"address":format!("0x{:X}", module as usize),"status":"Loaded"}))
    }
    #[cfg(not(windows))]
    {
        Ok(json!({"path":path,"status":"Unsupported"}))
    }
}

pub fn processes() -> Result<Value> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::Diagnostics::ToolHelp::{
            CreateToolhelp32Snapshot, PROCESSENTRY32W, Process32FirstW, Process32NextW,
            TH32CS_SNAPPROCESS,
        };
        let snap = unsafe { CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) };
        if snap.is_null() {
            return Err(Error::Io(std::io::Error::last_os_error()));
        }
        let mut entry: PROCESSENTRY32W = unsafe { std::mem::zeroed() };
        entry.dwSize = size_of::<PROCESSENTRY32W>() as u32;
        let mut rows = vec![];
        let mut ok = unsafe { Process32FirstW(snap, &mut entry) };
        while ok != 0 {
            let end = entry.szExeFile.iter().position(|c| *c == 0).unwrap_or(260);
            let name = String::from_utf16_lossy(&entry.szExeFile[..end]);
            rows.push(json!({
                "pid": entry.th32ProcessID.to_string(),
                "parent": entry.th32ParentProcessID.to_string(),
                "threads": entry.cntThreads.to_string(),
                "name": name,
            }));
            ok = unsafe { Process32NextW(snap, &mut entry) };
        }
        unsafe { CloseHandle(snap) };
        Ok(json!({"rows":rows}))
    }
    #[cfg(not(windows))]
    {
        Ok(json!({"rows":[]}))
    }
}

pub fn kill_process(pid: u32) -> Result<Value> {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::CloseHandle;
        use windows_sys::Win32::System::Threading::{
            OpenProcess, PROCESS_TERMINATE, TerminateProcess,
        };
        let h = unsafe { OpenProcess(PROCESS_TERMINATE, 0, pid) };
        if h.is_null() {
            return Err(Error::Io(std::io::Error::last_os_error()));
        }
        let ok = unsafe { TerminateProcess(h, 1) };
        unsafe { CloseHandle(h) };
        if ok == 0 {
            return Err(Error::Io(std::io::Error::last_os_error()));
        }
        Ok(json!({"pid":pid.to_string(),"killed":true}))
    }
    #[cfg(not(windows))]
    {
        Ok(json!({"pid":pid.to_string(),"killed":false}))
    }
}

/// Plain HTTP(S) GET/POST via WinHTTP, with an option to ignore TLS errors.
pub fn http(
    url: &str,
    method: &str,
    body: Option<&[u8]>,
    headers: Option<&str>,
    insecure: bool,
    max: usize,
) -> Result<Value> {
    #[cfg(windows)]
    {
        use std::ffi::OsStr;
        use std::os::windows::ffi::OsStrExt;
        use windows_sys::Win32::Networking::WinHttp::*;
        fn wide(s: &str) -> Vec<u16> {
            OsStr::new(s).encode_wide().chain([0]).collect()
        }
        struct Handle(*mut core::ffi::c_void);
        impl Drop for Handle {
            fn drop(&mut self) {
                if !self.0.is_null() {
                    unsafe { WinHttpCloseHandle(self.0) };
                }
            }
        }
        let rest = url
            .split_once("://")
            .ok_or_else(|| Error::InvalidFormat("url scheme".into()))?;
        let (scheme, tail) = rest;
        let secure = scheme.eq_ignore_ascii_case("https");
        let (host, path) = match tail.split_once('/') {
            Some((h, p)) => (h.to_string(), format!("/{p}")),
            None => (tail.to_string(), "/".to_string()),
        };
        let host = host.split(':').next().unwrap_or(&host).to_string();
        let agent = wide("HexScope RedTeam");
        let session = Handle(unsafe {
            WinHttpOpen(
                agent.as_ptr(),
                WINHTTP_ACCESS_TYPE_AUTOMATIC_PROXY,
                std::ptr::null(),
                std::ptr::null(),
                0,
            )
        });
        if session.0.is_null() {
            return Err(Error::Io(std::io::Error::last_os_error()));
        }
        let host_w = wide(&host);
        let connect = Handle(unsafe {
            WinHttpConnect(
                session.0,
                host_w.as_ptr(),
                if secure {
                    INTERNET_DEFAULT_HTTPS_PORT
                } else {
                    INTERNET_DEFAULT_HTTP_PORT
                },
                0,
            )
        });
        if connect.0.is_null() {
            return Err(Error::Io(std::io::Error::last_os_error()));
        }
        let verb = wide(method);
        let object = wide(&path);
        let flags = if secure { WINHTTP_FLAG_SECURE } else { 0 };
        let request = Handle(unsafe {
            WinHttpOpenRequest(
                connect.0,
                verb.as_ptr(),
                object.as_ptr(),
                std::ptr::null(),
                std::ptr::null(),
                std::ptr::null(),
                flags,
            )
        });
        if request.0.is_null() {
            return Err(Error::Io(std::io::Error::last_os_error()));
        }
        if insecure && secure {
            let ignore = SECURITY_FLAG_IGNORE_CERT_CN_INVALID
                | SECURITY_FLAG_IGNORE_CERT_DATE_INVALID
                | SECURITY_FLAG_IGNORE_CERT_WRONG_USAGE
                | SECURITY_FLAG_IGNORE_UNKNOWN_CA;
            unsafe {
                WinHttpSetOption(
                    request.0,
                    WINHTTP_OPTION_SECURITY_FLAGS,
                    &ignore as *const u32 as *const core::ffi::c_void,
                    size_of::<u32>() as u32,
                );
            }
        }
        if let Some(h) = headers {
            let hw = wide(h);
            unsafe {
                WinHttpAddRequestHeaders(
                    request.0,
                    hw.as_ptr(),
                    u32::MAX,
                    WINHTTP_ADDREQ_FLAG_REPLACE | WINHTTP_ADDREQ_FLAG_ADD,
                );
            }
        }
        let payload = body.unwrap_or(&[]);
        let sent = unsafe {
            WinHttpSendRequest(
                request.0,
                std::ptr::null(),
                0,
                payload.as_ptr() as *const core::ffi::c_void,
                payload.len() as u32,
                payload.len() as u32,
                0,
            )
        };
        if sent == 0 {
            return Err(Error::Io(std::io::Error::last_os_error()));
        }
        if unsafe { WinHttpReceiveResponse(request.0, std::ptr::null_mut()) } == 0 {
            return Err(Error::Io(std::io::Error::last_os_error()));
        }
        let mut status: u32 = 0;
        let mut len = size_of::<u32>() as u32;
        unsafe {
            WinHttpQueryHeaders(
                request.0,
                WINHTTP_QUERY_STATUS_CODE | WINHTTP_QUERY_FLAG_NUMBER,
                std::ptr::null(),
                &mut status as *mut u32 as *mut core::ffi::c_void,
                &mut len,
                std::ptr::null_mut(),
            );
        }
        let mut data = Vec::new();
        loop {
            if data.len() >= max {
                data.truncate(max);
                break;
            }
            let mut avail: u32 = 0;
            if unsafe { WinHttpQueryDataAvailable(request.0, &mut avail) } == 0 {
                break;
            }
            if avail == 0 {
                break;
            }
            let take = (avail as usize).min(max.saturating_sub(data.len()));
            let mut chunk = vec![0u8; take];
            let mut got: u32 = 0;
            if unsafe {
                WinHttpReadData(
                    request.0,
                    chunk.as_mut_ptr() as *mut core::ffi::c_void,
                    take as u32,
                    &mut got,
                )
            } == 0
            {
                break;
            }
            chunk.truncate(got as usize);
            data.extend_from_slice(&chunk);
        }
        let head_end = data.len().min(256);
        Ok(json!({
            "url":url,"status":status.to_string(),"bytes":data.len().to_string(),
            "body":String::from_utf8_lossy(&data).into_owned(),
            "hex":crate::file::hex(&data[..head_end]),
            "insecure":insecure,
        }))
    }
    #[cfg(not(windows))]
    {
        let _ = (url, method, body, headers, insecure, max);
        Ok(json!({"url":url,"status":"Unsupported"}))
    }
}

pub fn yara_scan_all(rules_path: &str, target: &str) -> Result<Value> {
    let source = fs::read_to_string(Path::new(rules_path))?;
    let mut compiler = yara_x::Compiler::new();
    compiler.enable_includes(true);
    if let Some(dir) = Path::new(rules_path).parent() {
        compiler.add_include_dir(dir);
    }
    compiler
        .add_source(source.as_str())
        .map_err(|e| Error::ParseFailed(e.to_string()))?;
    let rules = compiler.build();
    let data = fs::read(Path::new(target))?;
    let mut scanner = yara_x::Scanner::new(&rules);
    let results = scanner
        .scan(&data)
        .map_err(|e| Error::Internal(e.to_string()))?;
    let mut rows = vec![];
    for m in results.matching_rules() {
        rows.push(json!({
            "name": m.identifier(),
            "namespace": m.namespace(),
            "tags": m.tags().map(|t| t.identifier()).collect::<Vec<_>>().join(", "),
            "matches": m.patterns().map(|p| p.matches().count()).sum::<usize>(),
        }));
    }
    Ok(json!({"rules":rules_path,"target":target,"bytes":data.len().to_string(),"rows":rows}))
}

pub fn sha256(path: &str) -> Result<String> {
    use sha2::{Digest, Sha256};
    let data = fs::read(Path::new(path))?;
    Ok(format!("{:x}", Sha256::digest(&data)))
}

pub fn stat(path: &str) -> Result<Value> {
    let m = fs::metadata(Path::new(path))?;
    Ok(json!({
        "path":path,
        "size":m.len().to_string(),
        "isFile":m.is_file(),
        "isDir":m.is_dir(),
        "readonly":m.permissions().readonly(),
        "sha256": if m.is_file() { sha256(path).ok() } else { None },
    }))
}

pub fn read_doc(doc: &impl Source, offset: u64, length: usize) -> Result<Vec<u8>> {
    doc.read(offset, length)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn read_write_patch_roundtrip() {
        let dir = tempfile::tempdir().unwrap();
        let p = dir.path().join("x.bin");
        let ps = p.to_string_lossy().to_string();
        write_file(&ps, b"hello", false).unwrap();
        assert_eq!(read_file(&ps).unwrap()["text"], "hello");
        patch(&ps, 1, b"EL").unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"hELlo");
        write_file(&ps, b"!", true).unwrap();
        assert_eq!(fs::read(&p).unwrap(), b"hELlo!");
        assert_eq!(
            list_dir(&dir.path().to_string_lossy()).unwrap()["rows"]
                .as_array()
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn loads_an_existing_system_dll() {
        #[cfg(windows)]
        {
            let v = load_dll("kernel32.dll").unwrap();
            assert_eq!(v["status"], "Loaded");
        }
    }

    #[test]
    fn runs_a_benign_command() {
        #[cfg(windows)]
        {
            let v = shell(None, "echo hi", true, true).unwrap();
            assert_eq!(v["exitCode"], "0");
        }
        #[cfg(not(windows))]
        {
            let v = shell(None, "echo hi", true, true).unwrap();
            assert_eq!(v["exitCode"], "0");
        }
    }
}
