// Local end-to-end check of the sleeping-server handling, on the REAL backend. NOT part of package.json or CI.
//
//   NODE_PATH=<dir containing playwright> PW_CHROMIUM=<matching chrome> node scripts/e2e-asleep.cjs
//
// scripts/local-env.cjs does the setup and the teardown (*_test database only). Render's answers for a
// sleeping service are faked in the browser with page.route; nothing here ever calls Render or the live site.
// Checks: the waking screen stays on both hibernate answers (429 and 503), the wake link appears and opens the
// health page in a new tab, recovery opens the app, a mid-session hibernate answer keeps the typed text and says
// the server went to sleep, and a real rate limit from our API reads as before. Run at 1280 and 390 wide.
// Shots go to frontend/.screenshots/asleep/ (gitignored). Exit code 1 on any FAIL.
process.env.E2E_API_PORT ??= "8100";
process.env.E2E_WEB_PORT ??= "3100";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { chromiumOptions, withEnv, FRONTEND } = require("./local-env.cjs");

const SHOTS = path.join(FRONTEND, ".screenshots", "asleep");
let failed = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failed++;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const answers = {
  "429": { status: 429, contentType: "text/plain", headers: { "x-render-routing": "hibernate-rate-limited" }, body: "Too many requests" },
  "503": { status: 503, contentType: "text/plain", headers: { "x-render-routing": "hibernate-pending-wake", "retry-after": "1" }, body: "Service is waking up" },
};
const ASLEEP_TEXT = "The server went to sleep. Try again in about a minute.";

withEnv(async ({ base, apiBase, createInvite }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch(chromiumOptions());
  try {
    // 1. The waking screen, at both widths and for both hibernate answers.
    for (const [width, kind] of [[1280, "429"], [1280, "503"], [390, "429"]]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const page = await context.newPage();
      const tag = `${width} ${kind}`;
      let asleep = true;
      await page.route("**/api/v1/health", (route) => (asleep ? route.fulfill(answers[kind]) : route.continue()));
      await page.goto(`${base}/login`);
      await page.getByRole("heading", { name: "Waking up Talaan..." }).waitFor({ timeout: 8000 });
      await sleep(4000);
      check(`[${tag}] the waking screen stays and the app does not open`, (await page.getByRole("heading", { name: "Waking up Talaan..." }).isVisible()) && (await page.getByLabel("Email").count()) === 0);
      const link = page.getByRole("link", { name: /Wake the server/ });
      await link.waitFor({ timeout: 20_000 });
      check(`[${tag}] the wake link appears after a few tries`, true);
      check(`[${tag}] it opens in a new tab with noopener noreferrer`, (await link.getAttribute("target")) === "_blank" && (await link.getAttribute("rel")) === "noopener noreferrer");
      const box = await link.boundingBox();
      check(`[${tag}] it is at least 44 x 44`, box.height >= 44 && box.width >= 44, `${Math.round(box.width)}x${Math.round(box.height)}`);
      await page.screenshot({ path: path.join(SHOTS, `waking-${width}-${kind}.png`), fullPage: true, animations: "disabled" });
      const [popup] = await Promise.all([context.waitForEvent("page"), link.click()]);
      await popup.waitForLoadState();
      check(`[${tag}] the new tab is the health page`, popup.url() === `${apiBase}/api/v1/health`, popup.url());
      check(`[${tag}] the new tab has no opener`, (await popup.evaluate(() => window.opener)) === null);
      await popup.close();
      asleep = false; // the server woke
      await page.getByLabel("Email").waitFor({ timeout: 20_000 });
      check(`[${tag}] recovery opens the app`, true);
      await context.close();
    }

    // 2. Asleep while the app is open, and a real rate limit from our API.
    const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    const page = await context.newPage();
    await page.goto(`${base}/login`);
    await page.getByRole("radio", { name: "Create account" }).check({ force: true });
    await page.getByLabel("Invite code").fill(createInvite("asleep e2e"));
    await page.getByLabel("Account name").fill("Asleep E2E");
    await page.getByLabel("Email").fill(`asleep-e2e-${Date.now()}@example.ph`);
    await page.getByLabel("Password", { exact: true }).fill("Passw0rd!e2e");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.waitForURL(/\/applications/);

    await page.goto(`${base}/applications/new`);
    await page.getByLabel("Job title").fill("Asleep Engineer");
    await page.getByLabel("Company", { exact: true }).fill("Asleep Co");
    await page.route("**/api/v1/applications", (route) => (route.request().method() === "POST" ? route.fulfill(answers["503"]) : route.fallback()));
    await page.getByRole("button", { name: "Save application" }).click();
    const alert = page.getByRole("alert").filter({ hasText: ASLEEP_TEXT });
    await alert.waitFor({ timeout: 8000 });
    check("mid-session: a hibernate 503 says the server went to sleep", true);
    check("mid-session: the banner offers the wake link", (await alert.getByRole("link", { name: /Wake the server/ }).count()) === 1);
    check("mid-session: the typed text is kept", (await page.getByLabel("Job title").inputValue()) === "Asleep Engineer" && (await page.getByLabel("Company", { exact: true }).inputValue()) === "Asleep Co");
    check("mid-session: it is not called 'Too many attempts'", (await page.getByText("Too many attempts").count()) === 0);
    await page.screenshot({ path: path.join(SHOTS, "mid-session-asleep.png"), fullPage: true, animations: "disabled" });

    await page.unroute("**/api/v1/applications");
    await page.route("**/api/v1/applications", (route) =>
      route.request().method() === "POST" ? route.fulfill({ status: 429, headers: { "Retry-After": "120" }, json: { detail: "Too many attempts. Try again later." } }) : route.fallback(),
    );
    await page.getByRole("button", { name: "Save application" }).click();
    const limited = page.getByRole("alert").filter({ hasText: "Too many attempts. Try again in about 2 minutes." });
    await limited.waitFor({ timeout: 8000 });
    check("a real rate limit from our API reads as before", true);
    check("a real rate limit has no wake link", (await page.getByRole("link", { name: /Wake the server/ }).count()) === 0);
    await page.unroute("**/api/v1/applications");

    // 3. A list that cannot load because the server went to sleep.
    // Everything but the health check and /me sleeps, as it would for real: one answer from our API clears the flag.
    await page.route(/\/api\/v1\/(?!health|me\b)/, (route) => (route.request().method() === "GET" ? route.fulfill(answers["503"]) : route.fallback()));
    await page.goto(`${base}/applications`);
    const loadError = page.getByRole("alert").filter({ hasText: "went to sleep" });
    await loadError.first().waitFor({ timeout: 8000 });
    check("a list that cannot load says the server went to sleep", true);
    check("it offers Retry and the wake link", (await loadError.first().getByRole("button", { name: "Retry" }).count()) === 1 && (await loadError.first().getByRole("link", { name: /Wake the server/ }).count()) === 1);
    await page.screenshot({ path: path.join(SHOTS, "load-error-asleep.png"), fullPage: true, animations: "disabled" });
    await context.close();
  } finally {
    await browser.close();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : "\nAll checks passed");
  if (failed) process.exitCode = 1;
});
