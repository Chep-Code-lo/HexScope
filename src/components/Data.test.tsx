import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { vi } from "vitest";
import * as state from "../stores/state";
import { rowRange } from "../lib/rowRange";
import { Table } from "./Data";

beforeEach(() => {
  vi.spyOn(Element.prototype, "clientHeight", "get").mockReturnValue(192);
});
afterEach(() => {
  vi.restoreAllMocks();
  state.selection.setState({}, true);
  state.docs.setState({ tabs: [], active: "", screen: "home" });
});

it("copies the selected record after sorting, drops filtered and replaced records", async () => {
  const rows = [{ name: "Zeta" }, { name: "Alpha" }];
  const copied = vi.spyOn(state, "copy").mockImplementation(() => {});
  const { rerender } = render(<Table rows={rows} />);
  fireEvent.click(screen.getByText("Zeta"));
  fireEvent.click(screen.getByRole("columnheader"));
  const table = screen.getByRole("table");
  expect(table.querySelector(".tr.marked")?.textContent).toBe("Zeta");
  expect(table.querySelector(".tr")?.textContent).toBe("Alpha");
  fireEvent.keyDown(table, { ctrlKey: true, key: "c" });
  expect(copied).toHaveBeenLastCalledWith("Zeta");
  fireEvent.change(screen.getByLabelText("Search"), {
    target: { value: "Alpha" },
  });
  await waitFor(() => expect(screen.queryByText("Zeta")).toBeNull());
  expect(screen.queryByTitle("Copy row")).toBeNull();
  fireEvent.click(screen.getByText("Alpha"));
  rerender(<Table rows={[{ name: "Alpha 2" }]} />);
  fireEvent.keyDown(table, { ctrlKey: true, key: "c" });
  expect(copied).toHaveBeenCalledTimes(1);
  expect(table.querySelector(".tr.marked")).toBeNull();
});

it("preserves a 64-bit field range on double-click and maps byte lengths for Unicode", () => {
  const size = String(2n ** 60n);
  const d: state.Tab = {
    id: "a",
    key: "a",
    name: "a",
    path: "a",
    size,
    format: "Binary",
    created: "",
    modified: "",
    permissions: "",
    magic: "",
    changed: false,
    view: "headers",
  };
  state.docs.setState({ active: d.id, tabs: [d], screen: d.view });
  const at = 2n ** 55n + 9n;
  render(
    <Table
      d={d}
      rows={[
        { name: "field", offset: String(at), size: "8" },
        { name: "next field", offset: String(at + 8n), size: "1" },
      ]}
    />,
  );
  fireEvent.click(screen.getByText("field"));
  expect(screen.getByTitle("Copy row")).toBeTruthy();
  act(() => state.select(d.id, at + 8n));
  expect(screen.queryByTitle("Copy row")).toBeNull();
  expect(document.querySelectorAll(".tr.marked")).toHaveLength(1);
  expect(document.querySelector(".tr.marked")?.textContent).toContain(
    "next field",
  );
  fireEvent.doubleClick(screen.getByText("field"));
  expect(state.selection.getState().a).toEqual({ at, end: at + 7n });
  expect(state.docs.getState().screen).toBe("hex");
  expect(
    rowRange({ offset: "2", encoding: "UTF-16 LE", length: 3, bytes: 6 }, size),
  ).toEqual({ start: 2n, end: 7n });
  expect(rowRange({ offset: "8" }, "8")).toBeUndefined();
  expect(rowRange({ offset: null }, "8")).toBeUndefined();
  expect(rowRange({ offset: "-1" }, "8")).toBeUndefined();
});

it("keeps overlapping assembly rows mounted without formatting them again on scroll", () => {
  let reads = 0;
  const rows = Array.from({ length: 512 }, (_, i) => ({
    get operands() {
      if (i === 2) reads++;
      return "eax, [ebx + " + i + "]";
    },
  }));
  render(<Table rows={rows} columns={["operands"]} />);
  const table = screen.getByRole("table");
  const retained = table.querySelectorAll(".cell")[2];
  expect(retained.textContent).toBe("eax, [ebx + 2]");
  expect(retained.children).toHaveLength(2);
  const initial = reads;
  expect(initial).toBeGreaterThan(0);
  expect(table.querySelectorAll(".tr").length).toBeLessThan(24);
  table.scrollTop = 64;
  fireEvent.scroll(table);
  expect(table.contains(retained)).toBe(true);
  expect(reads).toBe(initial);
});
