// Local end-to-end check that a toast raised while a modal dialog is open is visible, announced and
// dismissible, for every dialog that reports a failed request by toast. NOT part of package.json or CI.
//
//   NODE_PATH=<dir containing playwright> PW_CHROMIUM=<matching chrome> E2E_API_PORT=8100 E2E_WEB_PORT=3100 node scripts/e2e-dialog-toasts.cjs
//
// scripts/local-env.cjs does the setup and the teardown (*_test database only). The account the script
// signs up is the admin (E2E_ADMIN_EMAILS, set below), so the admin dialogs can be opened.
// Each failure is a 500 injected with page.route; the server is never really broken.
// "Announced" is checked in Chromium's accessibility tree (CDP Accessibility.getFullAXTree): the message
// must sit in a non-ignored alert node. That shows the region is exposed, not that a screen reader speaks it.
// Layout checks run at 1280x900, 390x844 and 375x667 (a phone where the Change status dialog is nearly as tall
// as the screen): after a failure, confirm and Cancel must be in the viewport and not under the toast, before
// anything in the script scrolls the dialog.
// A success toast already on the page when the next dialog opens must stay out of it and leave its buttons where they are.
// Screenshots of the failure go to .screenshots/dialog-toasts/. Exit code 1 on any FAIL.
process.env.E2E_ADMIN_EMAILS = "admin-dialog-toasts@example.ph";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { chromiumOptions, withEnv, FRONTEND } = require("./local-env.cjs");

let failed = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failed++;
}
const SHOTS = path.join(FRONTEND, ".screenshots/dialog-toasts");
const attempt = (fn) => fn().then(() => true, () => false);
const DISMISS = { name: "Dismiss notification" };

// Text of an AX node and everything under it.
function axText(byId, n) {
  const own = n.role?.value === "StaticText" || n.role?.value === "text" ? (n.name?.value ?? "") : "";
  return own + (n.childIds ?? []).map((c) => (byId.get(c) ? " " + axText(byId, byId.get(c)) : "")).join("");
}
async function ax(page) {
  const cdp = await page.context().newCDPSession(page);
  try {
    const { nodes } = await cdp.send("Accessibility.getFullAXTree");
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    const live = (role) => nodes.filter((n) => !n.ignored && n.role?.value === role);
    return {
      alerts: live("alert").length,
      has: (role, text) => live(role).some((n) => axText(byId, n).includes(text)),
    };
  } finally {
    await cdp.detach();
  }
}

// Which of the dialog's buttons (the confirm label and Cancel, or just `labels`) sit under a toast or outside the viewport.
const reach = (page, labels) =>
  page.evaluate((labels) => {
    const d = document.querySelector("dialog[open]");
    const toasts = [...d.querySelectorAll('button[aria-label="Dismiss notification"]')].map((b) => b.parentElement.getBoundingClientRect());
    const btns = [...d.querySelectorAll("button")].filter((b) => labels.includes(b.textContent.trim()));
    const under = (r) => toasts.some((t) => r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top);
    const name = (b) => b.textContent.trim();
    return {
      n: btns.length,
      toasts: toasts.length,
      covered: btns.filter((b) => under(b.getBoundingClientRect())).map(name),
      outside: btns.filter((b) => { const r = b.getBoundingClientRect(); return r.top < 0 || r.bottom > innerHeight; }).map(name),
    };
  }, labels);

const DIALOGS = [
  {
    key: "status",
    shade: true,
    open: async (p, d) => {
      await p.goto(`${d.base}/applications/${d.appId}`);
      await p.getByRole("button", { name: "Change status" }).click();
    },
    pick: (dlg) => dlg.locator("input[type=radio]:not(:checked)").first().check({ force: true }),
    confirm: "Update status",
    fails: { method: "PATCH", url: /\/api\/v1\/applications\/\d+$/ },
    success: "Status updated.",
  },
  {
    key: "delete-interview",
    shade: true,
    open: async (p, d) => {
      await p.goto(`${d.base}/applications/${d.appId}`);
      await p.getByRole("button", { name: /^Delete interview,/ }).click();
    },
    confirm: "Delete interview",
    fails: { method: "DELETE", url: /\/api\/v1\/interviews\/\d+$/ },
    success: "Interview deleted.",
  },
  {
    key: "delete-application",
    open: async (p, d) => {
      await p.goto(`${d.base}/applications/${d.appId}`);
      await p.getByRole("button", { name: "Delete", exact: true }).first().click();
    },
    confirm: "Delete application",
    fails: { method: "DELETE", url: /\/api\/v1\/applications\/\d+$/ },
    success: "Application deleted.",
  },
  {
    key: "revoke-token",
    open: async (p, d) => {
      await p.goto(`${d.base}/account`);
      await p.getByRole("button", { name: `Revoke token, ${d.tag}` }).click();
    },
    confirm: "Revoke token",
    fails: { method: "DELETE", url: /\/api\/v1\/tokens\/\d+$/ },
    success: "Token revoked.",
  },
  {
    key: "revoke-invite",
    open: async (p, d) => {
      await p.goto(`${d.base}/admin`);
      await p.getByRole("button", { name: `Revoke invite, ${d.tag}` }).click();
    },
    confirm: "Revoke invite",
    fails: { method: "DELETE", url: /\/api\/v1\/admin\/invites\/\d+$/ },
    success: "Invite revoked.",
  },
  {
    key: "delete-request",
    open: async (p, d) => {
      await p.goto(`${d.base}/admin`);
      await p.getByRole("button", { name: `Delete request from ${d.tag}` }).click();
    },
    confirm: "Delete request",
    fails: { method: "DELETE", url: /\/api\/v1\/admin\/invite-requests\/\d+$/ },
    success: "Request deleted.",
  },
];

withEnv(async ({ base, createInvite }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const email = process.env.E2E_ADMIN_EMAILS;
  const password = "Passw0rd!e2e";
  const browser = await chromium.launch(chromiumOptions());
  const boot = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const bp = await boot.newPage();
  await bp.goto(`${base}/login`);
  await bp.getByRole("radio", { name: "Create account" }).check({ force: true });
  await bp.getByLabel("Invite code").fill(createInvite("dialog toasts e2e"));
  await bp.getByLabel("Account name").fill("E2E Tester");
  await bp.getByLabel("Email").fill(email);
  await bp.getByLabel("Password", { exact: true }).fill(password);
  await bp.getByRole("button", { name: "Create account", exact: true }).click();
  await bp.waitForURL(/\/applications$/, { timeout: 30000 });
  const state = await boot.storageState();
  const post = async (url, data) => {
    const r = await bp.request.post(`${base}${url}`, { data });
    if (!r.ok()) throw new Error(`${url} -> ${r.status()}`);
    return r.json();
  };
  let seq = 0;
  // Fresh rows per run of a dialog: the last step of each run really deletes or revokes.
  // Only the row the dialog needs: tokens and invite requests are capped per account and per address.
  async function seed(key) {
    const tag = `dt${Date.now()}${seq++}`;
    const data = { base, tag };
    if (key === "revoke-token") await post("/api/v1/tokens", { name: tag, scopes: ["export:read"], expires_in_days: 30, password });
    else if (key === "revoke-invite") await post("/api/v1/admin/invites", { note: tag, expires_in_days: 7, password });
    else if (key === "delete-request") await post("/api/v1/invite-requests", { contact: tag, note: "e2e", website: "" });
    else {
      const app = await post("/api/v1/applications", { company: `Co ${tag}`, job_name: "Frontend Engineer", status: "applied", mode_of_work: "hybrid", date_applied: "2026-11-01" });
      await post(`/api/v1/applications/${app.id}/interviews`, { scheduled_at: "2026-12-20T15:30:00Z", mode: "online" });
      data.appId = app.id;
    }
    return data;
  }

  for (const [width, height] of [[1280, 900], [390, 844], [375, 667]]) {
    const ctx = await browser.newContext({ viewport: { width, height }, storageState: state });
    const page = await ctx.newPage();
    const pageErrors = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));
    const dlg = page.locator("dialog[open]");
    const dismiss = page.getByRole("button", DISMISS);

    for (const spec of DIALOGS) {
      const L = `[${width} ${spec.key}]`;
      try {
        const data = await seed(spec.key);
        await spec.open(page, data);
        await dlg.waitFor({ timeout: 30000 });
        if (spec.pick) await spec.pick(dlg);
        const confirm = () => dlg.getByRole("button", { name: spec.confirm, exact: true }).click();
        const cancel = dlg.getByRole("button", { name: "Cancel", exact: true });

        let failing = true;
        await page.route(spec.fails.url, (route) => {
          if (failing && route.request().method() === spec.fails.method) return route.fulfill({ status: 500, json: { detail: "Injected failure." } });
          return route.fallback();
        });
        const alertsBefore = (await ax(page)).alerts;
        await page.evaluate(() => (window.__alerts = new WeakSet(document.querySelectorAll('[role="alert"]'))));
        // A failure that leaves the toast on screen; force-dismiss a stuck one so later checks still run.
        const fail = async () => {
          await confirm();
          await dismiss.first().waitFor({ state: "attached", timeout: 15000 });
        };
        const forceDismiss = () => dismiss.evaluateAll((bs) => bs.forEach((b) => b.click()));

        await fail();
        // 0. nothing scrolled yet: the toast must not hide confirm or Cancel
        const first = await reach(page, [spec.confirm, "Cancel"]);
        check(`${L} after the first failure confirm and Cancel are in the viewport and not under the toast`, first.n === 2 && first.covered.length === 0 && first.outside.length === 0, JSON.stringify(first));
        // 1. visible: the dialog stays open and the toast is the topmost thing at its own centre
        const toast = dismiss.first().locator("..");
        const message = ((await toast.locator("p").innerText()) ?? "").trim();
        check(`${L} failure keeps the dialog open and names the failure`, (await dlg.count()) === 1 && message.length > 0, message);
        const top = await toast.evaluate((el) => {
          const r = el.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
          return { onTop: !!hit && el.contains(hit), inView: r.width > 0 && r.top >= 0 && r.bottom <= innerHeight };
        });
        check(`${L} the toast is the topmost element at its centre and inside the viewport`, top.onTop && top.inView, JSON.stringify(top));

        // the transparent strip around the toast must not swallow taps meant for the dialog beneath
        const strip = await toast.evaluate((el) => {
          const slot = el.closest("dialog").querySelector(".sticky");
          const r = slot.getBoundingClientRect();
          const hit = document.elementFromPoint(r.left + r.width / 2, r.top + 2);
          return { slotH: Math.round(r.height), swallowed: hit === slot };
        });
        check(`${L} the strip above the toast lets taps through`, !strip.swallowed, JSON.stringify(strip));

        // 2. announced: exposed in an alert, and the alert existed before the failure
        const tree = await ax(page);
        check(`${L} an alert was exposed before the failure`, alertsBefore >= 1, `${alertsBefore} alert node(s)`);
        check(`${L} the message is in a non-ignored alert node`, tree.has("alert", message), message);
        check(
          `${L} the toast sits in an alert region that existed before the failure`,
          await toast.evaluate((el) => window.__alerts.has(el.closest('[role="alert"]'))),
        );

        if (spec.key === "status") {
          // 2b. a second identical failure without dismissing the first; the focus the dialog gives the checked radio must not uncover the buttons
          const again = page.waitForResponse((r) => spec.fails.url.test(r.url()) && r.request().method() === spec.fails.method);
          await dlg.getByRole("button", { name: spec.confirm, exact: true }).evaluate((b) => b.click()); // no Playwright scroll
          await again;
          await page.waitForTimeout(400);
          const twice = await reach(page, [spec.confirm, "Cancel"]);
          check(`${L} after two failures confirm and Cancel are in the viewport and not under a toast`, twice.n === 2 && twice.covered.length === 0 && twice.outside.length === 0, JSON.stringify(twice));
          check(`${L} an identical failure shows one toast`, (await dismiss.count()) === 1, `${await dismiss.count()} toast(s)`);

          // 2c. Tab from the radios to Cancel with the dialog at the top: the browser's scroll-into-view must clear the toast
          await dlg.evaluate((d) => (d.scrollTop = 0));
          await dlg.locator("input[type=radio]:checked").focus();
          let onCancel = false;
          for (let i = 0; i < 4 && !onCancel; i++) {
            await page.keyboard.press("Tab");
            onCancel = await page.evaluate(() => document.activeElement?.textContent?.trim() === "Cancel");
          }
          await page.waitForTimeout(200);
          const tabbed = await reach(page, ["Cancel"]);
          check(`${L} Tab to Cancel with a toast showing leaves Cancel in the viewport and not under the toast`, onCancel && tabbed.n === 1 && tabbed.covered.length === 0 && tabbed.outside.length === 0, JSON.stringify({ onCancel, ...tabbed }));
          await forceDismiss();
          await fail();
        }

        // 4. the buttons can be scrolled clear of the toast
        const clear = await page.evaluate(({ label }) => {
          const d = document.querySelector("dialog[open]");
          d.scrollTop = d.scrollHeight;
          const t = [...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Dismiss notification").parentElement.getBoundingClientRect();
          const hits = (b) => {
            const r = b.getBoundingClientRect();
            return r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top;
          };
          const btns = [...d.querySelectorAll("button")].filter((b) => b.textContent.trim() === label || b.textContent.trim() === "Cancel");
          return { n: btns.length, covered: btns.filter(hits).map((b) => b.textContent.trim()) };
        }, { label: spec.confirm });
        check(`${L} confirm and Cancel can be scrolled clear of the toast`, clear.n === 2 && clear.covered.length === 0, JSON.stringify(clear));

        // screenshots of the failure (light for all, dark for the two bottom-sheet examples)
        await page.screenshot({ path: path.join(SHOTS, `${spec.key}-${width}-light.png`) });
        if (spec.shade) {
          await page.emulateMedia({ colorScheme: "dark" });
          await page.screenshot({ path: path.join(SHOTS, `${spec.key}-${width}-dark.png`) });
          await page.emulateMedia({ colorScheme: "light" });
        }

        // 3a. dismiss by mouse
        const byMouse = await attempt(() => dismiss.first().click({ timeout: 2500 }));
        const goneMouse = byMouse && (await dismiss.count()) === 0;
        check(`${L} Dismiss works by mouse and the dialog stays open`, goneMouse && (await dlg.count()) === 1);
        const mouseFocus = await page.evaluate(() => !!document.activeElement?.closest("dialog[open]"));
        check(`${L} after Dismiss by mouse focus is inside the dialog, not on <body>`, mouseFocus);
        if ((await dismiss.count()) > 0) await forceDismiss();

        // 3b. dismiss by keyboard, focus stays in the dialog
        await fail();
        let reached = false;
        for (let i = 0; i < 12 && !reached; i++) {
          await page.keyboard.press("Tab");
          reached = await page.evaluate(() => document.activeElement?.getAttribute("aria-label") === "Dismiss notification");
        }
        check(`${L} Tab reaches Dismiss`, reached);
        if (reached) await page.keyboard.press("Enter");
        const goneKey = reached && (await dismiss.count()) === 0;
        const focusIn = await page.evaluate(() => !!document.activeElement?.closest("dialog[open]"));
        check(`${L} Dismiss works by keyboard and focus stays in the dialog`, goneKey && focusIn, `focus in dialog: ${focusIn}`);
        if ((await dismiss.count()) > 0) await forceDismiss();

        // retry succeeds: the success toast is on the page, visible and exposed
        failing = false;
        await confirm();
        const ok = page.locator('[role="status"]', { hasText: spec.success });
        await ok.waitFor({ timeout: 15000 });
        const okTop = await ok.evaluate((el) => {
          const t = el.querySelector("p").getBoundingClientRect();
          const hit = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2);
          return !!hit && el.contains(hit);
        });
        check(`${L} the success after a retry is visible and exposed as a status`, okTop && (await ax(page)).has("status", spec.success));
        await page.unroute(spec.fails.url);
        await dlg.waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
        // an error left on the page must be dismissable once the next dialog opens (status dialog only)
        if (spec.key === "status") {
          const again = await seed(spec.key);
          await spec.open(page, again);
          await dlg.waitFor();
          await spec.pick(dlg);
          await page.route(spec.fails.url, (route) => (route.request().method() === "PATCH" ? route.fulfill({ status: 500, json: { detail: "Injected failure." } }) : route.fallback()));
          await fail();
          await cancel.click();
          await dlg.waitFor({ state: "detached" });
          await page.getByRole("button", { name: "Change status" }).click();
          await dlg.waitFor();
          const left = await attempt(() => dismiss.first().click({ timeout: 2500 }));
          check(`${L} an error left on the page can be dismissed once a dialog opens`, left && (await dismiss.count()) === 0);
          if ((await dismiss.count()) > 0) await forceDismiss();
          await page.unroute(spec.fails.url);
          await dlg.getByRole("button", { name: "Cancel", exact: true }).click();
          await dlg.waitFor({ state: "detached" });

          // 5. a success toast already on the page does not move into the dialog that opens next
          const carry = await seed(spec.key);
          await spec.open(page, carry);
          await dlg.waitFor();
          await spec.pick(dlg);
          await confirm();
          const saved = page.locator('[role="status"]', { hasText: spec.success });
          await saved.waitFor({ timeout: 15000 });
          await dlg.waitFor({ state: "detached", timeout: 5000 });
          await page.getByRole("button", { name: "Delete", exact: true }).first().click();
          await dlg.waitFor();
          const alive = await page.evaluate((text) => [...document.querySelectorAll('[role="status"]')].some((s) => s.textContent.includes(text)), spec.success);
          const inside = await dlg.evaluate((d, text) => d.textContent.includes(text), spec.success);
          const spot = async () => JSON.stringify([await dlg.getByRole("button", { name: "Delete application", exact: true }).boundingBox(), await cancel.boundingBox()]);
          const before = await spot();
          await page.waitForTimeout(4500);
          const after = await spot();
          check(`${L} a success on the page when a dialog opens stays out of the dialog`, alive && !inside, JSON.stringify({ alive, inside }));
          check(`${L} the dialog's buttons do not move when that success expires`, before === after, `${before} -> ${after}`);
          await cancel.click();
        }
      } catch (e) {
        check(`${L} script step completed`, false, String(e.message ?? e).split("\n")[0]);
        await page.unrouteAll({ behavior: "ignoreErrors" }).catch(() => {});
      }
    }
    check(`[${width}] no uncaught page errors`, pageErrors.length === 0, pageErrors.join(" | "));
    await ctx.close();
  }

  await browser.close();
  console.log(failed === 0 ? "\nALL CHECKS PASSED" : `\n${failed} CHECK(S) FAILED`);
  if (failed) process.exitCode = 1;
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
