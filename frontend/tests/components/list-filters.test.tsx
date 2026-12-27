// @vitest-environment jsdom
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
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
  render(<FilterChips stage="applied" search="" filters={all} onRemove={onRemove} onClearAll={onClearAll} />);
  const group = screen.getByRole("group", { name: "Active filters" });
  await userEvent.click(within(group).getByRole("button", { name: "Remove filter, Work mode: Hybrid, Remote" }));
  expect(onRemove).toHaveBeenCalledWith("mode");
  await userEvent.click(within(group).getByRole("button", { name: "Clear all" }));
  expect(onClearAll).toHaveBeenCalledTimes(1);
});

it("draws nothing when no filter is set", () => {
  const { container } = render(<FilterChips stage="all" search="" filters={NO_FILTERS} onRemove={() => {}} onClearAll={() => {}} />);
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
