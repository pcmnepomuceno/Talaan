// Local end-to-end check of the Account "Access tokens" section on the REAL backend. NOT part of package.json or CI.
//
//   NODE_PATH=<dir containing playwright> PW_CHROMIUM=<matching chrome> E2E_API_PORT=8100 E2E_WEB_PORT=3100 node scripts/e2e-tokens.cjs
//
// scripts/local-env.cjs does the setup and the teardown (*_test database only; it prints the test database
// name first). The token is read from the show-once field and used from node (no Origin header, like a
// script would); it is never printed. Exit code 1 on any FAIL.
// Default the ports before local-env is loaded, so unset variables can never start the API on :8000 or next dev on :3000.
process.env.E2E_API_PORT ??= "8100";
process.env.E2E_WEB_PORT ??= "3100";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { chromiumOptions, withEnv, FRONTEND } = require("./local-env.cjs");

let failed = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failed++;
}

withEnv(async ({ base, apiBase, createInvite }) => {
  const stamp = Date.now();
  const email = `tokens-e2e-${stamp}@example.ph`;
  const password = "Passw0rd!e2e";
  const secrets = []; // never printed
  const browser = await chromium.launch(chromiumOptions());
  try {
    const page = await (await browser.newContext()).newPage();
    const seen = []; // console messages and page errors; only checked for the token, never printed
    page.on("console", (m) => seen.push(m.text()));
    page.on("pageerror", (e) => seen.push(String(e?.stack ?? e)));
    const tokenField = page.getByLabel("Token", { exact: true });
    const call = (method, p, token) =>
      fetch(`${apiBase}${p}`, { method, headers: token ? { authorization: `Bearer ${token}` } : {} });

    // 1. Sign up through the UI and open Account
    await page.goto(`${base}/login`);
    await page.getByRole("radio", { name: "Create account" }).check({ force: true });
    await page.getByLabel("Invite code").fill(createInvite("tokens e2e").toLowerCase().replace(/-/g, " "));
    await page.getByLabel("Account name").fill("Tokens E2E");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.waitForURL(/\/applications/);
    await page.goto(`${base}/account`);
    await page.getByRole("heading", { name: "Access tokens" }).waitFor();
    await page.getByText("No tokens yet.").waitFor();
    check("empty state shown", true);

    // 2. Create a token in the UI and read it from the show-once field
    await page.getByLabel("Name", { exact: true }).fill("e2e script");
    await page.getByRole("checkbox", { name: "Add suggestions to my inbox" }).check();
    await page.getByRole("checkbox", { name: "Read my export" }).check();
    await page.getByLabel("Your password").fill(password);
    await page.getByRole("button", { name: "Create token" }).click();
    await tokenField.waitFor();
    const token = await tokenField.inputValue();
    secrets.push(token);
    check("token shown once (<redacted>)", /^tlk_[A-Za-z0-9_-]{43}$/.test(token));
    check("'You won't be able to see this again.' visible", await page.getByText("You won't be able to see this again.").isVisible());
    const row = page.getByRole("list", { name: "Your tokens" }).getByRole("listitem").filter({ hasText: "e2e script" });
    await row.waitFor();
    check("list row shows the last four, not the token", (await row.textContent()).includes(`…${token.slice(-4)}`) && !(await row.textContent()).includes(token));

    // 3. The token works from a script
    const me = await call("GET", "/api/v1/token/self", token);
    const meBody = await me.json();
    check("GET /token/self -> 200 with the name", me.status === 200 && meBody.name === "e2e script", String(me.status));
    const exp = await call("POST", "/api/v1/export?format=json", token);
    check("POST /export?format=json -> 200", exp.status === 200, String(exp.status));
    check("a request without a token -> 401", (await call("GET", "/api/v1/token/self")).status === 401);

    // 4. Done clears it
    await page.getByRole("button", { name: "Done" }).click();
    await tokenField.waitFor({ state: "detached" });
    check("Done removes the token from the page", !(await page.content()).includes(token));
    check("nothing in web storage or the URL", !(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }))).includes(token) && !page.url().includes(token));
    await page.reload();
    await page.getByRole("heading", { name: "Access tokens" }).waitFor();
    await row.waitFor();
    check("after reload the row has no token", !(await page.content()).includes(token));

    // 5. Revoke it in the UI
    await row.getByRole("button", { name: "Revoke token, e2e script" }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByText("Revoke this token?").waitFor();
    await dialog.getByRole("button", { name: "Revoke token", exact: true }).click();
    await page.getByText("Token revoked.").waitFor();
    await row.getByText("Revoked", { exact: true }).waitFor();
    check("row shows Revoked and no Revoke button", (await row.getByRole("button", { name: /Revoke token/ }).count()) === 0);
    const after = await call("GET", "/api/v1/token/self", token);
    check("revoked token -> 401", after.status === 401, String(after.status));
    check("revoked token on export -> 401", (await call("POST", "/api/v1/export?format=json", token)).status === 401);

    check("no console message or page error contains the token", !secrets.some((t) => seen.some((m) => m.includes(t))));

    // 6. The token is in no server log
    const logs = ["api.log", "web.log"].map((f) => fs.readFileSync(path.join(FRONTEND, ".screenshots/logs", f), "utf8"));
    check("the token appears in neither api.log nor web.log", !secrets.some((s) => logs.some((l) => l.includes(s))));
  } finally {
    await browser.close();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
  if (failed) process.exitCode = 1;
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
