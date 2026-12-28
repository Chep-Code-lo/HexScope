import { useState } from "react";
import {
  Activity,
  Copy,
  Download,
  FilePen,
  FolderOpen,
  Globe,
  Network,
  Play,
  ShieldAlert,
  Skull,
  Terminal,
  Trash2,
  Upload,
} from "lucide-react";
import { bytesFromHex, bytesFromText, call } from "../lib/ipc";
import { useT } from "../lib/i18n";
import { error, toast, copy as copyValue, add, current } from "../stores/state";

export function RedTeam() {
  const t = useT(),
    [result, setResult] = useState<{ label: string; value: unknown }>(),
    [busy, setBusy] = useState(false),
    d = current();
  async function act(label: string, work: () => Promise<unknown>) {
    setBusy(true);
    try {
      const value = await work();
      setResult({ label, value });
      toast(label + " ✓");
    } catch (e) {
      error(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="scroll pad">
      <div className="tools">
        <h2>
          <Skull />
          {t("redteam")}
        </h2>
        <small className="danger ml-auto">RED TEAM</small>
      </div>
      <p>{t("rtHint")}</p>
      <PathTools act={act} busy={busy} />
      <WriteTools act={act} busy={busy} />
      <CopyTools act={act} busy={busy} />
      <ExecTools act={act} busy={busy} sample={d?.id} />
      <ProcessTools act={act} busy={busy} />
      <NetworkTools act={act} busy={busy} />
      <YaraTools act={act} busy={busy} />
      {result && (
        <>
          <h3>
            {t("rtResult")} · {result.label}
          </h3>
          <div className="tools">
            <button onClick={() => copyValue(JSON.stringify(result.value, null, 2))}>
              <Copy />
              {t("copy")}
            </button>
          </div>
          <pre className="preview">{JSON.stringify(result.value, null, 2)}</pre>
        </>
      )}
    </div>
  );
}

type Act = (label: string, work: () => Promise<unknown>) => Promise<void>;

function TextBox({
  label,
  value,
  set,
  placeholder,
}: {
  label: string;
  value: string;
  set: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <label>
      {label}
      <input
        aria-label={label}
        value={value}
        placeholder={placeholder}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}

function Check({
  label,
  value,
  set,
}: {
  label: string;
  value: boolean;
  set: (v: boolean) => void;
}) {
  return (
    <label>
      {label}
      <input
        type="checkbox"
        checked={value}
        onChange={(e) => set(e.target.checked)}
      />
    </label>
  );
}

function PathTools({ act, busy }: { act: Act; busy: boolean }) {
  const t = useT(),
    [path, setPath] = useState(""),
    [paths, setPaths] = useState(""),
    [offset, setOffset] = useState("0"),
    [length, setLength] = useState("64"),
    d = current();
  return (
    <>
      <h3>
        <FolderOpen />
        {t("rtOpen")}
      </h3>
      <div className="tools bar">
        <TextBox
          label={t("rtPath")}
          value={path}
          set={setPath}
          placeholder="C:\\Windows\\System32\\notepad.exe"
        />
        <button
          disabled={busy || !path}
          onClick={() => void act(t("rtStat"), () => call("rt_stat", { path }))}
        >
          <Activity />
          {t("rtStat")}
        </button>
        <button
          disabled={busy || !path}
          onClick={() =>
            void act(t("rtReadFile"), () => call("rt_read_file", { path }))
          }
        >
          <Download />
          {t("rtReadFile")}
        </button>
        <button
          disabled={busy || !path}
          onClick={() =>
            void act(t("rtListDir"), () => call("rt_list_dir", { path }))
          }
        >
          <FolderOpen />
          {t("rtListDir")}
        </button>
        <button
          className="danger"
          disabled={busy || !path}
          onClick={() =>
            void act(t("rtRemove"), () => call("rt_remove", { path }))
          }
        >
          <Trash2 />
          {t("rtRemove")}
        </button>
      </div>
      <div className="tools bar">
        <TextBox label={t("rtOffset")} value={offset} set={setOffset} />
        <TextBox label={t("rtLength")} value={length} set={setLength} />
        <button
          disabled={busy || !path}
          onClick={() =>
            void act(t("rtReadRange"), () =>
              call("rt_read_range", { path, offset, length: Number(length) }),
            )
          }
        >
          <Download />
          {t("rtReadRange")}
        </button>
        <button
          disabled={busy || !paths.trim()}
          onClick={() => {
            const value = paths
              .split(/\r?\n/)
              .map((v) => v.trim())
              .filter(Boolean);
            void act(t("rtOpen"), () => call("rt_open", { paths: value }));
          }}
        >
          <FolderOpen />
          {t("rtOpen")}
        </button>
      </div>
      <label>
        {t("rtPaths")}
        <textarea
          aria-label={t("rtPaths")}
          rows={2}
          value={paths}
          onChange={(e) => setPaths(e.target.value)}
        />
      </label>
      {d && (
        <button
          disabled={busy}
          onClick={() =>
            void act(t("rtOpen"), () => call("rt_open", { paths: [d.path] }))
          }
        >
          <FolderOpen />
          {t("rtOpen")} · {d.name}
        </button>
      )}
    </>
  );
}

function WriteTools({ act, busy }: { act: Act; busy: boolean }) {
  const t = useT(),
    [path, setPath] = useState(""),
    [data, setData] = useState(""),
    [hex, setHex] = useState(false),
    [append, setAppend] = useState(false),
    [offset, setOffset] = useState("0"),
    [length, setLength] = useState("0");
  const payload = () =>
    hex ? bytesFromHex(data) : bytesFromText(data);
  return (
    <>
      <h3>
        <FilePen />
        {t("rtWriteFile")}
      </h3>
      <div className="tools bar">
        <TextBox label={t("rtPath")} value={path} set={setPath} />
        <Check label={t("rtHexText")} value={hex} set={setHex} />
        <Check label={t("rtAppend")} value={append} set={setAppend} />
        <button
          className="danger"
          disabled={busy || !path}
          onClick={() =>
            void act(t("rtWriteFile"), () =>
              call("rt_write_file", { path, data: payload(), append }),
            )
          }
        >
          <FilePen />
          {t("rtWriteFile")}
        </button>
      </div>
      <label>
        {t("rtData")}
        <textarea
          aria-label={t("rtData")}
          rows={3}
          value={data}
          onChange={(e) => setData(e.target.value)}
        />
      </label>
      <div className="tools bar">
        <TextBox label={t("rtOffset")} value={offset} set={setOffset} />
        <button
          className="danger"
          disabled={busy || !path}
          onClick={() =>
            void act(t("rtPatch"), () =>
              call("rt_patch", { path, offset, data: payload() }),
            )
          }
        >
          <FilePen />
          {t("rtPatch")}
        </button>
        <TextBox label={t("rtLength")} value={length} set={setLength} />
        <button
          className="danger"
          disabled={busy || !path}
          onClick={() =>
            void act(t("rtTruncate"), () =>
              call("rt_truncate", { path, length }),
            )
          }
        >
          <FilePen />
          {t("rtTruncate")}
        </button>
      </div>
    </>
  );
}

function CopyTools({ act, busy }: { act: Act; busy: boolean }) {
  const t = useT(),
    [from, setFrom] = useState(""),
    [to, setTo] = useState(""),
    [overwrite, setOverwrite] = useState(true);
  return (
    <>
      <h3>
        <Copy />
        {t("rtCopy")}
      </h3>
      <div className="tools bar">
        <TextBox label={t("rtFrom")} value={from} set={setFrom} />
        <TextBox label={t("rtTo")} value={to} set={setTo} />
        <Check label={t("rtOverwrite")} value={overwrite} set={setOverwrite} />
        <button
          disabled={busy || !from || !to}
          onClick={() =>
            void act(t("rtCopy"), () =>
              call("rt_copy", { from, to, overwrite }),
            )
          }
        >
          <Copy />
          {t("rtCopy")}
        </button>
      </div>
    </>
  );
}

function ExecTools({
  act,
  busy,
  sample,
}: {
  act: Act;
  busy: boolean;
  sample?: string;
}) {
  const t = useT(),
    [executable, setExe] = useState(""),
    [command, setCommand] = useState(""),
    [shell, setShell] = useState(true),
    [wait, setWait] = useState(true);
  return (
    <>
      <h3>
        <Terminal />
        {t("rtExec")}
      </h3>
      <div className="tools bar">
        <TextBox
          label={t("rtExecutable")}
          value={executable}
          set={setExe}
          placeholder="C:\\Windows\\System32\\cmd.exe"
        />
        <TextBox label={t("rtCommand")} value={command} set={setCommand} />
        <Check label={t("rtShell")} value={shell} set={setShell} />
        <Check label={t("rtWait")} value={wait} set={setWait} />
        <button
          className="danger"
          disabled={busy || (!command && !executable)}
          onClick={() =>
            void act(t("rtExec"), () =>
              call("rt_exec", {
                executable: executable || undefined,
                command,
                shell,
                wait,
              }),
            )
          }
        >
          <Terminal />
          {t("rtExec")}
        </button>
        <button
          className="danger"
          disabled={busy || !sample}
          onClick={() =>
            void act(t("rtRunSample"), () =>
              call("rt_run_sample", { id: sample!, wait }),
            )
          }
        >
          <Play />
          {t("rtRunSample")}
        </button>
      </div>
      <div className="tools bar">
        <TextBox label={t("rtPath")} value={executable} set={setExe} />
        <button
          className="danger"
          disabled={busy || !executable}
          onClick={() =>
            void act(t("rtLoadDll"), () =>
              call("rt_load_dll", { path: executable }),
            )
          }
        >
          <Skull />
          {t("rtLoadDll")}
        </button>
      </div>
    </>
  );
}

function ProcessTools({ act, busy }: { act: Act; busy: boolean }) {
  const t = useT(),
    [pid, setPid] = useState("");
  return (
    <>
      <h3>
        <Network />
        {t("rtProcesses")}
      </h3>
      <div className="tools bar">
        <button
          disabled={busy}
          onClick={() => void act(t("rtProcesses"), () => call("rt_processes"))}
        >
          <Network />
          {t("rtProcesses")}
        </button>
        <TextBox label={t("rtPid")} value={pid} set={setPid} />
        <button
          className="danger"
          disabled={busy || !pid}
          onClick={() =>
            void act(t("rtKill"), () =>
              call("rt_kill", { pid: Number(pid) }),
            )
          }
        >
          <Skull />
          {t("rtKill")}
        </button>
      </div>
    </>
  );
}

function NetworkTools({ act, busy }: { act: Act; busy: boolean }) {
  const t = useT(),
    [url, setUrl] = useState("https://example.com/"),
    [method, setMethod] = useState("GET"),
    [headers, setHeaders] = useState(""),
    [body, setBody] = useState(""),
    [insecure, setInsecure] = useState(false),
    [max, setMax] = useState("1048576"),
    [uploadUrl, setUploadUrl] = useState("http://127.0.0.1:8000/upload"),
    [uploadPath, setUploadPath] = useState("");
  return (
    <>
      <h3>
        <Globe />
        {t("rtHttp")}
      </h3>
      <div className="tools bar">
        <TextBox label={t("rtUrl")} value={url} set={setUrl} />
        <TextBox label={t("rtMethod")} value={method} set={setMethod} />
        <TextBox label={t("rtHeaders")} value={headers} set={setHeaders} />
        <Check label={t("rtInsecure")} value={insecure} set={setInsecure} />
        <TextBox label={t("rtMax")} value={max} set={setMax} />
        <button
          disabled={busy || !url}
          onClick={() =>
            void act(t("rtHttp"), () =>
              call("rt_http", {
                url,
                method,
                body: body ? bytesFromText(body) : undefined,
                headers: headers || undefined,
                insecure,
                max: Number(max),
              }),
            )
          }
        >
          <Globe />
          {t("rtHttp")}
        </button>
      </div>
      <label>
        {t("rtData")}
        <textarea
          aria-label={t("rtData")}
          rows={2}
          value={body}
          onChange={(e) => setBody(e.target.value)}
        />
      </label>
      <div className="tools bar">
        <TextBox label={t("rtUrl")} value={uploadUrl} set={setUploadUrl} />
        <TextBox label={t("rtPath")} value={uploadPath} set={setUploadPath} />
        <button
          className="danger"
          disabled={busy || !uploadUrl || !uploadPath}
          onClick={() =>
            void act(t("rtUpload"), () =>
              call("rt_upload", { url: uploadUrl, path: uploadPath, insecure }),
            )
          }
        >
          <Upload />
          {t("rtUpload")}
        </button>
      </div>
    </>
  );
}

function YaraTools({ act, busy }: { act: Act; busy: boolean }) {
  const t = useT(),
    [rules, setRules] = useState("tests/fixtures/learning.yar"),
    [target, setTarget] = useState(""),
    [opened, setOpened] = useState(false);
  return (
    <>
      <h3>
        <ShieldAlert />
        {t("rtYara")}
      </h3>
      <div className="tools bar">
        <TextBox label={t("rtRulesPath")} value={rules} set={setRules} />
        <TextBox label={t("rtTarget")} value={target} set={setTarget} />
        <button
          className="danger"
          disabled={busy || !rules || !target}
          onClick={() =>
            void act(t("rtYara"), () => call("rt_yara", { rules, target }))
          }
        >
          <ShieldAlert />
          {t("rtYara")}
        </button>
        <button
          disabled={busy || !target || opened}
          onClick={() => {
            void call("rt_open", { paths: [target] })
              .then((files) => {
                if (files.length) {
                  setOpened(true);
                  add(files);
                }
              })
              .catch(error);
          }}
        >
          <FolderOpen />
          {t("rtOpen")}
        </button>
      </div>
    </>
  );
}
