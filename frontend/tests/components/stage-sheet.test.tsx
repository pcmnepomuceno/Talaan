// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { expect, it } from "vitest";
import { type Stage, StageSheet } from "../../src/components/stage-list";

// Finding 7: Clear all disappears once nothing is set, and with it the focused button.
it("Clear all moves focus to the Show heading before its button goes away", async () => {
  function Page() {
    const [canClear, setCanClear] = useState(true);
    return <StageSheet open onClose={() => {}} value="all" counts={{}} onChange={() => {}} shown={3} canClear={canClear} onClearAll={() => setCanClear(false)} />;
  }
  render(<Page />);
  await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
  expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Show" }));
});

it("a Clear all the screen ignored does not pull focus to the heading when a later change hides it", async () => {
  function Page() {
    const [value, setValue] = useState<Stage>("applied");
    return <StageSheet open onClose={() => {}} value={value} counts={{}} onChange={setValue} shown={3} canClear={value !== "all"} onClearAll={() => {}} />;
  }
  render(<Page />);
  await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
  const all = screen.getByRole("button", { name: "All" });
  await userEvent.click(all);
  expect(screen.queryByRole("button", { name: "Clear all" })).toBeNull();
  expect(document.activeElement).toBe(all);
});
