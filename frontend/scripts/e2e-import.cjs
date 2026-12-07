// Local end-to-end check of Import with preview on the REAL backend. NOT part of package.json or CI.
//
//   NODE_PATH=<dir containing playwright> PW_CHROMIUM=<matching chrome> E2E_API_PORT=8100 E2E_WEB_PORT=3100 node scripts/e2e-import.cjs
//
// scripts/local-env.cjs does the setup and the teardown (*_test database only). The paste is a synthetic TSV
// (example.test URLs) with custom headers: a comma in a cell, a blank status and a long status word that has no guess
// (both picked by hand on the status step), a numeric date that needs the day/month answer, a duplicate by URL and a
// header over 60 characters. Shots go to frontend/.screenshots/import/ (gitignored). Exit code 1 on any FAIL.
// Default the ports before local-env is loaded, so unset variables can never start the API on :8000 or next dev on :3000.
process.env.E2E_API_PORT ??= "8100";
process.env.E2E_WEB_PORT ??= "3100";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { chromiumOptions, withEnv, FRONTEND } = require("./local-env.cjs");

const SHOTS = path.join(FRONTEND, ".screenshots", "import");
let failed = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failed++;
}

withEnv(async ({ base, createInvite }) => {
  fs.mkdirSync(SHOTS, { recursive: true });
  const stamp = Date.now();
  const email = `import-e2e-${stamp}@example.ph`;
  const password = "Passw0rd!e2e";
  const url = (n) => `https://jobs.example.test/e2e/${stamp}/${n}`;
  const LONG = "Anything the recruiter said about the whole hiring process, the team and what comes next after this";
  const WORD = "Waiting on the hiring manager's decision about the second stage"; // no guess: picked by hand
  const WORD_LABEL = `${WORD.slice(0, 40)}...`;
  const cols = (...c) => c.join("\t");
  const tsv = [
    cols("Company", "Role", "Application Status", "Applied On", "Platform", "Link", LONG),
    cols("Acme E2E Co", "Engineer", "Submitted", "2026-06-10", "LinkedIn, easy apply", url(1), "x"),
    cols("Beta E2E Co", "Designer", "", "2026-06-11", "", url(2), "x"),
    cols("Gamma E2E Co", "Analyst", WORD, "10/06/2026", "", url(3), "x"),
    cols("Delta E2E Co", "Engineer again", "Submitted", "2026-06-12", "", url(1), "x"),
  ].join("\n");
  const NEXT = { name: "Next", exact: true };
  // Paste -> Next -> columns (day/month answered) -> Next -> statuses (the two unguessed words picked) -> Next -> preview.
  const toPreview = async (page) => {
    await page.getByLabel("Pasted table").fill(tsv);
    await page.getByRole("button", NEXT).click();
    await page.getByRole("heading", { name: "Match the columns", level: 1 }).waitFor();
    await page.getByLabel("Dates like 03/04/2026 are").selectOption("dmy");
    await page.getByRole("button", NEXT).click();
    await page.getByRole("heading", { name: "Match the statuses", level: 1 }).waitFor();
    await page.getByLabel("(blank)", { exact: true }).selectOption("applied");
    await page.getByLabel(WORD_LABEL, { exact: true }).selectOption("screening");
    await page.getByRole("button", NEXT).click();
    await page.getByText(/of 4 rows ticked/).waitFor();
  };
  const browser = await chromium.launch(chromiumOptions());
  try {
    const page = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
    const shot = (name) => page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true });
    const noSideScroll = () => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

    // 1. Sign up through the UI
    await page.goto(`${base}/login`);
    await page.getByRole("radio", { name: "Create account" }).check({ force: true });
    await page.getByLabel("Invite code").fill(createInvite("import e2e").toLowerCase().replace(/-/g, " "));
    await page.getByLabel("Account name").fill("Import E2E");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.waitForURL(/\/applications/);

    // 2. Account links to /import
    await page.goto(`${base}/account`);
    await page.getByRole("link", { name: "Import applications" }).click();
    await page.waitForURL(/\/import$/);
    check("Account links to /import", await page.getByRole("heading", { name: "Import applications", level: 1 }).isVisible());

    // 3. Paste, match the columns, match the statuses, preview
    await page.getByLabel("Pasted table").fill(tsv);
    await shot("1-paste");
    await page.getByRole("button", NEXT).click();
    await page.getByRole("heading", { name: "Match the columns", level: 1 }).waitFor();
    check("columns: the long header is clipped", (await page.getByLabel(`${LONG.slice(0, 40)}...`).count()) === 1);
    check("columns: Next waits for the day/month answer", await page.getByRole("button", NEXT).isDisabled());
    await page.setViewportSize({ width: 375, height: 800 });
    check("375 px columns step: no sideways scroll", await page.evaluate(() => document.documentElement.scrollWidth <= 375));
    await shot("1b-columns-375");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByLabel("Dates like 03/04/2026 are").selectOption("dmy");
    await shot("1c-columns");
    await page.getByRole("button", NEXT).click();
    await page.getByRole("heading", { name: "Match the statuses", level: 1 }).waitFor();
    check("statuses: three words, each with a select", (await page.getByRole("combobox").count()) === 3);
    check("statuses: Submitted is guessed as Applied", (await page.getByLabel("Submitted", { exact: true }).inputValue()) === "applied");
    check("statuses: the long word has no guess and is clipped", (await page.getByLabel(WORD_LABEL, { exact: true }).inputValue()) === "");
    check("statuses: Submitted is kept in remarks by default", await page.getByRole("checkbox", { name: 'Keep "Submitted" in remarks' }).isChecked());
    check("statuses: no keep box for (blank)", (await page.getByRole("checkbox", { name: /\(blank\)/ }).count()) === 0);
    check("statuses: Next waits for the words picked by hand", await page.getByRole("button", NEXT).isDisabled());
    check("statuses: the whole long word is never shown", (await page.getByText(WORD, { exact: false }).count()) === 0);
    await page.setViewportSize({ width: 375, height: 800 });
    check("375 px statuses step: no sideways scroll", await page.evaluate(() => document.documentElement.scrollWidth <= 375));
    await shot("1d-statuses-375");
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.getByLabel("(blank)", { exact: true }).selectOption("applied");
    await page.getByLabel(WORD_LABEL, { exact: true }).selectOption("screening");
    check("statuses: Next is enabled once every word has a status", await page.getByRole("button", NEXT).isEnabled());
    await shot("1e-statuses");
    await page.getByRole("button", NEXT).click();
    await page.getByText(/of 4 rows ticked/).waitFor();
    check("preview: 3 of 4 rows ticked at first", await page.getByText("3 of 4 rows ticked").isVisible());
    check("preview: no row needs a fix", (await page.getByText("Needs fix", { exact: true }).count()) === 0);
    check("preview: the duplicate URL is a repeat of row 1", await page.getByText("Repeated in paste (row 1)").isVisible());
    check("preview: the import is allowed", await page.getByRole("button", { name: "Import 3 applications", exact: true }).isEnabled());
    check("day/month answer read row 3 as 10 June", (await page.getByLabel("Date applied, row 3", { exact: true }).inputValue()) === "2026-06-10");
    check("the word picked by hand shows as Screening on row 3", (await page.getByLabel("Status, row 3", { exact: true }).inputValue()) === "screening");
    check("desktop: no sideways scroll", await noSideScroll());
    const tops = await page.evaluate(() => [...document.querySelector("main select").closest("li").querySelectorAll("select, input[type=date]")].map((e) => Math.round(e.getBoundingClientRect().top)));
    check("desktop: status, mode and date sit side by side", Math.max(...tops) - Math.min(...tops) <= 4, `tops ${tops}`);
    await shot("2-preview-desktop");
    await page.setViewportSize({ width: 375, height: 800 });
    check("375 px: no sideways scroll", await noSideScroll());
    await shot("3-preview-375");
    await page.setViewportSize({ width: 1280, height: 900 });

    // 4. Back to the statuses keeps the picks, then forward and import
    await page.getByRole("button", { name: "Back", exact: true }).click();
    await page.getByRole("heading", { name: "Match the statuses", level: 1 }).waitFor();
    check("back to statuses keeps the pick made by hand", (await page.getByLabel(WORD_LABEL, { exact: true }).inputValue()) === "screening");
    await page.getByRole("button", NEXT).click();
    await page.getByText("3 of 4 rows ticked").waitFor();
    await page.getByRole("button", { name: "Tick all valid rows" }).click();
    check("still 3 of 4 rows ticked (the repeat stays unticked)", await page.getByText("3 of 4 rows ticked").isVisible());
    await page.getByRole("button", { name: "Import 3 applications", exact: true }).click();
    check("result: created 3", await page.getByText("Created 3 applications.").waitFor().then(() => true));
    await shot("4-result");

    // 5. The applications list shows them, with the quoted comma intact
    await page.getByRole("link", { name: "View applications" }).click();
    await page.waitForURL(/\/applications/);
    await shot("5-applications");
    for (const c of ["Acme E2E Co", "Beta E2E Co", "Gamma E2E Co"]) {
      check(`list shows ${c}`, await page.getByText(c).first().waitFor().then(() => true, () => false));
    }
    check("the repeat row was not saved", (await page.getByText("Delta E2E Co").count()) === 0);
    await page.getByText("Acme E2E Co").first().click();
    check("remarks keep the comma and the kept status word", await page.getByText("Source: LinkedIn, easy apply. Status: Submitted").first().waitFor().then(() => true, () => false));
    await shot("6-detail");

    // 6. Paste the same CSV again: every row is already tracked
    await page.goto(`${base}/import`);
    await toPreview(page);
    check("re-paste: all 4 rows say Already tracked", (await page.getByText("Already tracked", { exact: true }).count()) === 4);
    check("re-paste: none is ticked", await page.getByText("0 of 4 rows ticked").isVisible());
    check("web storage stays empty", await page.evaluate(() => localStorage.length === 0 && sessionStorage.length === 0));
  } catch (e) {
    check("script ran to the end", false, String(e).split("\n")[0]);
  } finally {
    await browser.close();
  }
  if (failed) process.exitCode = 1;
});
