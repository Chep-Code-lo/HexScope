import { render, screen, fireEvent } from "@testing-library/react";
import { Home } from "./components/Home";
import { Shell } from "./components/Shell";
import { prefs, layout } from "./stores/state";
import { parseOffset } from "./lib/ipc";
it("distinguishes safe and out of range offsets", () => {
  expect(parseOffset("0x20000000000001", 2n ** 60n)).toBe(9007199254740993n);
  expect(parseOffset("1", 1n)).toBeNull();
});
it("renders empty recents, palette and keyboard layout", () => {
  render(
    <Shell>
      <Home />
    </Shell>,
  );
  expect(screen.getByText("No recent files")).toBeTruthy();
  fireEvent.keyDown(window, { ctrlKey: true, key: "b" });
  expect(layout.getState().side).toBe(0);
  fireEvent.keyDown(window, { ctrlKey: true, shiftKey: true, key: "P" });
  expect(screen.getByRole("dialog")).toBeTruthy();
});
it("switches language and theme", () => {
  prefs.setState({ lang: "vi", theme: "light" });
  render(
    <Shell>
      <Home />
    </Shell>,
  );
  expect(screen.getByText("Chưa có file gần đây")).toBeTruthy();
  expect(document.documentElement.dataset.theme).toBe("light");
});
