// @vitest-environment jsdom
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";
import { StatusControl } from "../../src/components/status-control";
import type { Status } from "../../src/lib/types";

const select = () => screen.getByRole("combobox", { name: "Status" }) as HTMLSelectElement;
const back = () => screen.getByRole("button", { name: /^Back/ });
const forward = () => screen.getByRole("button", { name: /^Forward/ });
const off = (b: HTMLElement) => b.getAttribute("aria-disabled") === "true";
const setup = (value: Status = "applied", onSave = vi.fn().mockResolvedValue(undefined)) => {
  const view = render(<StatusControl value={value} onSave={onSave} />);
  return { onSave, ...view };
};

it("sends nothing until Save: the select, an arrow and Cancel only change what is shown", async () => {
  const { onSave } = setup();
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  await userEvent.selectOptions(select(), "screening");
  await userEvent.click(forward());
  expect(select().value).toBe("interviewing");
  expect(onSave).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(onSave).toHaveBeenCalledTimes(1);
  expect(onSave).toHaveBeenCalledWith("interviewing");
});

it("Cancel restores the saved status and hides Cancel and Save", async () => {
  const { onSave } = setup("offered");
  await userEvent.click(back());
  expect(select().value).toBe("interviewing");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(select().value).toBe("offered");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
});

it("choosing the saved status again shows no Cancel or Save", async () => {
  setup("applied");
  await userEvent.selectOptions(select(), "saved");
  expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  await userEvent.selectOptions(select(), "applied");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

it("lists the nine statuses in the 3.2 order", () => {
  setup();
  expect([...select().options].map((o) => o.value)).toEqual(["saved", "applied", "screening", "interviewing", "offered", "accepted", "rejected", "withdrawn", "ghosted"]);
});

it("the arrows stop at both ends of the line, and Accepted keeps its Back arrow", async () => {
  setup("saved");
  expect(off(back())).toBe(true);
  expect(off(forward())).toBe(false);
  await userEvent.click(back()); // ignored
  expect(select().value).toBe("saved");
  for (let i = 0; i < 5; i++) await userEvent.click(forward());
  expect(select().value).toBe("accepted");
  expect(off(forward())).toBe(true);
  expect(off(back())).toBe(false);
  expect(back().getAttribute("title")).toBe("Offered");
  await userEvent.click(forward()); // ignored
  expect(select().value).toBe("accepted");
});

it.each(["rejected", "withdrawn", "ghosted"] as const)("%s disables both arrows and shows one solid line", (status) => {
  const { container } = setup(status);
  expect(off(back())).toBe(true);
  expect(off(forward())).toBe(true);
  expect(container.querySelector("[data-line=solid]")).not.toBeNull();
  expect(container.querySelectorAll("[data-seg]")).toHaveLength(0);
});

it("an open stage shows six segments filled up to the current one, hidden from assistive technology", () => {
  const { container } = setup("screening");
  const segs = [...container.querySelectorAll("[data-seg]")];
  expect(segs).toHaveLength(6);
  expect(segs.map((s) => s.getAttribute("data-filled"))).toEqual(["true", "true", "true", "false", "false", "false"]);
  expect(container.querySelector("[data-line=steps]")?.getAttribute("aria-hidden")).toBe("true");
});

it("a failed save keeps the unsaved choice; a good one goes back to the select", async () => {
  const onSave = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValue(undefined);
  setup("applied", onSave);
  await userEvent.click(forward());
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
  expect(select().value).toBe("screening");
  await userEvent.click(await screen.findByRole("button", { name: "Save" }));
  await waitFor(() => expect(document.activeElement).toBe(select()));
});

it("a second Save while the request runs sends nothing", async () => {
  let done: () => void = () => {};
  const onSave = vi.fn(() => new Promise<void>((r) => (done = r)));
  setup("applied", onSave);
  await userEvent.click(forward());
  const save = screen.getByRole("button", { name: "Save" });
  await userEvent.click(save);
  await userEvent.click(save);
  expect(onSave).toHaveBeenCalledTimes(1);
  done();
});

it("a swipe of 50px or more moves the status; a short one does not", () => {
  const { container } = setup("applied");
  const box = container.firstElementChild as HTMLElement;
  const swipe = (from: number, to: number) => {
    fireEvent.pointerDown(box, { clientX: from, pointerType: "touch" });
    fireEvent.pointerUp(box, { clientX: to, pointerType: "touch" });
  };
  swipe(100, 130);
  expect(select().value).toBe("applied");
  swipe(100, 160); // right is forward
  expect(select().value).toBe("screening");
  swipe(160, 100); // left is back
  expect(select().value).toBe("applied");
});

it("the select is disabled while the save runs, and gets focus back once it is over", async () => {
  let done: () => void = () => {};
  const onSave = vi.fn(() => new Promise<void>((r) => (done = r)));
  setup("applied", onSave);
  await userEvent.click(forward());
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  expect(select().getAttribute("aria-disabled")).toBe("true");
  done();
  await waitFor(() => expect(document.activeElement).toBe(select()));
  expect(select().getAttribute("aria-disabled")).toBeNull();
});

// Finding 7: Cancel removes the focused button.
it("Cancel moves focus to the select", async () => {
  setup("offered");
  await userEvent.click(back());
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  expect(document.activeElement).toBe(select());
});

// Finding 11: a refresh that makes `value` equal the draft left Save showing for a change that was already made.
it("drops a draft the saved status has caught up with, and does not bring it back", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const { rerender } = render(<StatusControl value="applied" onSave={onSave} />);
  await userEvent.selectOptions(select(), "screening");
  rerender(<StatusControl value="screening" onSave={onSave} />);
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Cancel" })).toBeNull();
  expect(onSave).not.toHaveBeenCalled();
  rerender(<StatusControl value="interviewing" onSave={onSave} />);
  expect(select().value).toBe("interviewing");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

it("keeps the draft while saving even if onSave already updated the value", async () => {
  let done!: () => void;
  const onSave = vi.fn(() => new Promise<void>((r) => (done = r)));
  const { rerender } = render(<StatusControl value="applied" onSave={onSave} />);
  await userEvent.selectOptions(select(), "screening");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  rerender(<StatusControl value="screening" onSave={onSave} />); // the caller updated the value before it resolved
  expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
  await act(async () => done());
  expect(select().value).toBe("screening");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
});

it("keeps the draft after a failed save", async () => {
  const fail = vi.fn().mockRejectedValue(new Error("x"));
  render(<StatusControl value="applied" onSave={fail} />);
  await userEvent.selectOptions(select(), "offered");
  await userEvent.click(screen.getByRole("button", { name: "Save" }));
  await waitFor(() => expect(fail).toHaveBeenCalled());
  expect(select().value).toBe("offered");
  expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
});

it("a locked select stays focusable: aria-disabled, not natively disabled, focus kept, changes ignored", () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const { rerender } = render(<StatusControl value="applied" onSave={onSave} />);
  select().focus();
  rerender(<StatusControl value="applied" onSave={onSave} disabled />);
  expect(select().getAttribute("aria-disabled")).toBe("true");
  expect(select().disabled).toBe(false);
  expect(document.activeElement).toBe(select());
  fireEvent.change(select(), { target: { value: "offered" } });
  expect(select().value).toBe("applied");
  expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  rerender(<StatusControl value="applied" onSave={onSave} />);
  expect(select().getAttribute("aria-disabled")).toBeNull();
  fireEvent.change(select(), { target: { value: "offered" } });
  expect(select().value).toBe("offered");
  expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
});
