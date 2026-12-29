// Local browser check of the v3.0 Applications components on /design. NOT part of package.json or CI.
//
//   NODE_PATH=<dir containing playwright> PW_CHROMIUM=<matching chrome> node scripts/e2e-design.cjs
//
// Uses NO database and no API: it starts only `next dev` (port 3100, E2E_WEB_PORT to change) with BACKEND_URL
// pointing at a closed port, and stops only that process group on success, failure and signals. It refuses to
// start when the port is busy, so it never touches :3000 or :8000. /design is public; the signed-in checks
// (finding 4 and R5 live) fake the API answers in the browser. Every check runs, prints one PASS/FAIL line with the
// measured numbers, and the exit code is 1 when any failed.
const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { FRONTEND, chromiumOptions, waitFor } = require("./local-env.cjs");

const PORT = Number(process.env.E2E_WEB_PORT) || 3100;
const BASE = `http://localhost:${PORT}`;
const LOGS = path.join(FRONTEND, ".screenshots/logs");

function listening(port) {
  try {
    return execFileSync("ss", ["-ltnH", `sport = :${port}`], { encoding: "utf8" }).trim() !== "";
  } catch {
    return true; // cannot check the port: refuse to start
  }
}

let web = null;
const stopWeb = () => {
  if (!web || web.exitCode !== null) return;
  try {
    process.kill(-web.pid, "SIGTERM");
  } catch {}
};
async function cleanup() {
  stopWeb();
  await new Promise((r) => setTimeout(r, 1000));
  if (web && web.exitCode === null) try { process.kill(-web.pid, "SIGKILL"); } catch {}
}
for (const sig of ["SIGINT", "SIGTERM"]) process.once(sig, () => cleanup().finally(() => process.exit(130)));

// ---- helpers -------------------------------------------------------------------------------------------------
/** The Applications gallery in its light copy (/design renders each gallery twice). */
const galleryOf = (page) =>
  page.locator("section").filter({ has: page.getByRole("heading", { level: 2, name: "Applications components (v3.0)" }) }).locator('section[data-theme="light"]').first();
const blockOf = (gal, title) => gal.locator("h4", { hasText: title }).locator("xpath=..");
const specimenOf = (gal, title) => gal.locator("h5", { hasText: title }).locator("xpath=..");
const px = (n) => Math.round(n * 10) / 10;

async function open(browser, viewport, ctxOptions = {}) {
  const ctx = await browser.newContext({ viewport, ...ctxOptions });
  const page = await ctx.newPage();
  page.setDefaultTimeout(30000); // many checks run at once, so a page can be slow to compile and render
  await page.goto(`${BASE}/design`, { waitUntil: "load" });
  // Hydrated: React has put its props on a button.
  await page.waitForFunction(() => {
    const b = document.querySelector("main button");
    return !!b && Object.keys(b).some((k) => k.startsWith("__reactProps"));
  });
  return { ctx, page, gal: galleryOf(page) };
}
const dialogsOpen = (page) => page.evaluate(() => document.querySelectorAll("dialog[open]").length);

// ---- checks: each returns [ok, measured] -------------------------------------------------------------------------
const checks = [];
const check = (label, fn) => checks.push([label, fn]);

check("3  Add interview is not covered by the row below it", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const btn = gal.getByRole("region", { name: "Interviews", exact: true }).first().getByRole("button", { name: "Add interview" });
    await btn.scrollIntoViewIfNeeded();
    const b = await btn.boundingBox();
    const pts = [];
    // 12px in from the sides: the button has 8px rounded corners, and a probe in the corner would hit its parent.
    for (const dx of [12, b.width / 2, b.width - 20, b.width - 12]) for (const dy of [b.height - 3, b.height - 2]) pts.push([b.x + dx, b.y + dy]);
    const hits = await btn.evaluate((el, pts) => pts.map(([x, y]) => {
      const t = document.elementFromPoint(x, y);
      return el.contains(t) ? null : `<${t?.tagName.toLowerCase()} ${t?.getAttribute("aria-label") ?? ""}>`;
    }), pts);
    const misses = hits.filter(Boolean);
    return [misses.length === 0, `${pts.length - misses.length} of ${pts.length} probes near the bottom edge hit the button${misses.length ? `; covered by ${misses[0]}` : ""}`];
  } finally {
    await ctx.close();
  }
});

check("4  Thumb bar stays above the navigation with a 34px bottom inset", async (browser) => {
  const src = fs.readFileSync(path.join(FRONTEND, "src/components/thumb-bar.tsx"), "utf8");
  const m = src.match(/className=\{`([^`]*)\$\{fixed \? "([^"]*)" : ""\}`\}/);
  if (!m) return [false, "could not read the ThumbBar class names from thumb-bar.tsx"];
  const cls = `${m[1]}${m[2]}`.trim();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(30000);
    const cdp = await ctx.newCDPSession(page);
    try {
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: 34 } });
    } catch (e) {
      return [false, `Emulation.setSafeAreaInsetsOverride is unavailable: ${String(e.message).split("\n")[0]}`];
    }
    await ctx.addCookies([{ name: "session_token", value: "fake", url: BASE }]);
    await page.route("**/api/**", (route) => {
      const p = new URL(route.request().url()).pathname;
      const body = p.endsWith("/health") ? { status: "ok" } : p.endsWith("/me") ? { id: 1, email: "e2e@example.ph", is_admin: false } : p.includes("count") ? { count: 0 } : [];
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
    });
    await page.goto(`${BASE}/interviews`, { waitUntil: "load" });
    const nav = page.getByRole("navigation", { name: "Main" });
    await nav.waitFor({ timeout: 30000 });
    const inset = await nav.evaluate((el) => getComputedStyle(el).paddingBottom);
    if (inset !== "34px") return [false, `env(safe-area-inset-bottom) did not become 34px (nav padding-bottom is ${inset})`];
    await page.evaluate((cls) => {
      const d = document.createElement("div");
      d.id = "thumb-probe";
      d.className = cls;
      d.style.height = "65px";
      document.body.append(d);
    }, cls);
    const bar = await page.locator("#thumb-probe").boundingBox();
    const navBox = await nav.boundingBox();
    const barBottom = bar.y + bar.height;
    return [barBottom <= navBox.y + 0.5, `bar bottom ${px(barBottom)}px, navigation top ${px(navBox.y)}px, inset ${inset}, classes "${cls}"`];
  } finally {
    await ctx.close();
  }
});

for (const width of [1024, 1280]) {
  check(`8  Follow-up register date cells show their text, at ${width}px`, async (browser) => {
    const { ctx, page, gal } = await open(browser, { width, height: 900 });
    try {
      const spec = specimenOf(gal, "Follow-up: the idle text replaces the date");
      await spec.scrollIntoViewIfNeeded();
      const cells = await spec.locator("button[data-application-id]").evaluateAll((bs) =>
        bs.map((b) => {
          const c = b.lastElementChild;
          return { text: c.textContent, sw: c.scrollWidth, cw: c.clientWidth, h: c.getBoundingClientRect().height, rowH: b.getBoundingClientRect().height, cellBottom: c.getBoundingClientRect().bottom, rowBottom: b.getBoundingClientRect().bottom };
        }),
      );
      const clipped = cells.filter((c) => c.sw > c.cw || c.cellBottom > c.rowBottom + 0.5);
      const last = cells.find((c) => /^Last interview 12 days ago$/.test(c.text));
      const detail = cells.map((c) => `"${c.text}" ${c.sw}/${c.cw}`).join("; ");
      return [clipped.length === 0 && !!last, `scrollWidth/clientWidth: ${detail}${last ? "" : "; the Last interview 12 days ago row is missing"}`];
    } finally {
      await ctx.close();
    }
  });
}

check("9  A long search chip stays inside the stage rail", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    await gal.getByRole("searchbox", { name: "Search by job or company" }).first().fill("https://jobs.example.ph/careers/senior-engineer");
    const rail = gal.locator("aside").first();
    const chip = rail.getByRole("button", { name: /^Remove filter, Search:/ });
    await chip.scrollIntoViewIfNeeded();
    const railBox = await rail.boundingBox();
    const cs = await rail.evaluate((el) => {
      const s = getComputedStyle(el);
      return parseFloat(s.paddingRight) + parseFloat(s.borderRightWidth);
    });
    const c = await chip.boundingBox();
    const limit = railBox.x + railBox.width - cs;
    return [c.x + c.width <= limit + 0.5, `chip right edge ${px(c.x + c.width)}px, rail content right edge ${px(limit)}px, chip width ${px(c.width)}px`];
  } finally {
    await ctx.close();
  }
});

check("2  (confirm) Escape closes only the calendar guide, then the phone detail sheet", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    await gal.getByRole("button", { name: "Open the phone detail sheet" }).click();
    const sheet = gal.getByRole("dialog", { name: "Senior Frontend Engineer" });
    await sheet.getByRole("button", { name: "Interviews", exact: true }).click();
    await sheet.getByRole("button", { name: "How to add this to your calendar" }).click();
    await gal.getByRole("dialog", { name: "How to add this to your calendar" }).waitFor();
    const both = await dialogsOpen(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const afterOne = await dialogsOpen(page);
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const afterTwo = await dialogsOpen(page);
    return [both === 2 && afterOne === 1 && afterTwo === 0, `open dialogs: ${both} with the guide, ${afterOne} after the first Escape (want 1), ${afterTwo} after the second (want 0)`];
  } finally {
    await ctx.close();
  }
});

check("5  (confirm) Escape after a click on the Filters heading closes the filter, not the panel", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const block = blockOf(gal, "Docked Register panel");
    await block.locator('button[data-application-id="1"]').click();
    const panel = block.getByRole("region", { name: "Application detail" });
    await panel.waitFor();
    const rail = gal.locator("aside").first();
    await rail.getByRole("button", { name: "Work mode" }).click();
    const remote = rail.getByRole("checkbox", { name: "Remote" });
    await remote.waitFor();
    await rail.getByRole("heading", { name: "Filters" }).click();
    const stillOpen = await remote.isVisible();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const filterOpen = await remote.isVisible();
    const panelOpen = (await panel.count()) === 1;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const panelAfterTwo = (await panel.count()) === 1;
    return [stillOpen && !filterOpen && panelOpen && !panelAfterTwo, `after the first Escape: filter ${filterOpen ? "open" : "closed"} (want closed), panel ${panelOpen ? "open" : "closed"} (want open); after the second: panel ${panelAfterTwo ? "open" : "closed"} (want closed)`];
  } finally {
    await ctx.close();
  }
});

check("10 (confirm) Choosing another row shows the panel from the top", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 500 });
  try {
    const block = blockOf(gal, "Docked Register panel");
    await block.locator('button[data-application-id="1"]').click();
    const panel = block.getByRole("region", { name: "Application detail" });
    await panel.waitFor();
    await panel.scrollIntoViewIfNeeded();
    const room = await panel.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
    const box = await panel.boundingBox();
    const top = Math.max(box.y, 0);
    await page.mouse.move(box.x + box.width / 2, top + Math.min(box.height, 500 - top) / 2);
    await page.mouse.wheel(0, 400);
    await page.waitForFunction((sel) => document.querySelector(sel).scrollTop > 0, 'section[aria-label="Application detail"]:not([hidden])').catch(() => {});
    const scrolled = await panel.evaluate((el) => el.scrollTop);
    await block.locator('button[data-application-id="2"]').click();
    await page.waitForFunction(() => document.querySelector("section[aria-label='Application detail'] h1")?.textContent === "Product Designer");
    const after = await panel.evaluate((el) => el.scrollTop);
    return [room.sh > room.ch && scrolled > 0 && after === 0, `panel scrollHeight ${room.sh}, clientHeight ${room.ch}; scrollTop ${px(scrolled)} before choosing another row (must be above 0), ${px(after)} after (want 0)`];
  } finally {
    await ctx.close();
  }
});

// R1: the chips sit below the filters, so a filter that closes on pointer-down moves them before the button is released.
async function pressOnce(page, locator) {
  await locator.scrollIntoViewIfNeeded();
  const b = await locator.boundingBox();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
  await page.mouse.down();
  await page.waitForTimeout(100);
  await page.mouse.up();
  await page.waitForTimeout(100);
}
async function withRemoteChip(page, gal) {
  const rail = gal.locator("aside").first();
  await rail.getByRole("button", { name: "Work mode" }).click();
  await rail.getByRole("checkbox", { name: "Remote" }).click();
  return rail;
}

check("R1 One click on a chip removes it while a filter is open", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const rail = await withRemoteChip(page, gal);
    const chip = rail.getByRole("button", { name: "Remove filter, Work mode: Remote" });
    await chip.waitFor();
    await pressOnce(page, chip);
    const left = await rail.getByRole("button", { name: "Remove filter, Work mode: Remote" }).count();
    return [left === 0, `chips named "Work mode: Remote" left after one press: ${left} (want 0)`];
  } finally {
    await ctx.close();
  }
});

check("R1 One click on Clear all clears every chip while a filter is open", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const rail = await withRemoteChip(page, gal);
    await rail.getByRole("button", { name: "Remove filter, Work mode: Remote" }).waitFor();
    await pressOnce(page, rail.getByRole("button", { name: "Clear all" }));
    const left = await rail.getByRole("button", { name: /^Remove filter,/ }).count();
    return [left === 0, `chips left after one press on Clear all: ${left} (want 0)`];
  } finally {
    await ctx.close();
  }
});

check("R2 Escape in the header search clears it and leaves the panel and an unsaved status choice", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const block = blockOf(gal, "Docked Register panel");
    await block.locator('button[data-application-id="1"]').click();
    const panel = block.getByRole("region", { name: "Application detail" });
    await panel.waitFor();
    const select = panel.getByLabel("Status", { exact: true });
    const before = await select.inputValue();
    const other = await select.evaluate((el, b) => [...el.options].map((o) => o.value).find((v) => v !== b), before);
    await select.selectOption(other);
    const save = panel.getByRole("button", { name: "Save" });
    await save.waitFor();
    const search = gal.getByRole("searchbox", { name: "Search by job or company" }).first();
    await search.focus();
    await page.keyboard.type("kape");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const text = await search.inputValue();
    const panelOpen = (await panel.count()) === 1;
    const chosen = panelOpen ? await select.inputValue() : null;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const afterTwo = (await panel.count()) === 1;
    return [text === "" && panelOpen && chosen === other && !afterTwo, `search after first Escape "${text}" (want empty); panel ${panelOpen ? "open" : "closed"} (want open); select "${chosen}" (want "${other}", saved "${before}"); after second Escape panel ${afterTwo ? "open" : "closed"} (want closed)`];
  } finally {
    await ctx.close();
  }
});

check("R9 Escape while the docked panel is hidden under 1024px keeps it and its unsaved status choice", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const block = blockOf(gal, "Docked Register panel");
    await block.locator('button[data-application-id="1"]').click();
    const panel = block.getByRole("region", { name: "Application detail" });
    await panel.waitFor();
    const select = panel.getByLabel("Status", { exact: true });
    const before = await select.inputValue();
    const other = await select.evaluate((el, b) => [...el.options].map((o) => o.value).find((v) => v !== b), before);
    await select.selectOption(other);
    await panel.getByRole("button", { name: "Save" }).waitFor();
    await page.setViewportSize({ width: 900, height: 900 });
    await page.waitForTimeout(150);
    const raw = block.locator('section[aria-label="Application detail"]');
    const mounted = await raw.count();
    const shown = mounted === 1 ? await raw.isVisible() : null;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.waitForTimeout(150);
    const back = await raw.count();
    const visible = back === 1 ? await raw.isVisible() : false;
    const chosen = back === 1 ? await select.inputValue() : null;
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const afterTwo = (await raw.count()) === 1;
    return [mounted === 1 && shown === false && back === 1 && visible && chosen === other && !afterTwo, `at 900px panels mounted ${mounted} (want 1), visible ${shown} (want false); after Escape and widening: panels ${back} (want 1), visible ${visible} (want true), select "${chosen}" (want "${other}", saved "${before}"); after second Escape panel ${afterTwo ? "open" : "closed"} (want closed)`];
  } finally {
    await ctx.close();
  }
});

const lookOf = (select) =>
  select.evaluate((el) => {
    const s = getComputedStyle(el);
    return `border ${s.borderTopColor}, background ${s.backgroundColor}, text ${s.color}`;
  });

check("R3 A locked status select keeps focus through the save and keeps its muted look on hover", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const spec = specimenOf(gal, "Applied: change it, then Save");
    const select = spec.getByLabel("Status", { exact: true });
    await select.selectOption("screening");
    const save = spec.getByRole("button", { name: "Save" });
    await save.waitFor();
    await select.focus();
    await save.evaluate((b) => b.click());
    await page.waitForTimeout(200);
    const during = await page.evaluate(() => document.activeElement?.tagName);
    await page.waitForTimeout(700);
    const after = await page.evaluate(() => document.activeElement?.tagName);
    const locked = specimenOf(gal, "Disabled (detail still loading)").getByLabel("Status", { exact: true });
    await locked.scrollIntoViewIfNeeded();
    const rest = await lookOf(locked);
    await locked.hover();
    await page.waitForTimeout(200);
    const hover = await lookOf(locked);
    return [during === "SELECT" && after === "SELECT" && rest === hover, `active element during the save ${during} (want SELECT), after ${after} (want SELECT); locked select at rest: ${rest}; hovered: ${hover} (must be equal)`];
  } finally {
    await ctx.close();
  }
});

// R4: the sheet's bottom padding is 1.5rem plus the safe-area inset, so the sticky Show footer must reach past all of it.
for (const inset of [34, 0]) {
  check(`R4 The stage sheet's Show footer meets the bottom edge at every scroll position, safe-area inset ${inset}px`, async (browser) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 600 } });
    try {
      const page = await ctx.newPage();
      page.setDefaultTimeout(30000);
      const cdp = await ctx.newCDPSession(page);
      try {
        await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { bottom: inset } });
      } catch (e) {
        return [false, `Emulation.setSafeAreaInsetsOverride is unavailable: ${String(e.message).split("\n")[0]}`];
      }
      await page.goto(`${BASE}/design`, { waitUntil: "load" });
      await page.waitForFunction(() => {
        const b = document.querySelector("main button");
        return !!b && Object.keys(b).some((k) => k.startsWith("__reactProps"));
      });
      await galleryOf(page).getByRole("button", { name: /open the stage sheet/ }).click();
      const dialog = page.getByRole("dialog", { name: "Show" });
      await dialog.waitFor();
      const pad = await dialog.evaluate((el) => getComputedStyle(el).paddingBottom);
      if (pad !== `${24 + inset}px`) return [false, `the safe-area override did not take effect: the dialog's padding-bottom is ${pad}, want ${24 + inset}px`];
      const room = await dialog.evaluate((el) => ({ sh: el.scrollHeight, ch: el.clientHeight }));
      if (room.sh <= room.ch) return [false, `the sheet does not scroll (scrollHeight ${room.sh}, clientHeight ${room.ch})`];
      const measure = (scrollTop) =>
        dialog.evaluate(
          (el, [top, pad]) => {
            el.scrollTop = top === "end" ? el.scrollHeight : top === "half" ? (el.scrollHeight - el.clientHeight) / 2 : 0;
            const d = el.getBoundingClientRect();
            const footer = [...el.querySelectorAll("button")].find((b) => b.textContent.startsWith("Show "));
            const f = footer.parentElement.getBoundingClientRect();
            const above = footer.parentElement.previousElementSibling.getBoundingClientRect();
            const btn = footer.getBoundingClientRect();
            const probes = [];
            for (const x of [0.2, 0.5, 0.8]) for (const up of [4, 17, 30]) {
              const hit = document.elementFromPoint(d.left + d.width * x, d.bottom - up);
              probes.push(!!hit && footer.parentElement.contains(hit));
            }
            return { gap: d.bottom - f.bottom, probes: probes.filter(Boolean).length, probeCount: probes.length, btnGap: d.bottom - btn.bottom, covered: above.bottom - f.top };
          },
          [scrollTop, inset],
        );
      const out = [];
      let ok = true;
      for (const at of ["start", "half", "end"]) {
        const m = await measure(at);
        const good = Math.abs(m.gap) <= 0.5 && m.probes === m.probeCount && (at !== "end" || (m.btnGap >= 24 + inset - 0.5 && m.covered <= 0.5));
        ok = ok && good;
        out.push(`${at}: footer bottom ${px(m.gap)}px from the dialog edge (want 0), probes on the footer ${m.probes}/${m.probeCount}, Show button ${px(m.btnGap)}px above the edge (want at least ${24 + inset} at the end), content overlapped by the footer ${px(m.covered)}px (want at most 0 at the end)`);
      }
      return [ok, `padding-bottom ${pad}, scrollHeight ${room.sh}, clientHeight ${room.ch}; ${out.join("; ")}`];
    } finally {
      await ctx.close();
    }
  });
}

// R6: with the panel open the date column drops at 460px and under; the idle text must then show under the company, never be hidden.
const R6_TITLE = "Follow-up with the panel open, narrow";
for (const viewport of [1024, 1280, 390]) {
  check(`R6 Follow-up idle text is visible exactly once per row at every register width, viewport ${viewport}px`, async (browser) => {
    const { ctx, page, gal } = await open(browser, { width: viewport, height: 900 });
    try {
      const spec = specimenOf(gal, R6_TITLE);
      await spec.scrollIntoViewIfNeeded();
      const widths = viewport < 1024 ? [390] : [390, 460, 461, 600];
      const out = [];
      let ok = true;
      for (const w of widths) {
        const rows = await spec.evaluate((el, w) => {
          el.style.maxWidth = "none";
          el.style.width = `${w}px`;
          const container = el.querySelector("ul").closest("div");
          return [...el.querySelectorAll("button[data-application-id]")].map((b) => {
            const text = b.lastElementChild.textContent;
            const row = b.getBoundingClientRect();
            const seen = [...b.querySelectorAll("span")]
              .filter((s) => s.children.length === 0 && s.textContent === text && s.getClientRects().length > 0)
              .map((s) => {
                const r = s.getBoundingClientRect();
                return { place: s === b.lastElementChild ? "date cell" : "under company", cut: s.scrollWidth > s.clientWidth, inside: r.left >= row.left - 0.5 && r.right <= row.right + 0.5 && r.bottom <= row.bottom + 0.5 };
              });
            return { text, seen, reg: Math.round(container.clientWidth) };
          });
        }, w);
        const hiddenWanted = viewport >= 1024 && w <= 460 ? "under company" : viewport >= 1024 ? "date cell" : "under company";
        for (const r of rows) {
          const good = r.seen.length === 1 && r.seen[0].place === hiddenWanted && !r.seen[0].cut && r.seen[0].inside;
          ok = ok && good;
        }
        out.push(`wrapper ${w}px, register ${rows[0].reg}px: ${rows.map((r) => `"${r.text}" ${r.seen.length} visible${r.seen.map((s) => ` (${s.place}${s.cut ? ", cut off" : ""}${s.inside ? "" : ", outside the row"})`).join("")}`).join("; ")}`);
      }
      return [ok, out.join(" | ")];
    } finally {
      await ctx.close();
    }
  });
}

check("R7 A right-click outside closes the open filter, so one Escape then closes the panel", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const block = blockOf(gal, "Docked Register panel");
    await block.locator('button[data-application-id="1"]').click();
    const panel = block.getByRole("region", { name: "Application detail" });
    await panel.waitFor();
    const rail = gal.locator("aside").first();
    await rail.getByRole("button", { name: "Work mode" }).click();
    const remote = rail.getByRole("checkbox", { name: "Remote" });
    await remote.waitFor();
    const target = panel.getByRole("button", { name: "Edit interview" }).first();
    await target.scrollIntoViewIfNeeded();
    const b = await target.boundingBox();
    let menu = false;
    await page.exposeFunction("__menu", () => (menu = true));
    await page.evaluate(() => document.addEventListener("contextmenu", () => window.__menu(), true));
    await page.mouse.click(b.x + b.width / 2, b.y + b.height / 2, { button: "right" });
    await page.waitForTimeout(150);
    const filterOpen = await remote.isVisible();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(150);
    const panelOpen = (await panel.count()) === 1;
    return [menu && !filterOpen && !panelOpen, `contextmenu event sent ${menu}; filter ${filterOpen ? "open" : "closed"} after the right-click (want closed); panel ${panelOpen ? "open" : "closed"} after one Escape (want closed)`];
  } finally {
    await ctx.close();
  }
});

check("R8 Clicking the check icon of the pressed Has interview toggle keeps an open filter open", async (browser) => {
  const { ctx, page, gal } = await open(browser, { width: 1280, height: 900 });
  try {
    const rail = gal.locator("aside").first();
    const toggle = rail.getByRole("button", { name: "Has interview" });
    await toggle.click();
    await rail.getByRole("button", { name: "Work mode" }).click();
    const remote = rail.getByRole("checkbox", { name: "Remote" });
    await remote.waitFor();
    const icon = toggle.locator("svg");
    const icons = await icon.count();
    await icon.first().click();
    await page.waitForTimeout(150);
    const pressed = await toggle.getAttribute("aria-pressed");
    const open_ = await remote.isVisible();
    return [icons === 1 && pressed === "false" && open_, `check icons before the click ${icons} (want 1); toggle aria-pressed ${pressed} (want false); Work mode ${open_ ? "open" : "closed"} (want open)`];
  } finally {
    await ctx.close();
  }
});

// ---- R5: Add to calendar next to a long note ---------------------------------------------------------------------
const NOTE_WORDS = "Bring a printed copy of your resume and a valid ID, arrive ten minutes early, and ask for the recruiter at the front desk of the building before going up to the fourth floor where the technical panel will meet you for the first round of questions about your recent projects and how you work with a team";
const NOTE_UNBROKEN = "A".repeat(204);

for (const width of [1024, 1280]) {
  check(`R5 Add to calendar stays one line inside the next-interview box beside a long note, at ${width}px`, async (browser) => {
    const { ctx, page, gal } = await open(browser, { width, height: 900 });
    try {
      const block = blockOf(gal, "Docked Register panel");
      await block.locator('button[data-application-id="1"]').click();
      const panel = block.getByRole("region", { name: "Application detail" });
      await panel.waitFor();
      const box = panel.getByRole("region", { name: "Next interview" });
      if ((await box.count()) !== 1) return [false, "the panel has no Next interview box for application 1"];
      await box.scrollIntoViewIfNeeded();
      const out = [];
      let ok = true;
      for (const [kind, note] of [["ordinary words", NOTE_WORDS.slice(0, 204)], ["one unbroken string", NOTE_UNBROKEN]]) {
        const m = await box.evaluate((el, note) => {
          const p = el.querySelector("p.whitespace-pre-line");
          if (!p) return null;
          p.textContent = note;
          const btn = [...el.querySelectorAll("button")].find((b) => b.textContent.trim() === "Add to calendar");
          const b = btn.getBoundingClientRect();
          const e = el.getBoundingClientRect();
          const n = p.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(btn);
          const lines = new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size;
          const label = range.getBoundingClientRect();
          return {
            lines,
            labelInside: label.left >= b.left - 0.5 && label.right <= b.right + 0.5 && label.top >= b.top - 0.5 && label.bottom <= b.bottom + 0.5,
            h: b.height,
            w: b.width,
            inBox: b.left >= e.left - 0.5 && b.right <= e.right + 0.5 && b.top >= e.top - 0.5 && b.bottom <= e.bottom + 0.5,
            noteCut: p.scrollWidth > p.clientWidth,
            noteInBox: n.left >= e.left - 0.5 && n.right <= e.right + 0.5,
            overlap: n.left < b.right - 0.5 && n.right > b.left + 0.5 && n.top < b.bottom - 0.5 && n.bottom > b.top + 0.5,
          };
        }, note);
        if (!m) return [false, "the Next interview box has no note paragraph"];
        const good = m.lines === 1 && m.labelInside && m.h >= 44 && m.inBox && !m.noteCut && m.noteInBox && !m.overlap;
        ok = ok && good;
        out.push(`${kind}: button ${px(m.w)}x${px(m.h)}, label lines ${m.lines} (want 1), label inside button ${m.labelInside}, button inside box ${m.inBox}, note cut off ${m.noteCut}, note inside box ${m.noteInBox}, note overlaps button ${m.overlap}`);
      }
      return [ok, out.join(" | ")];
    } finally {
      await ctx.close();
    }
  });
}

// ---- R5 live: the text form of Add to calendar on the three live screens, with the API faked in the browser -----
const phtDay = new Date(Date.now() + 3 * 86_400_000 + 8 * 3_600_000).toISOString().slice(0, 10);
const AT = `${phtDay}T10:00:00+08:00`;
const LONG_CO = "Pinagsama-samang Kumpanya ng Teknolohiya at Pagpapaunlad ng Kakayahan Incorporated Philippines";
const LONG_JOB = "Senior Principal Staff Frontend Platform Reliability and Accessibility Engineering Lead for Mobile Web";
const LONG_NOTES = `${NOTE_WORDS}.\nSecond paragraph: ${NOTE_WORDS.slice(0, 150)}.\n\nThird paragraph after a blank line.`;
const stamp = "2026-12-01T00:00:00Z";
const iv = (id, interviewer, remarks, extra = {}) => ({ id, job_application_id: 1, interviewer, scheduled_at: AT, mode: "on_site", outcome: "pending", remarks, created_at: stamp, updated_at: stamp, ...extra });
const IV = [iv(11, "Maria Clara de los Santos-Villanueva y Fernandez, Head of Engineering Talent", LONG_NOTES), iv(12, "B".repeat(70), NOTE_UNBROKEN)];
const APP = { id: 1, company: LONG_CO, job_name: LONG_JOB, contact_website: null, job_url: null, contact_email: null, status: "interviewing", salary: null, mode_of_work: null, remarks: null, date_applied: "2026-12-01", created_at: stamp, updated_at: stamp };
const AG = [
  { ...IV[0], company: LONG_CO, job_name: LONG_JOB },
  { ...IV[1], company: "C".repeat(70), job_name: "D".repeat(80) },
];

// Two known backlog items on the DETAIL screen at 320px, each excused as narrowly as possible (that element, that screen, that
// width), and each makes the check FAIL once it is gone, so neither exception can outlive its fix:
//  - the app bar title (the h1 in the header) is cut off with an ellipsis (docs/ROADMAP.md backlog, 2026-12-29);
//  - the bottom navigation's "Applications" label sticks out of the left screen edge by at most 1.5px, and only that
//    one finding is excused (docs/ROADMAP.md backlog, "Bottom navigation", 2026-12-26).
const SCREENS = {
  detail: { url: "/applications/1" },
  agenda: { url: "/interviews" },
  month: { url: `/interviews?view=month&month=${phtDay.slice(0, 7)}&day=${phtDay}` },
};
for (const [name, { url }] of Object.entries(SCREENS)) {
  for (const width of [320, 390]) {
    check(`R5 live ${name} ${width}px: Add to calendar and long notes fit, nothing cut off`, async (browser) => {
      const ctx = await browser.newContext({ viewport: { width, height: 800 } });
      try {
        const page = await ctx.newPage();
        page.setDefaultTimeout(60000);
        await ctx.addCookies([{ name: "session_token", value: "fake", url: BASE }]);
        const unmatched = [];
        await page.route("**/api/**", (route) => {
          const u = new URL(route.request().url());
          const p = u.pathname;
          const json = (body) => route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(body) });
          if (p === "/api/v1/health") return json({ status: "ok" });
          if (p === "/api/v1/me") return json({ id: 1, email: "e2e@example.ph", is_admin: false });
          if (p === "/api/v1/suggestions/count") return json({ count: 0 });
          if (p === "/api/v1/applications") return json({ items: [APP], total: 1 });
          if (p === "/api/v1/applications/1") return json(APP);
          if (p === "/api/v1/applications/1/interviews") return json({ items: IV, total: IV.length });
          if (p === "/api/v1/interviews") return json({ items: AG, total: AG.length, as_of: new Date().toISOString() });
          if (p === "/api/v1/interviews/calendar") return json({ items: AG, total: AG.length, truncated: false, from: u.searchParams.get("from"), to: u.searchParams.get("to") });
          unmatched.push(`${route.request().method()} ${p}${u.search}`);
          return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "unmatched" }) });
        });
        await page.goto(`${BASE}${url}`, { waitUntil: "load" });
        const adds = page.getByRole("button", { name: /^Add to calendar/ });
        try {
          await adds.first().waitFor();
        } catch {
          return [false, `Add to calendar never appeared; unmatched requests: ${unmatched.join(", ") || "none"}; page text: ${(await page.locator("body").innerText()).slice(0, 160).replace(/\s+/g, " ")}`];
        }
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(FRONTEND, `.screenshots/r5-${name}-${width}.png`), fullPage: true });
        const count = await adds.count();
        const m = await page.evaluate(({ vw, known }) => {
          const rows = [...document.querySelectorAll("li")].filter((li) => [...li.querySelectorAll("button")].some((b) => /^Add to calendar/.test(b.getAttribute("aria-label") ?? "")));
          const bad = [];
          const rowInfo = rows.map((li, n) => {
            const r = li.getBoundingClientRect();
            const btn = [...li.querySelectorAll("button")].find((b) => /^Add to calendar/.test(b.getAttribute("aria-label") ?? ""));
            btn.scrollIntoView({ block: "center" });
            const b = btn.getBoundingClientRect();
            const mid = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
            const range = document.createRange();
            range.selectNodeContents(btn);
            const lines = new Set([...range.getClientRects()].map((x) => Math.round(x.top))).size;
            if (!(b.width > 0 && b.height >= 44 && !!mid && btn.contains(mid))) bad.push(`row ${n}: Add to calendar not really on the page (${Math.round(b.width)}x${Math.round(b.height)}, hit ${mid?.tagName})`);
            if (lines !== 1) bad.push(`row ${n}: Add to calendar on ${lines} lines`);
            for (const el of li.querySelectorAll("*")) {
              const cs = getComputedStyle(el);
              if (cs.display === "none") continue;
              const rect = el.getBoundingClientRect();
              const own = [...el.childNodes].some((c) => c.nodeType === 3 && c.textContent.trim());
              const tag = `${el.tagName.toLowerCase()} "${(el.textContent || el.getAttribute("aria-label") || "").trim().slice(0, 24)}"`;
              if (rect.width > 0 && (rect.left < r.left - 0.5 || rect.right > r.right + 0.5 || rect.left < -0.5 || rect.right > vw + 0.5)) bad.push(`row ${n}: ${tag} outside the row or viewport (${Math.round(rect.left)}..${Math.round(rect.right)} in ${Math.round(r.left)}..${Math.round(r.right)}, viewport ${vw})`);
              if (own && cs.display !== "inline" && el.scrollWidth > el.clientWidth + 0.5) bad.push(`row ${n}: ${tag} scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`);
              if (own && cs.getPropertyValue("-webkit-line-clamp") !== "none" && cs.getPropertyValue("-webkit-line-clamp") !== "") bad.push(`row ${n}: ${tag} has a line clamp`);
              if (own && cs.textOverflow === "ellipsis") bad.push(`row ${n}: ${tag} truncates with an ellipsis`);
              for (let a = el.parentElement; a && a !== li.parentElement; a = a.parentElement) {
                const ac = getComputedStyle(a);
                if (/hidden|clip/.test(ac.overflowX + ac.overflowY) && own) {
                  const ar = a.getBoundingClientRect();
                  if (rect.width > 0 && (rect.left < ar.left - 0.5 || rect.right > ar.right + 0.5 || rect.bottom > ar.bottom + 0.5 || rect.top < ar.top - 0.5)) bad.push(`row ${n}: ${tag} is clipped by an ancestor with hidden overflow`);
                }
              }
            }
            return `row ${n}: ${Math.round(b.width)}x${Math.round(b.height)} button, ${lines} line`;
          });
          // The whole screen: the app bar, main and the bottom navigation, not only the rows.
          const screenFindings = [];
          const knownFindings = [];
          const knownTitle = [];
          const knownLabel = [];
          const hiddenText = (el) => {
            // Visually hidden text (sr-only, the skip link) is a general rule: a box of at most 1px, or clipped to nothing.
            for (let a = el; a && a !== document.body; a = a.parentElement) {
              const c = getComputedStyle(a);
              const r = a.getBoundingClientRect();
              if (c.display === "none" || c.visibility === "hidden") return true;
              if ((r.width <= 1 && r.height <= 1) || c.clipPath.startsWith("inset(50%") || /rect\(0(px)?,? ?0(px)?,? ?0(px)?,? ?0(px)?\)/.test(c.clip)) return true;
            }
            return false;
          };
          for (const root of document.querySelectorAll("header, main, nav")) {
            for (const el of root.querySelectorAll("*")) {
              const own = [...el.childNodes].find((c) => c.nodeType === 3 && c.textContent.trim());
              if (!own || hiddenText(el)) continue;
              const cs = getComputedStyle(el);
              const rect = el.getBoundingClientRect();
              const tag = `${el.tagName.toLowerCase()} "${el.textContent.trim().slice(0, 28)}"`;
              const found = [];
              const cutX = el.scrollWidth > el.clientWidth + 0.5 && cs.display !== "inline";
              if (cutX) found.push(`${tag} scrollWidth ${el.scrollWidth} > clientWidth ${el.clientWidth}`);
              if (cs.textOverflow === "ellipsis" && cutX) found.push(`${tag} is cut with an ellipsis`);
              const clamp = cs.getPropertyValue("-webkit-line-clamp");
              if (clamp && clamp !== "none" && el.scrollHeight > el.clientHeight + 0.5) found.push(`${tag} is cut by a line clamp (${clamp})`);
              if (rect.left < -0.5 || rect.right > vw + 0.5) found.push(`${tag} is outside the viewport (${Math.round(rect.left)}..${Math.round(rect.right)}, viewport ${vw})`);
              const range = document.createRange();
              range.selectNodeContents(el);
              const tr = range.getBoundingClientRect();
              if (cs.display !== "inline" && (tr.right > rect.right + 0.5 || tr.left < rect.left - 0.5)) found.push(`${tag} text spills out of its box (text ${Math.round(tr.left)}..${Math.round(tr.right)}, box ${Math.round(rect.left)}..${Math.round(rect.right)})`);
              for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) {
                const ac = getComputedStyle(a);
                const ar = a.getBoundingClientRect();
                const hx = /hidden|clip/.test(ac.overflowX);
                const hy = /hidden|clip/.test(ac.overflowY);
                if ((hx && (rect.left < ar.left - 0.5 || rect.right > ar.right + 0.5)) || (hy && (rect.top < ar.top - 0.5 || rect.bottom > ar.bottom + 0.5)))
                  found.push(`${tag} is clipped by a <${a.tagName.toLowerCase()}> with hidden overflow`);
              }
              const isTitle = known && el.matches("header h1");
              const isLabel = known && el.tagName === "SPAN" && el.textContent.trim() === "Applications" && !!el.closest('nav[aria-label="Main"]');
              const slight = rect.left >= -1.5 && rect.right <= vw + 0.5;
              for (const f of found) {
                if (isTitle || (isLabel && slight && f.startsWith(`${tag} is outside the viewport`))) {
                  (isTitle ? knownTitle : knownLabel).push(f);
                  knownFindings.push(`[known ${isTitle ? "title" : "label"}] ${f}`);
                } else screenFindings.push(f);
              }
            }
          }
          const h1 = document.querySelector("header h1");
          const h1Info = h1 ? `app bar h1 "${h1.textContent}" scrollWidth ${h1.scrollWidth}, clientWidth ${h1.clientWidth}` : "no app bar h1";
          if (known && knownTitle.length === 0) screenFindings.push("the known cut-off title at 320px is no longer cut off: remove the exception");
          if (known && knownLabel.length === 0) screenFindings.push('the "Applications" navigation label at 320px is no longer outside the viewport: remove the exception');
          bad.push(...screenFindings);
          const doc = document.documentElement;
          if (doc.scrollWidth > window.innerWidth) bad.push(`the page scrolls sideways (scrollWidth ${doc.scrollWidth} > innerWidth ${window.innerWidth})`);
          return { rows: rows.length, rowInfo, bad, sw: doc.scrollWidth, h1Info, knownFindings };
        }, { vw: width, known: name === "detail" && width === 320 });
        const good = m.rows >= 1 && m.rows === count && m.bad.length === 0 && unmatched.length === 0;
        return [good, `${m.rows} rows with Add to calendar (${count} buttons), page scrollWidth ${m.sw}/${width}; ${m.rowInfo.join("; ")}; ${m.h1Info}; known exception: ${m.knownFindings.join(" | ") || "none"}; problems: ${m.bad.join(" | ") || "none"}; unmatched requests: ${unmatched.join(", ") || "none"}`];
      } finally {
        await ctx.close();
      }
    });
  }
}

// ---- run ----------------------------------------------------------------------------------------------------------
(async () => {
  if (listening(PORT)) {
    console.error(`Port ${PORT} is busy; refusing to start (set E2E_WEB_PORT to another port).`);
    process.exit(2);
  }
  fs.mkdirSync(LOGS, { recursive: true });
  const log = path.join(LOGS, "design.log");
  web = spawn("npx", ["next", "dev", "-p", String(PORT)], {
    cwd: FRONTEND,
    detached: true,
    stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")],
    env: { ...process.env, BACKEND_URL: "http://127.0.0.1:9", HIDE_DEV_INDICATOR: "1", NEXT_TELEMETRY_DISABLED: "1" },
  });
  let failed = 0;
  let browser;
  try {
    await waitFor(`${BASE}/design`, "next dev");
    for (const u of ["/interviews", "/applications/1"]) await fetch(`${BASE}${u}`, { headers: { cookie: "session_token=fake" } }).catch(() => {}); // compile them before the parallel run
    browser = await chromium.launch(chromiumOptions());
    const results = await Promise.all(
      checks.map(async ([label, fn]) => {
        try {
          return [label, ...(await fn(browser))];
        } catch (e) {
          return [label, false, `error: ${String(e.message).split("\n")[0]}`];
        }
      }),
    );
    for (const [label, ok, extra] of results) {
      console.log(`${ok ? "PASS" : "FAIL"}  ${label}  ${extra}`);
      if (!ok) failed++;
    }
    console.log(`\n${results.length - failed} of ${results.length} checks passed; next dev :${PORT} stopped by this run (log: ${log})`);
  } catch (e) {
    console.error(`FAIL  setup: ${e.message}`);
    failed++;
  } finally {
    await browser?.close().catch(() => {});
    await cleanup();
  }
  process.exit(failed ? 1 : 0);
})();
