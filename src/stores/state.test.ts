import { vi } from "vitest";
import { call } from "../lib/ipc";
import {
  open,
  close,
  activate,
  docs,
  select,
  selection,
  change,
  prefs,
  saveSession,
  restore,
  defaults,
  library,
  ui,
} from "./state";
import type { Doc, Boot } from "../lib/types";
vi.mock("../lib/ipc", () => ({ native: true, call: vi.fn() }));
const file = (key: string): Doc => ({
  id: key,
  key,
  path: "test/" + key,
  size: "12",
  format: "Binary",
  modified: "",
  created: "",
  magic: "",
  name: key,
  changed: false,
  permissions: "Read-only",
});
const boot: Boot = {
  recent: [],
  spaces: [],
  workspace: { id: "w", name: "Testing" },
  settings: {},
  session: null,
};
beforeEach(() => {
  docs.setState({ tabs: [], active: "", screen: "home" });
  library.setState(boot);
  prefs.setState(defaults);
  vi.mocked(call).mockReset();
  vi.mocked(call).mockImplementation(async (cmd, args) => {
    switch (cmd) {
      case "pick":
        return [file("a"), file("b")];
      case "boot":
        return boot;
      case "recent":
        return file((args as { key: string }).key);
      case "notes":
        return [];
      default:
        return undefined;
    }
  });
});
it("opens multiple files, keeps independent selections and closes active tab", async () => {
  await open();
  expect(docs.getState().active).toBe("b");
  select("b", 3n);
  activate("a");
  select("a", 8n);
  expect(selection.getState().b.at).toBe(3n);
  await close("a");
  expect(docs.getState().active).toBe("b");
  expect(selection.getState().a).toBeUndefined();
  expect(call).toHaveBeenCalledWith("release", { id: "a" });
});
it("persists preferences and restores workspace positions", async () => {
  change({ lang: "vi", theme: "light" });
  await saveSession();
  expect(call).toHaveBeenCalledWith("settings", {
    value: expect.objectContaining({ lang: "vi", theme: "light" }),
  });
  await restore({
    ...boot,
    settings: { lang: "vi" },
    session: {
      tabs: [{ key: "a", view: "hex", offset: "11" }],
      active: "a",
      layout: { side: 220, right: 0, bottom: 0, ratio: 50, split: "none" },
    },
  });
  expect(docs.getState().screen).toBe("hex");
  expect(selection.getState().a.at).toBe(11n);
  expect(prefs.getState().lang).toBe("vi");
});
it("does not reuse an offset after external modification", async () => {
  select("b", 0n);
  vi.mocked(call).mockResolvedValueOnce({ ...file("b"), changed: true });
  await restore({
    ...boot,
    session: {
      tabs: [{ key: "b", view: "hex", offset: "9" }],
      active: "b",
      layout: { side: 0, right: 0, bottom: 0, ratio: 50, split: "none" },
    },
  });
  expect(selection.getState().b.at).toBe(0n);
});
it("reports a rejected native picker", async () => {
  vi.mocked(call).mockRejectedValueOnce("PermissionDenied");
  await open();
  expect(ui.getState().error).toBe("PermissionDenied");
  expect(ui.getState().busy).toBe(0);
});
