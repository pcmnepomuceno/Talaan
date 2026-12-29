// @vitest-environment jsdom
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { type RefObject, createRef, useRef, useState } from "react";
import { expect, it, vi } from "vitest";
import type { Stage } from "../../src/components/stage-list";
import { activeChips, FilterChips, FollowUpNote, type Filters, ListFilters, NO_FILTERS } from "../../src/components/list-filters";

const all: Filters = { from: "2026-09-01", to: "2026-10-28", modes: ["remote", "hybrid"], interview: true };

it("makes one chip per filter that is set, in the wording of 6.16", () => {
  expect(activeChips({ stage: "applied", search: "kape", filters: all }).map((c) => c.label)).toEqual([
    "Status: Applied",
    "Search: kape",
    "Applied: Sep 1 to Oct 28",
    "Work mode: Hybrid, Remote",
    "Has interview",
  ]);
  expect(activeChips({ stage: "all", search: "", filters: { ...NO_FILTERS, from: "2026-09-01" } }).map((c) => c.label)).toEqual(["Applied: From Sep 1"]);
  expect(activeChips({ stage: "all", search: "", filters: { ...NO_FILTERS, to: "2026-10-28" } }).map((c) => c.label)).toEqual(["Applied: Until Oct 28"]);
  expect(activeChips({ stage: "all", search: "  ", filters: NO_FILTERS })).toEqual([]);
});

it("has no chips in the Follow-up view", () => {
  expect(activeChips({ stage: "follow_up", search: "kape", filters: all })).toEqual([]);
});

it("each chip is a button named Remove filter, and Clear all clears everything", async () => {
  const onRemove = vi.fn();
  const onClearAll = vi.fn();
  render(<FilterChips stage="applied" search="" filters={all} onRemove={onRemove} onClearAll={onClearAll} focusWhenEmpty={createRef()} />);
  const group = screen.getByRole("group", { name: "Active filters" });
  await userEvent.click(within(group).getByRole("button", { name: "Remove filter, Work mode: Hybrid, Remote" }));
  expect(onRemove).toHaveBeenCalledWith("mode");
  await userEvent.click(within(group).getByRole("button", { name: "Clear all" }));
  expect(onClearAll).toHaveBeenCalledTimes(1);
});

it("draws nothing when no filter is set", () => {
  const { container } = render(<FilterChips stage="all" search="" filters={NO_FILTERS} onRemove={() => {}} onClearAll={() => {}} focusWhenEmpty={createRef()} />);
  expect(container.firstChild).toBeNull();
});

it("the Follow-up note shows only while a date, work mode or interview filter is set", () => {
  const { rerender } = render(<FollowUpNote filters={NO_FILTERS} />);
  expect(screen.queryByText(/Filters don't apply/)).toBeNull();
  rerender(<FollowUpNote filters={{ ...NO_FILTERS, interview: true }} />);
  expect(screen.getByText(/Filters don't apply to/).textContent).toBe("Filters don't apply to Follow-up.");
});

it("in the Follow-up view the filter buttons are hidden and the note takes their place", () => {
  render(<ListFilters followUp value={{ ...NO_FILTERS, modes: ["remote"] }} onChange={() => {}} />);
  expect(screen.queryByRole("button", { name: "Date applied" })).toBeNull();
  expect(screen.getByText("Filters don't apply to", { exact: false })).toBeTruthy();
});

it("Has interview is a toggle; Work mode opens inline and Escape closes it, returning focus", async () => {
  const onChange = vi.fn();
  render(<ListFilters value={NO_FILTERS} onChange={onChange} />);
  const toggle = screen.getByRole("button", { name: "Has interview" });
  expect(toggle.getAttribute("aria-pressed")).toBe("false");
  await userEvent.click(toggle);
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, interview: true });
  const opener = screen.getByRole("button", { name: "Work mode" });
  await userEvent.click(opener);
  await userEvent.click(screen.getByRole("checkbox", { name: "Remote" }));
  expect(onChange).toHaveBeenLastCalledWith({ ...NO_FILTERS, modes: ["remote"] });
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("checkbox", { name: "Remote" })).toBeNull();
  expect(document.activeElement).toBe(opener);
});

// Finding 1: a year with more than four digits is a valid value for <input type="date">, but Intl throws on it.
it("a date with a five-digit year does not crash: the chip shows the raw text", () => {
  const f = { ...NO_FILTERS, from: "20261-01-01" };
  expect(activeChips({ stage: "all", search: "", filters: f }).map((c) => c.label)).toEqual(["Applied: From 20261-01-01"]);
  render(<FilterChips stage="all" search="" filters={{ ...NO_FILTERS, to: "20261-01-01" }} onRemove={() => {}} onClearAll={() => {}} focusWhenEmpty={createRef()} />);
  expect(screen.getByRole("button", { name: "Remove filter, Applied: Until 20261-01-01" })).toBeTruthy();
});

it("the date inputs take only four-digit years", () => {
  render(<ListFilters sheet value={NO_FILTERS} onChange={() => {}} />);
  for (const name of ["From", "To"]) {
    const input = screen.getByLabelText(name);
    expect(input.getAttribute("min")).toBe("0001-01-01");
    expect(input.getAttribute("max")).toBe("9999-12-31");
  }
});

// Finding 7: removing a chip removes the focused element, so focus must be moved first.
type ChipState = { stage: Stage; search: string; filters: Filters };
function Chips({ initial, focusWhenEmpty }: { initial: ChipState; focusWhenEmpty: RefObject<HTMLElement | null> }) {
  const [s, setS] = useState(initial);
  return (
    <FilterChips
      {...s}
      focusWhenEmpty={focusWhenEmpty}
      onRemove={(k) => setS(k === "stage" ? { ...s, stage: "all" } : k === "search" ? { ...s, search: "" } : { ...s, filters: { ...s.filters, interview: false } })}
      onClearAll={() => setS({ stage: "all", search: "", filters: NO_FILTERS })}
    />
  );
}
function ChipsPage({ initial }: { initial: ChipState }) {
  const ref = useRef<HTMLHeadingElement>(null);
  return (
    <>
      <h2 ref={ref} tabIndex={-1}>
        Filters
      </h2>
      <Chips initial={initial} focusWhenEmpty={ref} />
    </>
  );
}
const three: ChipState = { stage: "applied", search: "kape", filters: { ...NO_FILTERS, interview: true } };
const chip = (label: string) => screen.getByRole("button", { name: `Remove filter, ${label}` });

it("removing a chip moves focus to the next chip", async () => {
  render(<ChipsPage initial={three} />);
  await userEvent.click(chip("Search: kape"));
  expect(screen.queryByRole("button", { name: "Remove filter, Search: kape" })).toBeNull();
  expect(document.activeElement).toBe(chip("Has interview"));
});

it("removing the last chip moves focus to the previous chip, never to Clear all", async () => {
  render(<ChipsPage initial={three} />);
  await userEvent.click(chip("Has interview"));
  expect(document.activeElement).toBe(chip("Search: kape"));
});

it("removing the only chip, or Clear all, moves focus to the element the screen passes in", async () => {
  const { unmount } = render(<ChipsPage initial={{ ...three, search: "", filters: NO_FILTERS }} />);
  await userEvent.click(chip("Status: Applied"));
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Filters" }));
  unmount();
  render(<ChipsPage initial={three} />);
  await userEvent.click(screen.getByRole("button", { name: "Clear all" }));
  expect(screen.queryByRole("group", { name: "Active filters" })).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Filters" }));
});

it("the Filters heading is exposed through headingRef and takes programmatic focus only", () => {
  const ref = createRef<HTMLHeadingElement>();
  render(<ListFilters headingRef={ref} value={NO_FILTERS} onChange={() => {}} />);
  expect(ref.current).toBe(screen.getByRole("heading", { name: "Filters" }));
  expect(ref.current?.getAttribute("tabindex")).toBe("-1");
});

// A chip below the filters moves when the filter closes, so the close must wait for the click, not the pointer going down.
function Toggle({ initial }: { initial: Filters }) {
  const [f, setF] = useState(initial);
  return (
    <>
      <ListFilters value={f} onChange={setF} />
      <button type="button">Outside</button>
    </>
  );
}

it("a pointer going down outside leaves the filter open, even if the outside element takes focus; the click closes it", async () => {
  render(<Toggle initial={NO_FILTERS} />);
  await userEvent.click(screen.getByRole("button", { name: "Work mode" }));
  const outside = screen.getByRole("button", { name: "Outside" });
  fireEvent.pointerDown(outside);
  outside.focus();
  expect(screen.getByRole("checkbox", { name: "Remote" })).toBeTruthy();
  fireEvent.click(outside);
  expect(screen.queryByRole("checkbox", { name: "Remote" })).toBeNull();
});

it("clicking the check icon of the pressed Has interview toggle does not close an open filter", async () => {
  render(<Toggle initial={{ ...NO_FILTERS, interview: true }} />);
  await userEvent.click(screen.getByRole("button", { name: "Work mode" }));
  const icon = screen.getByRole("button", { name: "Has interview" }).querySelector("svg");
  expect(icon).not.toBeNull();
  await userEvent.click(icon as SVGElement);
  expect(screen.getByRole("button", { name: "Has interview" }).getAttribute("aria-pressed")).toBe("false");
  expect(screen.getByRole("checkbox", { name: "Remote" })).toBeTruthy();
});

// Only a click (or the auxiliary and context-menu clicks) decides; a pointer that goes down for another button must not leave the opener stuck open.
const openWorkMode = async () => {
  render(<Toggle initial={NO_FILTERS} />);
  await userEvent.click(screen.getByRole("button", { name: "Work mode" }));
  return screen.getByRole("button", { name: "Outside" });
};
const remote = () => screen.queryByRole("checkbox", { name: "Remote" });

it("a right-click outside closes the opener", async () => {
  const outside = await openWorkMode();
  fireEvent.pointerDown(outside, { button: 2 });
  act(() => outside.focus());
  fireEvent.contextMenu(outside);
  expect(remote()).toBeNull();
});

it("a middle-click outside closes the opener", async () => {
  const outside = await openWorkMode();
  fireEvent.pointerDown(outside, { button: 1 });
  act(() => outside.focus());
  fireEvent(outside, new MouseEvent("auxclick", { bubbles: true, button: 1 }));
  expect(remote()).toBeNull();
});

it("a right-click inside the filters leaves the opener open", async () => {
  await openWorkMode();
  const inside = screen.getByRole("heading", { name: "Filters" });
  fireEvent.pointerDown(inside, { button: 2 });
  fireEvent.contextMenu(inside);
  expect(remote()).toBeTruthy();
});

it("a cancelled pointer leaves no stale flag: focus moving out of the filters then closes the opener", async () => {
  const outside = await openWorkMode();
  fireEvent.pointerDown(outside);
  fireEvent.pointerCancel(outside);
  act(() => outside.focus());
  expect(remote()).toBeNull();
});
