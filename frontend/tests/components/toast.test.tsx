// @vitest-environment jsdom
import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useEffect } from "react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Dialog } from "../../src/components/dialog";
import { ToastProvider, useToast } from "../../src/components/toast";

type Api = ReturnType<typeof useToast>;
const held: { api: Api | null } = { api: null };
// Reading `api` after render: the hook result is stored in an effect, not during render.
const api = {
  success: (m: string) => held.api?.success(m),
  error: (m: string) => held.api?.error(m),
};
function Grab() {
  const t = useToast();
  useEffect(() => {
    held.api = t;
  });
  return null;
}
function setup() {
  render(
    <ToastProvider>
      <Grab />
    </ToastProvider>,
  );
}
const fire = (fn: () => void) => act(fn);
const tick = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

it("both live regions exist before any toast", () => {
  setup();
  expect(screen.getByRole("status")).toBeTruthy();
  expect(screen.getByRole("alert")).toBeTruthy();
});

it("success goes in the status region and disappears after 4s", () => {
  setup();
  fire(() => api.success("Application saved"));
  expect(screen.getByRole("status").textContent).toContain("Application saved");
  tick(3999);
  expect(screen.queryByText("Application saved")).not.toBeNull();
  tick(1);
  expect(screen.queryByText("Application saved")).toBeNull();
});

it("timer pauses on mouse hover, resumes with the time left", () => {
  setup();
  fire(() => api.success("Saved"));
  tick(3000);
  const toast = screen.getByText("Saved").parentElement as HTMLElement;
  fireEvent.pointerEnter(toast, { pointerType: "mouse" });
  tick(10000);
  expect(screen.queryByText("Saved")).not.toBeNull();
  fireEvent.pointerLeave(toast, { pointerType: "mouse" });
  tick(999);
  expect(screen.queryByText("Saved")).not.toBeNull();
  tick(1);
  expect(screen.queryByText("Saved")).toBeNull();
});

// A tap fires touch pointer events, then emulated mouseover/mouseenter with no matching leave.
it("a touch tap does not pause the timer", () => {
  setup();
  fire(() => api.success("Saved"));
  tick(1000);
  const toast = screen.getByText("Saved").parentElement as HTMLElement;
  fireEvent.pointerEnter(toast, { pointerType: "touch" });
  fireEvent.pointerLeave(toast, { pointerType: "touch" });
  fireEvent.mouseEnter(toast);
  tick(3000);
  expect(screen.queryByText("Saved")).toBeNull();
});

it("timer pauses while focused", () => {
  setup();
  fire(() => api.success("Saved"));
  fireEvent.focus(screen.getByRole("button", { name: "Dismiss notification" }));
  tick(10000);
  expect(screen.queryByText("Saved")).not.toBeNull();
  fireEvent.blur(screen.getByRole("button", { name: "Dismiss notification" }));
  tick(4000);
  expect(screen.queryByText("Saved")).toBeNull();
});

it("error goes in the alert region, stays, and dismisses on click", () => {
  setup();
  fire(() => api.error("Could not save"));
  expect(screen.getByRole("alert").textContent).toContain("Could not save");
  tick(60000);
  expect(screen.queryByText("Could not save")).not.toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
  expect(screen.queryByText("Could not save")).toBeNull();
});

it("dismissing a focused toast moves focus to the next toast, then back to where the user came from", async () => {
  vi.useRealTimers(); // user-event hangs on fake timers; error toasts have no timer anyway
  const user = userEvent.setup();
  render(
    <ToastProvider>
      <Grab />
      <button>Save</button>
    </ToastProvider>,
  );
  fire(() => ["E1", "E2"].forEach((m) => api.error(m)));
  const save = screen.getByRole("button", { name: "Save" });
  save.focus();
  await user.tab();
  const [first, second] = screen.getAllByRole("button", { name: "Dismiss notification" });
  expect(document.activeElement).toBe(first);
  await user.keyboard("{Enter}");
  expect(screen.queryByText("E1")).toBeNull();
  expect(document.activeElement).toBe(second);
  await user.keyboard("{Enter}");
  expect(screen.queryByText("E2")).toBeNull();
  expect(document.activeElement).toBe(save);
});

it("a timer dismissal does not move focus", () => {
  render(
    <ToastProvider>
      <Grab />
      <input aria-label="Company" />
    </ToastProvider>,
  );
  const input = screen.getByRole("textbox", { name: "Company" });
  input.focus();
  fire(() => api.success("Saved"));
  tick(4000);
  expect(screen.queryByText("Saved")).toBeNull();
  expect(document.activeElement).toBe(input);
});

it("two toasts in the same tick both show", () => {
  setup();
  fire(() => {
    api.success("One");
    api.success("Two");
  });
  expect(screen.queryByText("One")).not.toBeNull();
  expect(screen.queryByText("Two")).not.toBeNull();
});

it("caps are per kind: a success shows even with 3 errors on screen", () => {
  setup();
  fire(() => ["E1", "E2", "E3"].forEach((m) => api.error(m)));
  fire(() => api.success("Application saved"));
  for (const t of ["E1", "E2", "E3", "Application saved"]) expect(screen.queryByText(t)).not.toBeNull();
});

it("over 3 successes: the oldest success is dropped, errors untouched", () => {
  setup();
  fire(() => {
    api.error("E1");
    ["S1", "S2", "S3", "S4"].forEach((m) => api.success(m));
  });
  expect(screen.queryByText("S1")).toBeNull();
  for (const t of ["E1", "S2", "S3", "S4"]) expect(screen.queryByText(t)).not.toBeNull();
});

it("over 3 errors: the oldest error is dropped", () => {
  setup();
  fire(() => ["E1", "E2", "E3", "E4"].forEach((m) => api.error(m)));
  expect(screen.queryByText("E1")).toBeNull();
  for (const t of ["E2", "E3", "E4"]) expect(screen.queryByText(t)).not.toBeNull();
});

it("a toast fired after the caller unmounted still shows", () => {
  function App({ show }: { show: boolean }) {
    return <ToastProvider>{show && <Grab />}</ToastProvider>;
  }
  const { rerender } = render(<App show />);
  const saved = held.api as Api;
  rerender(<App show={false} />);
  fire(() => saved.success("Late"));
  expect(screen.queryByText("Late")).not.toBeNull();
});

it("useToast outside a provider throws", () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect(() => render(<Grab />)).toThrow(/ToastProvider/);
});

it("the Dismiss button takes the 4px inner radius, not the control radius", () => {
  setup();
  fire(() => api.success("Saved"));
  expect(screen.getByRole("button", { name: "Dismiss notification" }).className).toContain("rounded-inner");
});

// A modal dialog makes everything outside it inert, so a toast raised while one is open is shown inside it.
function withDialogs(a: boolean, b = false) {
  return (
    <ToastProvider>
      <Grab />
      <Dialog open={a} onClose={() => {}} title="First">
        <p>one</p>
      </Dialog>
      <Dialog open={b} onClose={() => {}} title="Second">
        <p>two</p>
      </Dialog>
    </ToastProvider>
  );
}
const dialogs = () => [...document.querySelectorAll("dialog")];
const alertIn = (el: ParentNode) => el.querySelector('[role="alert"]');
const pageAlert = () => [...document.querySelectorAll('[role="alert"]')].find((a) => !a.closest("dialog"));

it("an error raised with a dialog open lands in that dialog's existing alert region", () => {
  const { rerender } = render(withDialogs(false));
  rerender(withDialogs(true));
  const region = alertIn(dialogs()[0]);
  expect(region).not.toBeNull(); // there before any message: a region added with its content is often not announced
  fire(() => api.error("Could not save"));
  expect(alertIn(dialogs()[0])).toBe(region);
  expect(region?.textContent).toContain("Could not save");
  expect(pageAlert()?.textContent).not.toContain("Could not save");
  expect(alertIn(dialogs()[0])?.querySelector("button")?.getAttribute("aria-label")).toBe("Dismiss notification");
});

it("a success raised with a dialog open lands in its status region", () => {
  const { rerender } = render(withDialogs(false));
  rerender(withDialogs(true));
  fire(() => api.success("Saved"));
  expect(dialogs()[0].querySelector('[role="status"]')?.textContent).toContain("Saved");
});

it("the toast returns to the page when the dialog closes", () => {
  const { rerender } = render(withDialogs(false));
  rerender(withDialogs(true));
  fire(() => api.error("Could not save"));
  rerender(withDialogs(false));
  expect(pageAlert()?.textContent).toContain("Could not save");
  expect(alertIn(dialogs()[0])).toBeNull();
});

it("the toast returns to the page when the dialog unmounts while open", () => {
  function App({ show }: { show: boolean }) {
    return (
      <ToastProvider>
        <Grab />
        {show && (
          <Dialog open onClose={() => {}} title="Gone">
            <p>x</p>
          </Dialog>
        )}
      </ToastProvider>
    );
  }
  const { rerender } = render(<App show />);
  fire(() => api.error("Could not revoke"));
  expect(alertIn(dialogs()[0])?.textContent).toContain("Could not revoke");
  rerender(<App show={false} />);
  expect(pageAlert()?.textContent).toContain("Could not revoke");
});

it("with two dialogs open the newest gets the toast, and the older one when it closes", () => {
  const { rerender } = render(withDialogs(false));
  rerender(withDialogs(true));
  rerender(withDialogs(true, true));
  fire(() => api.error("Could not save"));
  expect(alertIn(dialogs()[1])?.textContent).toContain("Could not save");
  expect(alertIn(dialogs()[0])?.textContent ?? "").not.toContain("Could not save");
  rerender(withDialogs(true, false));
  expect(alertIn(dialogs()[0])?.textContent).toContain("Could not save");
});

it("a dialog toast dismisses by keyboard and focus goes back into the dialog", async () => {
  vi.useRealTimers();
  const user = userEvent.setup();
  render(
    <ToastProvider>
      <Grab />
      <Dialog open onClose={() => {}} title="Keep">
        <button>Cancel</button>
      </Dialog>
    </ToastProvider>,
  );
  const cancel = screen.getByRole("button", { name: "Cancel" });
  cancel.focus();
  fire(() => api.error("Could not save"));
  await user.tab();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("Dismiss notification");
  await user.keyboard("{Enter}");
  expect(screen.queryByText("Could not save")).toBeNull();
  expect(document.activeElement).toBe(cancel);
});

// After a failed delete the focused button is disabled, so focus is on <body> when the toast is dismissed.
it("dismissing a dialog toast with focus on <body> puts focus on the dialog's heading", async () => {
  vi.useRealTimers();
  const user = userEvent.setup();
  render(
    <ToastProvider>
      <Grab />
      <Dialog open onClose={() => {}} title="Delete this?">
        <button>Cancel</button>
      </Dialog>
    </ToastProvider>,
  );
  (document.activeElement as HTMLElement | null)?.blur();
  fire(() => api.error("Could not delete"));
  await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
  expect(screen.queryByText("Could not delete")).toBeNull();
  expect(document.activeElement).toBe(screen.getByRole("heading", { name: "Delete this?" }));
});

it("a page toast dismissed with focus on <body> leaves focus alone", async () => {
  vi.useRealTimers();
  const user = userEvent.setup();
  setup();
  fire(() => api.error("Could not save"));
  await user.click(screen.getByRole("button", { name: "Dismiss notification" }));
  expect(document.activeElement).toBe(document.body);
});

it("Dialog works without a ToastProvider", () => {
  render(
    <Dialog open onClose={() => {}} title="Plain">
      <p>body</p>
    </Dialog>,
  );
  expect(screen.getByText("Plain")).toBeTruthy();
  expect(document.querySelector('[role="alert"]')).toBeNull();
});

// jsdom has no layout: give the dialog a scroll height and record what is written to scrollTop.
function mockScroll(dlg: HTMLElement) {
  const set = vi.fn();
  Object.defineProperty(dlg, "scrollHeight", { configurable: true, value: 500 });
  Object.defineProperty(dlg, "scrollTop", { configurable: true, get: () => 0, set });
  return set;
}

it("a toast that arrives in an open dialog scrolls the dialog to its end", () => {
  const { rerender } = render(withDialogs(false));
  const set = mockScroll(dialogs()[0]);
  rerender(withDialogs(true));
  expect(set).not.toHaveBeenCalled();
  fire(() => api.error("Could not save"));
  expect(set).toHaveBeenCalledWith(500);
});

it("a toast carried in when the dialog opens does not scroll it", () => {
  const { rerender } = render(withDialogs(false));
  const set = mockScroll(dialogs()[0]);
  fire(() => api.error("Could not save"));
  rerender(withDialogs(true));
  expect(alertIn(dialogs()[0])?.textContent).toContain("Could not save");
  expect(set).not.toHaveBeenCalled();
});

it("the dialog keeps scroll padding for the toasts while they show, and drops it after", () => {
  const { rerender } = render(withDialogs(false));
  rerender(withDialogs(true));
  const pad = () => dialogs()[0].style.getPropertyValue("scroll-padding-bottom");
  expect(pad()).toBe("");
  fire(() => api.error("Could not save"));
  expect(pad()).not.toBe("");
  fireEvent.click(screen.getByRole("button", { name: "Dismiss notification" }));
  expect(pad()).toBe("");
  fire(() => api.error("Again"));
  rerender(withDialogs(false));
  expect(pad()).toBe("");
});

it("an identical error shows once, as a new element so it is announced again", () => {
  setup();
  fire(() => api.error("Could not save"));
  const first = screen.getByText("Could not save");
  fire(() => api.error("Could not save"));
  const all = screen.getAllByText("Could not save");
  expect(all).toHaveLength(1);
  expect(all[0]).not.toBe(first);
});

it("different errors still stack, and identical successes do too", () => {
  setup();
  fire(() => {
    api.error("E1");
    api.error("E2");
    api.success("S");
    api.success("S");
  });
  expect(screen.queryByText("E1")).not.toBeNull();
  expect(screen.queryByText("E2")).not.toBeNull();
  expect(screen.getAllByText("S")).toHaveLength(2);
});

// A success already on the page stays there when a dialog opens: moved, it would restart its 4 seconds,
// then vanish and shift the dialog's buttons under a tap.
const pageStatus = () => [...document.querySelectorAll('[role="status"]')].find((a) => !a.closest("dialog"));
const statusIn = (el: ParentNode) => el.querySelector('[role="status"]');

it("a success already on the page stays in its status region when a dialog opens, and its 4 seconds do not restart", () => {
  const { rerender } = render(withDialogs(false));
  fire(() => api.success("Saved"));
  tick(3000);
  rerender(withDialogs(true));
  expect(pageStatus()?.textContent).toContain("Saved");
  expect(statusIn(dialogs()[0])?.textContent ?? "").not.toContain("Saved");
  tick(1000);
  expect(screen.queryByText("Saved")).toBeNull();
});

it("a success raised after the dialog opened still goes in the dialog", () => {
  const { rerender } = render(withDialogs(false));
  fire(() => api.success("Before"));
  rerender(withDialogs(true));
  fire(() => api.success("After"));
  expect(statusIn(dialogs()[0])?.textContent).toContain("After");
  expect(statusIn(dialogs()[0])?.textContent).not.toContain("Before");
  expect(pageStatus()?.textContent).toContain("Before");
});

it("an error already on the page moves into a dialog that opens", () => {
  const { rerender } = render(withDialogs(false));
  fire(() => api.error("Could not save"));
  rerender(withDialogs(true));
  expect(alertIn(dialogs()[0])?.textContent).toContain("Could not save");
  expect(pageAlert()?.textContent ?? "").not.toContain("Could not save");
});
