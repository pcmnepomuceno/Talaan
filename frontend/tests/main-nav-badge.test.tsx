// @vitest-environment jsdom
import { render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MainNav } from "../src/components/main-nav";
import { setInboxCount } from "../src/lib/inbox-count";

vi.mock("next/navigation", () => ({ usePathname: () => "/applications" }));

let pending = 0;
beforeEach(() => {
  setInboxCount(null);
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
    if (String(input) !== "/api/v1/suggestions/count") throw new Error(`unexpected fetch ${String(input)}`);
    return new Response(JSON.stringify({ pending }), { status: 200 });
  });
});
afterEach(() => vi.restoreAllMocks());

const nav = () => screen.getByRole("navigation", { name: "Main" });
const inbox = () => within(nav()).getByRole("link", { name: /^Inbox/ });

it("sits between Interviews and Account and links to /inbox", async () => {
  render(<MainNav />);
  const names = within(within(nav()).getByRole("list")).getAllByRole("link").map((l) => l.textContent);
  expect(names).toEqual(["Applications", "Interviews", "Inbox", "Account"]);
  expect(inbox().getAttribute("href")).toBe("/inbox");
  await waitFor(() => expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1));
});

it("hides the badge at 0", async () => {
  pending = 0;
  render(<MainNav />);
  await waitFor(() => expect(vi.mocked(globalThis.fetch)).toHaveBeenCalledTimes(1));
  await new Promise((r) => setTimeout(r, 0));
  expect(inbox().textContent).toBe("Inbox");
  expect(inbox().getAttribute("aria-label")).toBeNull();
});

it("shows 5 and names the link", async () => {
  pending = 5;
  render(<MainNav />);
  await waitFor(() => expect(within(nav()).getByRole("link", { name: "Inbox, 5 to review" })).toBeTruthy());
  expect(inbox().textContent).toContain("5");
});

it("shows 99+ above 99", async () => {
  pending = 150;
  render(<MainNav />);
  await waitFor(() => expect(inbox().textContent).toContain("99+"));
  expect(inbox().getAttribute("aria-label")).toBe("Inbox, 150 to review");
});
