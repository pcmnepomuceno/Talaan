// Local end-to-end check of Restore from a backup on the REAL backend. NOT part of package.json or CI.
//
//   NODE_PATH=<dir containing playwright> PW_CHROMIUM=<matching chrome> node scripts/e2e-restore.cjs
//
// scripts/local-env.cjs does the setup and the teardown (*_test database only). Synthetic data: two twins and one
// other application, one interview. Shots go to frontend/.screenshots/restore/ (gitignored). Exit code 1 on any FAIL.
process.env.E2E_API_PORT ??= "8100";
process.env.E2E_WEB_PORT ??= "3100";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { chromiumOptions, withEnv, FRONTEND } = require("./local-env.cjs");

const SHOTS = path.join(FRONTEND, ".screenshots", "restore");
let failed = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failed++;
}

withEnv(async ({ base, createInvite }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const browser = await chromium.launch(chromiumOptions());
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true })).newPage();
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
    // Same-origin calls from the page, so the session cookie rides along.
    const api = (method, url, body) =>
      page.evaluate(
        async ([m, u, b]) => {
          const r = await fetch(`/api/v1${u}`, { method: m, headers: { "Content-Type": "application/json" }, body: b && JSON.stringify(b) });
          return r.status === 204 ? null : r.json();
        },
        [method, url, body],
      );
    const download = async () => {
      await page.goto(`${base}/account`);
      const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Download JSON backup" }).click()]);
      return JSON.parse(fs.readFileSync(await file.path(), "utf8"));
    };
    const choose = async (data) => {
      await page.goto(`${base}/restore`);
      const buffer = Buffer.from(typeof data === "string" ? data : JSON.stringify(data));
      await page.getByLabel("Backup file").setInputFiles({ name: "backup.json", mimeType: "application/json", buffer });
    };

    await page.goto(`${base}/login`);
    await page.getByRole("radio", { name: "Create account" }).check({ force: true });
    await page.getByLabel("Invite code").fill(createInvite("restore e2e"));
    await page.getByLabel("Account name").fill("Restore E2E");
    await page.getByLabel("Email").fill(`restore-e2e-${Date.now()}@example.ph`);
    await page.getByLabel("Password", { exact: true }).fill("Passw0rd!e2e");
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.waitForURL(/\/applications/);

    const twin = { company: "Twin E2E Co", job_name: "Engineer", status: "applied", date_applied: "2026-06-10" };
    const first = await api("POST", "/applications", { ...twin, remarks: "first twin", mode_of_work: null });
    await api("POST", "/applications", { ...twin, remarks: "second twin", mode_of_work: "remote" });
    await api("POST", "/applications", { company: "Kept E2E Co", job_name: "Analyst", status: "saved" });
    await api("POST", `/applications/${first.id}/interviews`, { scheduled_at: "2026-07-01T02:00:00Z", mode: "online" });
    const before = await download();
    check("backup has 3 applications", before.applications.length === 3);

    await api("DELETE", `/applications/${first.id}`);
    await page.goto(`${base}/account`);
    await page.getByRole("link", { name: "Restore from a backup" }).click();
    await page.waitForURL(/\/restore$/);
    await page.getByRole("heading", { name: "Restore from a backup", level: 1 }).waitFor();
    await shot("1-choose");

    await choose(before);
    const button = page.getByRole("button", { name: "Restore 1 application", exact: true });
    await button.waitFor();
    check("preview: 1 new with 1 interview", await page.getByText("1 new application, with 1 interview").isVisible());
    check("preview: 2 already there", await page.getByText("2 already in your account").isVisible());
    check("preview wrote nothing", (await api("GET", "/applications")).total === 2);
    await page.getByText("Already in your account (2)").click();
    await shot("2-preview");
    for (const width of [375, 320]) {
      await page.setViewportSize({ width, height: 800 });
      check(`${width} px: no sideways scroll`, await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
    }
    await shot("2-preview-320");
    await page.setViewportSize({ width: 1280, height: 900 });
    await button.click();
    await page.getByText("Added 1 application and 1 interview.").waitFor();
    await shot("3-result");

    const sorted = (b) => b.applications.map((a) => JSON.stringify(a)).sort().join("\n");
    check("a new backup has the same applications (null work mode included)", sorted(await download()) === sorted(before));

    await choose(before);
    check("again: nothing to restore", await page.getByRole("button", { name: "Nothing to restore" }).waitFor().then(() => true, () => false));
    await choose(JSON.stringify(before).slice(0, -20));
    check("a cut off file is refused", await page.getByText("It may be cut off.").waitFor().then(() => true, () => false));
    await shot("4-bad-file");
    const bad = structuredClone(before);
    bad.applications[1].status = "nope";
    await choose(bad);
    check("a bad record is named", await page.getByText(/^Application 2, status:/).waitFor().then(() => true, () => false));
    await shot("5-bad-record");
    check("web storage stays empty", await page.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0));
  } catch (e) {
    check("script ran to the end", false, String(e).split("\n")[0]);
  } finally {
    await browser.close();
  }
  if (failed) process.exitCode = 1;
});
