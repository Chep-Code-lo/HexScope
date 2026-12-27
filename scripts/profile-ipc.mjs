// Debug-only, opt-in Vite transforms. No profiler code is bundled into the app.
import { drive } from "./profile-host.mjs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import assert from "node:assert/strict";

const root = resolve(process.env.HEXSCOPE_AUDIT_ROOT || ".");
const exe = resolve(
  process.env.HEXSCOPE_PROFILE_EXE || "target/debug/hexscope.exe",
);
const port = Number(process.env.HEXSCOPE_PROFILE_PORT || 1420);
const label = process.argv[2] || "ipc";
for (const option of process.argv.slice(3)) {
  if (!["--bundled", "--quick", "--jobs"].includes(option))
    throw Error("Unknown profiling flag " + option);
}
const quick = process.argv.includes("--quick");
const frontend = process.argv.includes("--bundled") ? "bundled" : "development";
function replace(source, pattern, code) {
  if (!source.includes(pattern))
    throw Error("Profiling hook moved: " + pattern);
  return source.replace(pattern, code);
}
const plugin = {
  name: "hexscope-timing",
  enforce: "pre",
  transform(src, id) {
    if (id.endsWith("/src/lib/ipc.ts")) {
      return replace(
        src,
        "return invoke(cmd, args);",
        `
    const p=globalThis.__phase2;
    if(!p)return invoke(cmd,args);
    const seq=++p.seq;
    const rec={seq,cmd,group:p.group,ui:!p.direct,begin:performance.now(),interaction:p.action,write:!!(args?.change||args?.remove)};
    p.events.push(rec);
    if(cmd==="inspect"&&!p.direct){rec.scheduled=p.inspectorEffect;}
    return invoke(cmd,args,{headers:{"x-hexscope-profile":String(seq)}}).then(value=>{
      rec.end=performance.now();
      if(cmd==="boot"||cmd==="list_recent_files"||cmd==="poll")rec.bytes=new TextEncoder().encode(JSON.stringify(value)).length;
      if(value && typeof value==="object" && !p.direct)p.keys.set(value,rec);
      if(cmd==="poll")rec.status=value.status;
      return value;
    },e=>{rec.end=performance.now();rec.error=true;rec.cancelled=String(e).includes("Cancelled");throw e;});`,
      );
    }
    if (id.endsWith("/src/main.tsx")) {
      return (
        'import {Profiler as TimingProfiler} from "react";\n' +
        replace(
          src,
          ".render(<App />);",
          '.render(<TimingProfiler id="app" onRender={(_id,_phase,actual,_base,started,commit)=>globalThis.__phase2?.commit(actual,started,commit)}><App /></TimingProfiler>);',
        )
      );
    }
    if (id.endsWith("/src/features/hex/Hex.tsx")) {
      return replace(
        replace(
          src,
          'if (d.size !== "0") {',
          'if (d.size !== "0") { if(globalThis.__phase2)globalThis.__phase2.inspectorEffect=performance.now();',
        ),
        "if (live) set({ id: d.id, at, little, data: r });",
        "globalThis.__phase2?.update(r,live); if (live) set({ id: d.id, at, little, data: r });",
      );
    }
    if (id.endsWith("/src/stores/state.ts")) {
      return src
        .replaceAll(
          "update(id, { notes });",
          "globalThis.__phase2?.update(notes,!!findTab(id)); update(id, { notes });",
        )
        .replace(
          "if (findTab(doc.id)?.notes === undefined) update(doc.id, { notes });",
          "globalThis.__phase2?.update(notes,findTab(doc.id)?.notes===undefined && !!findTab(doc.id)); if (findTab(doc.id)?.notes === undefined) update(doc.id, { notes });",
        );
    }
  },
};
const jobsOnly = process.argv.includes("--jobs");
await drive(
  {
    label,
    exe,
    root,
    port,
    plugin,
    largeFiles: jobsOnly ? 3 : 1,
    profileMemory: jobsOnly,
    seconds: 120,
  },
  async ({ page, events, errors, save, cdp }) => {
    await page.evaluate(async () => {
      window.p = window.__phase2 = {
        group: "warm",
        events: [],
        renders: [],
        tasks: [],
        pending: [],
        keys: new WeakMap(),
        seq: 0,
        action: 0,
        update(value, live) {
          const e = this.keys.get(value);
          if (!e) return;
          if (!live) {
            e.stale = true;
            return;
          }
          e.state = performance.now();
          this.pending.push(e);
        },
        commit(actual, start, commit) {
          this.renders.push({ group: this.group, actual, start, commit });
          const pending = this.pending.splice(0);
          if (!pending.length) return;
          for (const ev of pending) ev.commit = commit;
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              for (const ev of pending) ev.visible = performance.now();
            }),
          );
        },
      };
      new PerformanceObserver((entries) => {
        for (const entry of entries.getEntries())
          p.tasks.push([entry.startTime, entry.duration]);
      }).observe({ type: "longtask" });
      // Tag benchmark requests separately from requests made by the UI itself.
      window.direct = (cmd, args) => {
        p.direct = true;
        try {
          return io.call(cmd, args);
        } finally {
          p.direct = false;
        }
      };
      window.wait = (ms) => new Promise((r) => setTimeout(r, ms));
      window.probe = async (n, action) => {
        const tab = s.docs.getState().tabs[0];
        for (let i = 0; i < n; i++) {
          p.action = performance.now();
          if (action) await action(i);
          await Promise.all([
            direct("notes", { id: tab.id }),
            direct("inspect", {
              id: tab.id,
              offset: String(i % 256),
              little: true,
            }),
          ]);
        }
      };
      await s.open(false, keys[0]);
      await paint();
      await probe(10);
      for (let i = 0; i < 5; i++)
        await direct("read", {
          id: s.current().id,
          offset: "0",
          length: 65536,
        });
    });
    if (jobsOnly) {
      const runs = [];
      const taskTime = async () =>
        (await cdp.send("Performance.getMetrics")).metrics.find(
          (m) => m.name === "TaskDuration",
        ).value;
      await page.evaluate(async () => {
        await closeTabs();
        for (const key of keys.slice(-3)) await s.open(false, key);
        s.go("home");
        await wait(300);
      });
      for (const mode of ["single", "triple", "cancel", "close"]) {
        const cpu = await taskTime();
        const run = await page.evaluate(async (mode) => {
          p.group = mode;
          const tabs = s.docs
            .getState()
            .tabs.slice(0, mode === "single" ? 1 : 3);
          const begin = performance.now(),
            wall = Date.now();
          const work = tabs.map((t) => s.run(t.id, "hash"));
          if (mode === "cancel" || mode === "close") {
            await wait(500);
            if (mode === "cancel") {
              const jobs = Object.values(s.jobs.getState().items);
              if (jobs.length !== 3) throw Error("Missing active jobs");
              await Promise.all(
                jobs.map((j) => io.call("cancel", { job: j.id })),
              );
            } else await closeTabs();
          }
          const status = (await Promise.all(work)).map(
            (j) => j?.status || "Released",
          );
          const elapsed = performance.now() - begin;
          const end = p.events.length;
          await wait(500);
          const latePolls = p.events
            .slice(end)
            .filter((e) => e.cmd === "poll").length;
          const polls = p.events.filter(
            (e) => e.group === mode && e.cmd === "poll",
          );
          return {
            mode,
            status,
            wall,
            elapsed,
            latePolls,
            polls: polls.length,
            bytes: polls.reduce((s, e) => s + e.bytes, 0),
            stored: Object.keys(s.jobs.getState().items).length,
          };
        }, mode);
        run.rendererTaskMs = ((await taskTime()) - cpu) * 1000;
        runs.push(run);
        console.info(JSON.stringify(run));
        assert.equal(run.latePolls, 0);
        assert.ok(
          run.status.every(
            (s) =>
              s ===
              (mode === "cancel"
                ? "Cancelled"
                : mode === "close"
                  ? "Released"
                  : "Completed"),
          ),
        );
        if (mode === "close") assert.equal(run.stored, 0);
      }
      await save("jobs", {
        runs,
        events,
        records: await page.evaluate(() => p.events),
        errors,
      });
      assert.deepEqual(errors, []);
      return;
    }
    const checkpoints = {};
    async function collect(name) {
      await delay(200);
      const result = await page.evaluate(() => ({
        records: p.events,
        commits: p.renders,
        tasks: p.tasks,
        activeJobs: Object.keys(s.jobs.getState().items).length,
      }));
      checkpoints[name] = {
        calls: result.records.length,
        backend: events.length,
      };
      await save("traces", {
        frontend,
        ...result,
        events,
        checkpoints,
        errors,
      });
      console.info(name, checkpoints[name]);
      if (!events.length)
        throw Error(
          "No matching Rust profiling events. Build the debug host with timing support.",
        );
    }
    await page.evaluate(async () => {
      p.group = "IPC01";
      const id = s.current().id;
      await probe(110);
      for (let i = 0; i < 110; i++) {
        const data = await direct("read", {
          id,
          offset: String((i % 4) * 65536),
          length: 65536,
        });
        if (data.byteLength !== 65536) throw Error("Unexpected byte range");
      }
      for (let i = 0; i < 105; i++) {
        const b = await direct("boot");
        const list = await direct("list_recent_files");
        if (JSON.stringify(list) !== JSON.stringify(b.recent))
          throw Error("Recent ordering differs");
      }
    });
    await collect("IPC01");
    await page.evaluate(async () => {
      p.group = "prepare";
      for (const k of keys.slice(1, 5)) await s.open(false, k);
      await paint();
      p.group = "IPC02";
      const tabs = s.docs.getState().tabs;
      await probe(105, async (i) => {
        s.activate(tabs[i % tabs.length].id);
        await paint();
      });
    });
    await collect("IPC02");
    await page.evaluate(async () => {
      p.group = "IPC03";
      for (let j = 0; j < 7; j++) {
        for (let i = 5; i < 20; i++) {
          p.action = performance.now();
          await s.open(false, keys[i]);
          await probe(1);
        }
        for (const tab of s.docs.getState().tabs.slice(5))
          await s.close(tab.id);
      }
    });
    await collect("IPC03");
    await page.evaluate(async () => {
      p.group = "prepare";
      s.go("hex");
      await paint();
    });
    await page.locator(".hexrow [data-at]").first().waitFor();
    await page.evaluate(async () => {
      p.group = "IPC04";
      const scroller = document.querySelector(".hexscroll");
      await probe(105, async () => {
        scroller.scrollTop += 24;
        await new Promise(requestAnimationFrame);
      });
      p.group = "prepare";
      await s.open(false, keys[19]);
      await paint();
      p.group = "IPC05";
      const tab = s.current();
      const work = s.run(tab.id, "hash");
      for (
        let i = 0;
        i < 100 && !Object.values(s.jobs.getState().items).length;
        i++
      )
        await wait(10);
      const job = Object.values(s.jobs.getState().items).find(
        (j) => j.doc === tab.id && j.kind === "hash",
      );
      if (!job) throw Error("Missing job");
      await probe(105);
      const last = await work;
      if (last?.status !== "Completed") throw Error("Hash did not finish");
    });
    await collect("IPC05");
    await page.evaluate(async () => {
      p.group = "prepare";
      s.activate(s.docs.getState().tabs[0].id);
      s.go("notes");
      await paint();
      const id = s.current().id;
      const edit = {
        id: "",
        offset: "0",
        length: "1",
        body: "test",
        color: "#60a5fa",
      };
      p.group = "IPC06";
      for (let i = 0; i < 105; i++) {
        p.action = performance.now();
        await Promise.all([
          s.changeNotes(id, { change: { ...edit, body: "note-" + i } }),
          probe(1),
        ]);
        edit.id = s.current().notes[0].id;
        if (!edit.id) throw Error("Note did not persist");
      }
      await s.changeNotes(id, { remove: edit.id });
      if (s.current().notes.length) throw Error("Fixture notes remain");
      await paint();
    });
    await collect("IPC06");
    await page.evaluate(
      async (n) => {
        p.group = "prepare";
        s.go("hex");
        await paint();
        await wait(150);
        const tab = s.current();
        p.group = "IPC07";
        for (let i = 0; i < n; i++) {
          p.action = performance.now();
          s.select(tab.id, BigInt(i + 1));
          await wait(58);
        }
        await wait(150);
        await closeTabs();
        p.group = "mixed";
        for (let i = 0; i < n; i++) {
          p.action = performance.now();
          await s.open(false, keys[2]);
          await paint();
          s.go("hex");
          await paint();
          for (
            let retry = 0;
            retry < 80 && !document.querySelector(".hexrow [data-at]");
            retry++
          )
            await paint();
          if (!document.querySelector(".hexrow [data-at]"))
            throw Error("Missing hex rows");
          await closeTabs();
        }
        p.group = "end";
        await wait(200);
      },
      quick ? 20 : 110,
    );
    await collect("mixed");
    assert.equal(errors.length, 0);
    assert.ok(events.some((e) => e.cmd === "inspect" && e.totalUs > 0));
  },
);
