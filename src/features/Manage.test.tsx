import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { call } from "../lib/ipc";
import { jobs, prefs, ui, type Tab } from "../stores/state";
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

const invalid = {
  id: "bad",
  name: "old.yar",
  source: "rule Old { condition: missing }",
  checksum: "123",
  updated: "2026-01-01",
  enabled: false,
  compileError: "Unknown identifier: missing",
  warnings: [],
  rules: [],
  disabled: [],
};

it("keeps an invalid collection visible and removable without enabling it", async () => {
  vi.mocked(call).mockResolvedValueOnce([invalid]).mockResolvedValueOnce([]);
  render(<Rules />);
  expect((await screen.findByRole("alert")).textContent).toBe(
    invalid.compileError,
  );
  expect(screen.getByText(invalid.source)).toBeTruthy();
  expect(screen.getByText(/Excluded from scans/)).toBeTruthy();
  const box = screen.getByLabelText(invalid.name) as HTMLInputElement;
  expect(box.disabled).toBe(true);
  expect(box.checked).toBe(false);
  expect((screen.getByTitle("Refresh") as HTMLButtonElement).disabled).toBe(
    false,
  );
  fireEvent.click(screen.getByTitle("Remove"));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  expect(call).toHaveBeenCalledWith("rules", {
    action: "remove",
    id: invalid.id,
    rule: undefined,
  });
});

it("blocks scanning when only broken collections are available", async () => {
  jobs.setState({ items: {} });
  vi.mocked(call).mockResolvedValueOnce([invalid]);
  render(<Rules d={tab} />);
  expect((await screen.findByRole("alert")).textContent).toBe(
    invalid.compileError,
  );
  expect(
    (screen.getByRole("button", { name: "Scan file" }) as HTMLButtonElement)
      .disabled,
  ).toBe(true);
});

it.each([
  ["en", "depends on"],
  ["vi", "phụ thuộc vào"],
] as const)(
  "names the dependent rule in %s and keeps the active scan on rejected changes",
  async (lang, phrase) => {
    const previous = prefs.getState().lang;
    prefs.setState({ lang });
    ui.setState({ error: "" });
    try {
      vi.mocked(call)
        .mockResolvedValueOnce([
          {
            id: "linked",
            name: "linked.yar",
            source:
              "rule Base { condition: true } rule NeedsBase { condition: Base }",
            checksum: "abc",
            updated: "2026-01-01",
            enabled: true,
            warnings: [],
            disabled: [],
            rules: [
              { namespace: "default", name: "Base" },
              { namespace: "default", name: "NeedsBase" },
            ],
          },
        ])
        .mockRejectedValueOnce({
          kind: "RuleDependency",
          rule: "Base",
          dependent: "NeedsBase",
        });
      const { unmount } = render(<Rules />);
      const box = (await screen.findByRole("checkbox", {
        name: /^default \/ Base\b/,
      })) as HTMLInputElement;
      fireEvent.click(box);
      await waitFor(() =>
        expect(ui.getState().error).toContain("NeedsBase " + phrase + " Base"),
      );
      expect(call).toHaveBeenCalledWith("rules", {
        action: "rule",
        id: "linked",
        rule: "Base",
      });
      expect(box.checked).toBe(true);
      expect(jobs.getState().items.Ayara).toEqual(scan);
      unmount();
    } finally {
      prefs.setState({ lang: previous });
      ui.setState({ error: "" });
    }
  },
);
