// @vitest-environment jsdom
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { useState } from "react";
import { DetailHeader } from "../../src/components/detail-parts";
import { DockedPanel, Dialog } from "../../src/components/dialog";
import { ListFilters, NO_FILTERS } from "../../src/components/list-filters";
import { SearchField } from "../../src/components/list-header";
import type { Application } from "../../src/lib/types";

const app = (id: number, job_name: string): Application => ({
  id, job_name, company: "Pinagsama Tech", status: "applied", salary: null, mode_of_work: null, date_applied: null,
  contact_website: null, job_url: null, contact_email: null, remarks: null, created_at: "", updated_at: "",
});
const panel = (a: Application, onClose = () => {}) => (
  <DockedPanel onClose={onClose} applicationId={a.id}>
    <DetailHeader application={a} editHref="/x" onDelete={() => {}} />
  </DockedPanel>
);

it("focuses the panel's h1 when it opens, and not again when another application is shown", async () => {
  const { rerender } = render(<><button>row</button>{panel(app(1, "First job"))}</>);
  expect(document.activeElement).toBe(screen.getByRole("heading", { level: 1, name: "First job" }));
  screen.getByRole("button", { name: "row" }).focus();
  rerender(<><button>row</button>{panel(app(2, "Second job"))}</>);
  expect(document.activeElement).toBe(screen.getByRole("button", { name: "row" }));
});

it("Escape closes the panel, but not while an opener is open with focus inside it", async () => {
  const onClose = vi.fn();
  render(<><ListFilters value={NO_FILTERS} onChange={() => {}} />{panel(app(1, "First job"), onClose)}</>);
  await userEvent.click(screen.getByRole("button", { name: "Work mode" }));
  await userEvent.keyboard("{Escape}"); // the opener takes the key
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("an opener closes when focus moves out of the filters, so Escape closes the panel", async () => {
  const onClose = vi.fn();
  render(<><ListFilters value={NO_FILTERS} onChange={() => {}} />{panel(app(1, "First job"), onClose)}</>);
  await userEvent.click(screen.getByRole("button", { name: "Work mode" }));
  expect(screen.getByRole("checkbox", { name: "Remote" })).toBeTruthy();
  act(() => screen.getByRole("button", { name: "Close" }).focus());
  expect(screen.queryByRole("checkbox", { name: "Remote" })).toBeNull();
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
});

// Finding 5: Escape after a click on the Filters heading (focus on <body>) must close the open filter, not the panel.
it("Escape closes only the open filter even when focus is on the page, then the panel", async () => {
  const onClose = vi.fn();
  render(<><ListFilters value={NO_FILTERS} onChange={() => {}} />{panel(app(1, "First job"), onClose)}</>);
  const opener = screen.getByRole("button", { name: "Work mode" });
  await userEvent.click(opener);
  await userEvent.click(screen.getByRole("heading", { name: "Filters" }));
  await userEvent.keyboard("{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  expect(screen.queryByRole("checkbox", { name: "Remote" })).toBeNull();
  expect(document.activeElement).toBe(opener);
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("with a dialog open on top, Escape closes only the dialog, not the open filter", async () => {
  function Page() {
    const [open, setOpen] = useState(true);
    return (
      <>
        <ListFilters value={NO_FILTERS} onChange={() => {}} />
        <Dialog open={open} onClose={() => setOpen(false)} title="Sure?">
          <button>Yes</button>
        </Dialog>
      </>
    );
  }
  render(<Page />);
  await userEvent.click(screen.getByRole("button", { name: "Work mode" }));
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByRole("dialog", { name: "Sure?" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "Remote" })).toBeTruthy();
});

// Finding 10: the panel stays mounted while another row is chosen, so it must go back to the top itself.
it("shows another application from the top of the panel, and keeps the position for the same one", () => {
  const { rerender } = render(panel(app(1, "First job")));
  const section = screen.getByRole("region", { name: "Application detail" });
  section.scrollTop = 120;
  rerender(panel(app(2, "Second job")));
  expect(section.scrollTop).toBe(0);
  section.scrollTop = 80;
  rerender(panel(app(2, "Second job, renamed")));
  expect(section.scrollTop).toBe(80);
});

it("Escape in a search field that has text leaves the panel open; once the field is empty it closes the panel", async () => {
  const onClose = vi.fn();
  function Page() {
    const [q, setQ] = useState("kape");
    return (
      <>
        <SearchField value={q} onChange={setQ} />
        {panel(app(1, "First job"), onClose)}
      </>
    );
  }
  render(<Page />);
  const search = screen.getByRole("searchbox", { name: "Search by job or company" }) as HTMLInputElement;
  search.focus();
  await userEvent.keyboard("{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  await userEvent.clear(search); // jsdom does not clear a search field on Escape
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
});

// DESIGN.md 6.22: under 1024px the panel is only hidden by CSS, so it must not hear Escape then.
it("Escape does nothing while the panel is hidden, and closes it once it is visible again", async () => {
  const onClose = vi.fn();
  render(panel(app(1, "First job"), onClose));
  const section = screen.getByRole("region", { name: "Application detail" }) as HTMLElement & { checkVisibility?: () => boolean };
  section.checkVisibility = () => false; // jsdom has no checkVisibility
  await userEvent.keyboard("{Escape}");
  expect(onClose).not.toHaveBeenCalled();
  section.checkVisibility = () => true;
  await userEvent.keyboard("{Escape}");
  expect(onClose).toHaveBeenCalledTimes(1);
});
