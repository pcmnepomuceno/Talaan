// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Banner } from "../../src/components/banner";
import { LoadError } from "../../src/components/load-error";
import { request } from "../../src/lib/http";

afterEach(async () => {
  cleanup();
  vi.restoreAllMocks();
  await answer(new Response(JSON.stringify({ ok: 1 }), { status: 200 })); // our API answered: awake again
  vi.restoreAllMocks();
});

async function answer(res: Response) {
  vi.spyOn(globalThis, "fetch").mockResolvedValue(res);
  await act(async () => void (await request("/api/v1/me").catch(() => {})));
}
const sleep = () => answer(new Response("waking", { status: 503, headers: { "x-render-routing": "hibernate-pending-wake" } }));
const link = () => screen.queryByRole("link", { name: /Wake the server/ });

describe("Banner", () => {
  it("has no wake link while the server is awake", () => {
    render(<Banner title="Could not save">Try again.</Banner>);
    expect(link()).toBeNull();
  });

  it("shows the wake link while asleep, and drops it when our API answers", async () => {
    render(<Banner title="Could not save">Try again.</Banner>);
    await sleep();
    const a = link()!;
    expect(a.getAttribute("href")).toBe("/wake");
    expect(a.getAttribute("target")).toBe("_blank");
    expect(a.getAttribute("rel")).toBe("noopener noreferrer");
    expect(screen.getByRole("alert").contains(a)).toBe(true);
    await answer(new Response(JSON.stringify({ detail: "Not found" }), { status: 404 }));
    expect(link()).toBeNull();
  });
});

describe("LoadError", () => {
  it("awake: the retry button only", () => {
    render(<LoadError title="Couldn't load applications." onRetry={() => {}} />);
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
    expect(link()).toBeNull();
    expect(screen.queryByText(/went to sleep/)).toBeNull();
  });

  it("asleep: says so and offers the link next to Retry", async () => {
    render(<LoadError title="Couldn't load applications." onRetry={() => {}} />);
    await sleep();
    expect(screen.getByText(/The server went to sleep/)).toBeTruthy();
    expect(link()).toBeTruthy();
    expect(screen.getByRole("button", { name: "Retry" })).toBeTruthy();
  });
});
