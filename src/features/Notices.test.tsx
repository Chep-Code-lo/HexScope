import { render, screen, fireEvent } from "@testing-library/react";
import { vi } from "vitest";
import { Notices } from "./Notices";
import { ui } from "../stores/state";
afterEach(() => {
  vi.unstubAllGlobals();
  ui.setState({ error: "" });
});
it("loads notices on expansion, limits the page and searches other pages", async () => {
  const text = Array.from({ length: 243 }, (_, i) => "Package-" + i).join("\n");
  const read = vi.fn().mockResolvedValue(new Response(text));
  vi.stubGlobal("fetch", read);
  render(<Notices />);
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Third-party licenses"));
  const input = await screen.findByRole("searchbox");
  const value = () => screen.getByRole<HTMLTextAreaElement>("textbox").value;
  expect(value().split("\n")).toHaveLength(120);
  expect(value()).not.toContain("Package-120");
  fireEvent.click(screen.getByText("Next"));
  expect(value()).toContain("Package-120");
  fireEvent.change(input, { target: { value: "package-242" } });
  expect(value()).toContain("Package-242");
  fireEvent.change(input, { target: { value: "missing" } });
  expect(value()).toBe("No results");
  expect(read).toHaveBeenCalledTimes(1);
});
it("retries a failed local notice read", async () => {
  const read = vi
    .fn()
    .mockRejectedValueOnce(new Error("unavailable"))
    .mockResolvedValueOnce(new Response("license"));
  vi.stubGlobal("fetch", read);
  render(<Notices />);
  fireEvent.click(screen.getByText("Third-party licenses"));
  const retry = await screen.findByRole("button", { name: "Refresh" });
  expect(ui.getState().error).toBe("unavailable");
  fireEvent.click(retry);
  expect(await screen.findByDisplayValue("license")).toBeTruthy();
});
