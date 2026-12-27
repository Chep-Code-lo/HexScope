import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { vi } from "vitest";
import { call } from "../lib/ipc";
import { docs, select, ui, type Tab } from "../stores/state";
import { NoteEditor } from "../features/NoteEditor";
import { Shell, drag } from "./Shell";

type Close = (event: { preventDefault: () => void }) => Promise<void>;
const win = vi.hoisted(() => ({
  listen: vi.fn(),
  onDragDropEvent: vi.fn(),
  onCloseRequested: vi.fn<(callback: Close) => Promise<() => void>>(),
  destroy: vi.fn(),
}));
vi.mock("@tauri-apps/api/window", () => ({ getCurrentWindow: () => win }));
vi.mock(import("../lib/ipc"), async (original) => ({
  ...(await original()),
  native: true,
  call: vi.fn(),
}));

beforeEach(() => {
  vi.resetAllMocks();
  docs.setState(docs.getInitialState());
  ui.setState(ui.getInitialState());
  vi.mocked(call).mockImplementation(async (cmd) => {
    if (cmd === "boot")
      return {
        workspace: { id: "w", name: "local" },
        recent: [],
        spaces: [],
        session: null,
        settings: {},
      };
    if (cmd === "initial") return [];
  });
  win.listen.mockResolvedValue(vi.fn());
  win.onDragDropEvent.mockResolvedValue(vi.fn());
  win.onCloseRequested.mockResolvedValue(vi.fn());
});

it("does not destroy the window on a failed save and allows a retry", async () => {
  render(<Shell>{null}</Shell>);
  await waitFor(() => expect(call).toHaveBeenCalledWith("initial"));
  const close = win.onCloseRequested.mock.calls[0][0];
  const event = { preventDefault: vi.fn() };
  vi.mocked(call).mockRejectedValueOnce("DatabaseError");
  await act(() => close(event));
  expect(ui.getState().error).toBe("DatabaseError");
  expect(win.destroy).not.toHaveBeenCalled();
  await act(async () => {
    await Promise.all([close(event), close(event)]);
  });
  expect(win.destroy).toHaveBeenCalledTimes(1);
  expect(event.preventDefault).toHaveBeenCalledTimes(3);
});

it("unsubscribes even when the native listeners finish registering after unmount", async () => {
  const off = vi.fn();
  win.listen.mockResolvedValue(off);
  win.onDragDropEvent.mockResolvedValue(off);
  win.onCloseRequested.mockResolvedValue(off);
  const { unmount } = render(<Shell>{null}</Shell>);
  unmount();
  await Promise.resolve();
  expect(off).toHaveBeenCalledTimes(4);
  expect(call).not.toHaveBeenCalled();
});

it("keeps an open note draft until the user saves or dismisses it", async () => {
  render(<Shell>{null}</Shell>);
  await waitFor(() => expect(call).toHaveBeenCalledWith("initial"));
  const close = win.onCloseRequested.mock.calls[0][0];
  await act(async () => {
    docs.setState({ active: "a" });
    ui.setState({ dialog: "edit:1" });
    await close({ preventDefault: vi.fn() });
  });
  expect(win.destroy).not.toHaveBeenCalled();
  expect(ui.getState().dialog).toBe("edit:1");
  expect(ui.getState().error).toMatch(/note/i);
});

it("stops a resize on pointer cancellation or focus loss", () => {
  const move = vi.fn();
  const { getByRole } = render(
    <button onPointerDown={(e) => drag(e, move)}>Grip</button>,
  );
  const grip = getByRole("button");
  for (const cancel of [
    () => fireEvent.pointerCancel(document),
    () => fireEvent.blur(window),
  ]) {
    fireEvent.pointerDown(grip);
    fireEvent.pointerMove(document);
    expect(move).toHaveBeenCalledTimes(1);
    cancel();
    fireEvent.pointerMove(document);
    expect(move).toHaveBeenCalledTimes(1);
    move.mockClear();
  }
});

it("saves the original note range only once even after a native tab switch", async () => {
  const a: Tab = {
    id: "a",
    key: "a",
    view: "hex",
    name: "a.bin",
    path: "a.bin",
    size: "12",
    changed: false,
    permissions: "",
    format: "Binary",
    created: "",
    modified: "",
    magic: "",
  };
  const b = { ...a, id: "b", key: "b", name: "b.bin" };
  docs.setState({ active: "a", tabs: [a, b] });
  ui.setState({ dialog: "note" });
  select("a", 7n, 3n);
  const { rerender } = render(<NoteEditor d={a} dialog="note" />);
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "pinned" },
  });
  act(() => {
    docs.setState({ active: "b" });
    select("b", 9n);
  });
  rerender(<NoteEditor d={b} dialog="note" />);
  const save = screen.getByRole("button", { name: "Save" });
  vi.mocked(call).mockResolvedValueOnce([]);
  fireEvent.click(save);
  fireEvent.click(save);
  await waitFor(() => expect(ui.getState().dialog).toBe(""));
  expect(call).toHaveBeenCalledTimes(1);
  expect(call).toHaveBeenCalledWith("notes", {
    id: "a",
    change: expect.objectContaining({
      offset: "3",
      length: "5",
      body: "pinned",
    }),
  });
  expect(docs.getState().tabs[1].notes).toBeUndefined();
});
