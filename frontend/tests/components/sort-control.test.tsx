// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, expect, it, vi } from "vitest";
import { SortControl } from "../../src/components/sort-control";

afterEach(cleanup);

const select = () => screen.getByRole("combobox", { name: "Sort by" }) as HTMLSelectElement;
const direction = () => screen.getByRole("button", { name: /^Sort direction:/ });

it("is labelled Sort by and offers the four keys", () => {
  render(<SortControl value={{ sort: "date_applied", order: "desc" }} onChange={() => {}} />);
  expect(within(select()).getAllByRole("option").map((o) => o.textContent)).toEqual(["Date applied", "Last updated", "Company", "Status"]);
  expect(direction().textContent).toBe("Newest first");
});

it("choosing a key resets the direction to that key's natural one", async () => {
  const onChange = vi.fn();
  render(<SortControl value={{ sort: "date_applied", order: "asc" }} onChange={onChange} />);
  for (const [key, order, text] of [
    ["company", "asc", "A to Z"],
    ["updated_at", "desc", "Newest first"],
    ["status", "asc", "Pipeline order"],
    ["date_applied", "desc", "Newest first"],
  ]) {
    await userEvent.selectOptions(select(), key);
    expect(onChange).toHaveBeenLastCalledWith({ sort: key, order });
    expect(direction().textContent).toBe(text);
  }
});

it.each([
  ["date_applied", "Newest first", "Oldest first"],
  ["updated_at", "Newest first", "Oldest first"],
  ["company", "Z to A", "A to Z"],
  ["status", "Reverse order", "Pipeline order"],
] as const)("the direction button of %s toggles, and its name says the state", async (sort, desc, asc) => {
  const onChange = vi.fn();
  render(<SortControl value={{ sort, order: "desc" }} onChange={onChange} />);
  expect(direction().getAttribute("aria-label")).toBe(`Sort direction: ${desc}`);
  await userEvent.click(direction());
  expect(onChange).toHaveBeenLastCalledWith({ sort, order: "asc" });
  expect(direction().getAttribute("aria-label")).toBe(`Sort direction: ${asc}`);
  expect(direction().textContent).toBe(asc);
});

it("follows the URL when it changes from outside (Back)", () => {
  const { rerender } = render(<SortControl value={{ sort: "company", order: "asc" }} onChange={() => {}} />);
  rerender(<SortControl value={{ sort: "status", order: "desc" }} onChange={() => {}} />);
  expect(select().value).toBe("status");
  expect(direction().textContent).toBe("Reverse order");
});
