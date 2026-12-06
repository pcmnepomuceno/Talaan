// Local end-to-end check of the suggestions inbox on the REAL backend. NOT part of package.json or CI.
//
//   NODE_PATH=<dir containing playwright> PW_CHROMIUM=<matching chrome> E2E_API_PORT=8100 E2E_WEB_PORT=3100 node scripts/e2e-inbox.cjs
//
// scripts/local-env.cjs does the setup and the teardown (*_test database only; it prints the test database
// name first). A suggestions:write token is made in the Account UI, read from the show-once field and used
// from node to add one suggestion (like the email script would); it is never printed. Exit code 1 on any FAIL.
// Default the ports before local-env is loaded, so unset variables can never start the API on :8000 or next dev on :3000.
process.env.E2E_API_PORT ??= "8100";
process.env.E2E_WEB_PORT ??= "3100";
const { chromium } = require("playwright");
const { chromiumOptions, withEnv } = require("./local-env.cjs");

let failed = 0;
function check(name, ok, extra = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${extra ? "  " + extra : ""}`);
  if (!ok) failed++;
}

withEnv(async ({ base, apiBase, createInvite }) => {
  const stamp = Date.now();
  const email = `inbox-e2e-${stamp}@example.ph`;
  const password = "Passw0rd!e2e";
  const company = `Inbox E2E Co ${stamp}`;
  const browser = await chromium.launch(chromiumOptions());
  try {
    const page = await (await browser.newContext()).newPage();
    const nav = page.getByRole("navigation", { name: "Main" });
    const call = (method, p, token, body) =>
      fetch(`${apiBase}${p}`, {
        method,
        headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { "content-type": "application/json" } : {}) },
        body: body ? JSON.stringify(body) : undefined,
      });

    // 1. Sign up through the UI
    await page.goto(`${base}/login`);
    await page.getByRole("radio", { name: "Create account" }).check({ force: true });
    await page.getByLabel("Invite code").fill(createInvite("inbox e2e").toLowerCase().replace(/-/g, " "));
    await page.getByLabel("Account name").fill("Inbox E2E");
    await page.getByLabel("Email").fill(email);
    await page.getByLabel("Password", { exact: true }).fill(password);
    await page.getByRole("button", { name: "Create account", exact: true }).click();
    await page.waitForURL(/\/applications/);
    check("nav has an Inbox link with no badge", (await nav.getByRole("link", { name: "Inbox", exact: true }).count()) === 1);

    // 2. A suggestions:write token from the Account UI
    await page.goto(`${base}/account`);
    await page.getByRole("heading", { name: "Access tokens" }).waitFor();
    await page.getByLabel("Name", { exact: true }).fill("inbox e2e");
    await page.getByRole("checkbox", { name: "Add suggestions to my inbox" }).check();
    await page.getByLabel("Your password").fill(password);
    await page.getByRole("button", { name: "Create token" }).click();
    const tokenField = page.getByLabel("Token", { exact: true });
    await tokenField.waitFor();
    const token = await tokenField.inputValue();
    check("token shown once (<redacted>)", /^tlk_[A-Za-z0-9_-]{43}$/.test(token));
    await page.getByRole("button", { name: "Done" }).click();

    // 3. The script adds one new application from node
    const post = await call("POST", "/api/v1/suggestions", token, {
      items: [
        {
          type: "new_application",
          company,
          job_title: "Inbox e2e engineer",
          job_url: `https://example.com/jobs/${stamp}`,
          source: "gmail_script",
          from_domain: "example.com",
          rule_label: "application received",
        },
      ],
    });
    const postBody = await post.json();
    check("POST /suggestions -> created", post.status === 200 && postBody.results?.[0]?.status === "created", `${post.status} ${JSON.stringify(postBody.results)}`);

    // 4. The badge reads 1 (the nav counts on mount, so reload)
    await page.reload();
    const badged = nav.getByRole("link", { name: "Inbox, 1 to review" });
    await badged.waitFor();
    check("badge reads 1", (await badged.textContent()).includes("1"));

    // 5. Accept on /inbox. Load the (empty) applications list first and move by the nav, so the
    // client cache holds that list when the accept happens.
    await page.goto(`${base}/applications`);
    await page.getByText("No applications yet.").waitFor();
    await nav.getByRole("link", { name: /^Inbox/ }).click();
    await page.waitForURL(`${base}/inbox`);
    const card = page.getByRole("article", { name: /Inbox e2e engineer/ });
    await card.waitFor();
    check("card shows type and source", (await card.textContent()).includes("New application") && (await card.textContent()).includes("From example.com, rule: application received"));
    await card.getByRole("button", { name: "Accept" }).click();
    await page.getByText("Added to applications").waitFor();
    await page.getByRole("heading", { name: "Nothing to review" }).waitFor();
    check("toast and empty state after accept", true);
    await nav.getByRole("link", { name: "Inbox", exact: true }).waitFor();
    check("badge hidden after accept", (await nav.getByRole("link", { name: /to review/ }).count()) === 0);

    // 6. The application exists
    // Through the nav link, not page.goto: the client cache must have been dropped by the accept.
    await nav.getByRole("link", { name: "Applications", exact: true }).click();
    await page.waitForURL(`${base}/applications`);
    await page.getByText(company).first().waitFor();
    check("accepted application is in the list", true);

    // 7. The token can add but never read
    const read = await call("GET", "/api/v1/suggestions", token);
    check("token GET /suggestions -> 401", read.status === 401, String(read.status));
  } finally {
    await browser.close();
  }
  console.log(failed ? `\n${failed} check(s) FAILED` : "\nall checks passed");
  if (failed) process.exitCode = 1;
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
