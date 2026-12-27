import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { call } from "../lib/ipc";
import { jobs, type Tab } from "../stores/state";
import { Reports, Rules } from "./Manage";

vi.mock(import("../lib/ipc"), async (original) => ({
  ...(await original()),
  call: vi.fn(),
}));
const tab: Tab = {
  id: "A",
  name: "a",
  size: "1",
  path: "a",
  key: "a",
  magic: "01",
  permissions: "",
  format: "Binary",
  modified: "",
  created: "",
  changed: false,
  view: "overview",
};
const scan = {
  doc: "A",
  kind: "yara",
  id: "1",
  status: "Completed" as const,
  progress: null,
  error: null,
  started: 0,
  duration: 2,
};
beforeEach(() => {
  vi.resetAllMocks();
  jobs.setState({
    items: { Ayara: scan, Ahash: { ...scan, id: "2", kind: "hash" } },
  });
});
it("keeps scans on picker dismissal and invalidates only scans after import", async () => {
  vi.mocked(call)
    .mockResolvedValueOnce([])
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce([]);
  render(<Rules />);
  const button = screen.getByRole("button", {
    name: "Import rules",
  }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await waitFor(() => expect(button.disabled).toBe(false));
  expect(jobs.getState().items.Ayara).toEqual(scan);
  fireEvent.click(button);
  await waitFor(() => expect(jobs.getState().items.Ayara).toBeUndefined());
  expect(jobs.getState().items.Ahash.id).toBe("2");
});
it("marks unfinished report fields and blocks only a missing CSV table", () => {
  render(<Reports d={tab} />);
  expect(screen.getByRole("status").textContent).toContain("incomplete");
  const exportButton = screen.getByRole("button", {
    name: "Export",
  }) as HTMLButtonElement;
  expect(exportButton.disabled).toBe(false);
  fireEvent.change(screen.getByLabelText("Format"), {
    target: { value: "csv" },
  });
  const table = screen.getByLabelText("Table to export");
  fireEvent.change(table, { target: { value: "strings" } });
  expect(exportButton.disabled).toBe(true);
  fireEvent.change(table, { target: { value: "yara" } });
  expect(exportButton.disabled).toBe(false);
});
