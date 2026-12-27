// Before/after screenshots for a restyle (stage 4 colors and radius). Light and dark at 390, 1024, 1280. NOT in package.json or CI.
//
//   NODE_PATH=<dir containing playwright> PW_CHROMIUM=<chrome> E2E_API_PORT=8100 E2E_WEB_PORT=3100 node scripts/screens-restyle.cjs before|after
//
// Same setup and teardown as the other screens-* scripts (scripts/local-env.cjs: API on the *_test database,
// `next dev` on free ports). Files land in frontend/.screenshots/stage4/{label}/{theme}-{width}-{name}.png
// (gitignored) and the script rewrites stage4/index.html, which shows before and after side by side per screen.
// A label that already has files is refused unless RESTYLE_OVERWRITE=1, so a "before" set is never replaced by accident.
process.env.E2E_ADMIN_EMAILS = "restyle-admin@example.ph";
const fs = require("node:fs");
const path = require("node:path");
const { chromium } = require("playwright");
const { chromiumOptions, withEnv } = require("./local-env.cjs");
const { PASSWORD, seedAccount } = require("./seed-applications.cjs");

const ROOT = path.resolve(__dirname, "../.screenshots/stage4");
const LABEL = process.argv[2];
if (!["before", "after"].includes(LABEL)) {
  console.error("usage: node scripts/screens-restyle.cjs before|after");
  process.exit(2);
}
const OUT = path.join(ROOT, LABEL);
if (fs.existsSync(OUT) && fs.readdirSync(OUT).length && process.env.RESTYLE_OVERWRITE !== "1") {
  console.error(`${OUT} already has files; refusing to overwrite (RESTYLE_OVERWRITE=1 to force).`);
  process.exit(2);
}
const SIZES = [
  [390, 844],
  [1024, 768],
  [1280, 800],
];
const phtDay = (n = 0) => new Date(Date.now() + 8 * 3600e3 + n * 864e5).toISOString().slice(0, 10);
const NEXT = { name: "Next", exact: true };
const cols = (...c) => c.join("\t");

function writeIndex() {
  const list = (l) => (fs.existsSync(path.join(ROOT, l)) ? fs.readdirSync(path.join(ROOT, l)).filter((f) => f.endsWith(".png")).sort() : []);
  const before = list("before");
  const after = new Set(list("after"));
  const cell = (l, f, has) => (has ? `<a href="${l}/${f}"><img loading="lazy" src="${l}/${f}" alt="${l} ${f}"></a>` : "<em>missing</em>");
  const rows = before
    .map((f) => `<section><h2>${f.replace(".png", "")}</h2><div class="pair"><figure><figcaption>before</figcaption>${cell("before", f, true)}</figure><figure><figcaption>after</figcaption>${cell("after", f, after.has(f))}</figure></div></section>`)
    .join("\n");
  const html = `<!doctype html><meta charset="utf-8"><title>stage 4 before and after</title><style>body{font:14px sans-serif;margin:16px;background:#888}h2{margin:24px 0 4px}.pair{display:flex;gap:12px;align-items:flex-start}figure{margin:0;flex:1;min-width:0}img{max-width:100%;border:1px solid #444}figcaption{font-weight:600}</style><h1>Stage 4: before and after</h1>${rows}`;
  fs.writeFileSync(path.join(ROOT, "index.html"), html);
}

withEnv(async ({ base, apiBase, createInvite }) => {
  fs.mkdirSync(OUT, { recursive: true });
  const admin = await seedAccount({ base, invite: createInvite("restyle"), email: process.env.E2E_ADMIN_EMAILS, generic: 12 });
  const browser = await chromium.launch(chromiumOptions());

  // Data for the account: future interviews (agenda and month), invites, suggestions.
  const boot = await browser.newContext();
  await boot.request.post(`${base}/api/v1/login`, { data: { email: admin.email, password: PASSWORD } });
  const must = async (res, what) => {
    if (!res.ok()) throw new Error(`${what} failed: ${res.status()} ${await res.text()}`);
    return res.json();
  };
  const apps = (await must(await boot.request.get(`${base}/api/v1/applications?limit=100`), "list")).items;
  const pina = apps.find((a) => a.company === "Pinagsama Tech");
  const kala = apps.find((a) => a.company === "Kalayaan Logistics");
  const ivs = (await must(await boot.request.get(`${base}/api/v1/applications/${pina.id}/interviews`), "ivs")).items;
  for (const [n, h, outcome, mode] of [[1, 10, "pending", "online"], [2, 14, "pending", "on_site"], [2, 16, "pending", "async"], [5, 9, "pending", "online"], [8, 11, "pending", "on_site"], [-2, 13, "good", "online"]]) {
    await must(await boot.request.post(`${base}/api/v1/applications/${(n % 2 ? pina : kala).id}/interviews`, { data: { scheduled_at: `${phtDay(n)}T${String(h).padStart(2, "0")}:00:00+08:00`, mode, outcome, interviewer: n % 2 ? "Ana Santos" : null } }), "interview");
  }
  for (const note of ["Ana from the bootcamp", "Kuya Miguel, frontend meetup"]) await must(await boot.request.post(`${base}/api/v1/admin/invites`, { data: { note, expires_in_days: 14, password: PASSWORD } }), "invite");
  const tok = await must(await boot.request.post(`${base}/api/v1/tokens`, { data: { name: "restyle", scopes: ["suggestions:write"], expires_in_days: 30, password: PASSWORD } }), "token");
  // Dismissing one suggestion (for the toast) uses it up, so every theme and width gets a fresh set.
  const addSuggestions = async (tag) => {
    const sug = await fetch(`${apiBase}/api/v1/suggestions`, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${tok.token}` },
      body: JSON.stringify({
        items: [
          { type: "new_application", company: "Dalisay Payments", job_title: "Backend Engineer", job_url: `https://dalisay.example.ph/jobs/${tag}`, source: "gmail_script", from_domain: "dalisay.example.ph", rule_label: "application received" },
          { type: "status_change", company: "Pinagsama Tech", job_title: "Frontend Engineer", proposed_status: "rejected", job_url: `https://pinagsama.example.ph/jobs/${tag}`, source: "gmail_script", from_domain: "pinagsama.example.ph", rule_label: "rejection" },
          { type: "discovered_job", company: "Tala Robotics", job_title: "Embedded Engineer", job_url: `https://tala.example.ph/jobs/${tag}`, source: "job_alert", from_domain: "tala.example.ph", rule_label: "job alert" },
        ],
      }),
    });
    if (!sug.ok) throw new Error("suggestions failed " + sug.status + " " + (await sug.text()));
  };
  await boot.close();

  const email = admin.email;
  const tsv = [
    cols("Company", "Role", "Application Status", "Applied On", "Platform", "Link"),
    cols("Acme Restyle Co", "Engineer", "Submitted", "2026-06-10", "LinkedIn", "https://jobs.example.test/restyle/1"),
    cols("Beta Restyle Co", "Designer", "", "2026-06-11", "", "https://jobs.example.test/restyle/2"),
    cols("Gamma Restyle Co", "Analyst", "Waiting on the hiring manager's decision about the second stage", "10/06/2026", "", "https://jobs.example.test/restyle/3"),
    cols("Delta Restyle Co", "Engineer again", "Submitted", "2026-06-12", "", "https://jobs.example.test/restyle/1"),
  ].join("\n");

  let shots = 0;
  for (const theme of ["light", "dark"]) {
    for (const [width, height] of SIZES) {
      const make = async (login) => {
        const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: theme, reducedMotion: "reduce" });
        if (login) {
          const r = await ctx.request.post(`${base}/api/v1/login`, { data: { email, password: PASSWORD } });
          if (!r.ok()) throw new Error("login failed " + r.status());
        }
        const page = await ctx.newPage();
        const shot = async (name, opts = { fullPage: true }) => {
          await page.waitForTimeout(350);
          await page.screenshot({ path: path.join(OUT, `${theme}-${width}-${name}.png`), ...opts });
          shots++;
          console.log(`${theme}-${width}-${name}`);
        };
        return { ctx, page, shot };
      };
      const view = { fullPage: false };

      // ---- public pages (no session) ----
      {
        const { ctx, page, shot } = await make(false);
        await page.goto(`${base}/login`);
        await page.getByLabel("Email").waitFor();
        await shot("login");
        await page.getByLabel("Email").fill(email);
        await page.getByLabel("Password", { exact: true }).fill("Wrong-pass1!");
        await page.getByRole("button", { name: "Log in", exact: true }).click();
        await page.locator("main [role=alert]").waitFor();
        await shot("login-error");
        await page.goto(`${base}/login`);
        await page.getByRole("radio", { name: "Create account" }).check({ force: true });
        await page.getByLabel("Invite code").waitFor();
        await shot("signup");
        await page.goto(`${base}/reset#restyle-not-a-real-token`);
        await page.getByRole("heading", { level: 1 }).waitFor();
        await shot("reset");
        await page.goto(`${base}/request`);
        await page.getByRole("heading", { level: 1 }).waitFor();
        await shot("request");
        await page.goto(`${base}/privacy`);
        await page.getByRole("heading", { level: 1 }).waitFor();
        await shot("privacy");
        await ctx.close();
      }

      // ---- signed-in screens ----
      const { ctx, page, shot } = await make(true);
      const listReady = () => page.getByRole("list", { name: "Applications" }).waitFor();

      await page.goto(`${base}/applications`);
      await listReady();
      await shot("applications-list");

      // loading skeleton: the list request never answers
      {
        const p2 = await ctx.newPage();
        await p2.route(/\/api\/v1\/applications\?/, () => {});
        await p2.goto(`${base}/applications`);
        await p2.waitForTimeout(900);
        await p2.screenshot({ path: path.join(OUT, `${theme}-${width}-skeleton-list.png`) });
        shots++;
        console.log(`${theme}-${width}-skeleton-list`);
        await p2.close();
      }

      await page.goto(`${base}/applications/${pina.id}`);
      await page.getByRole("list", { name: "Interviews" }).waitFor();
      await shot("application-detail");
      await page.getByRole("button", { name: "Delete" }).first().click();
      await page.getByRole("heading", { name: "Delete this application?" }).waitFor();
      await shot("dialog-delete-application", view);
      await page.getByRole("button", { name: "Cancel" }).click();

      await page.goto(`${base}/applications/new`);
      await page.getByLabel("Job title").waitFor();
      await shot("application-form-new");
      await page.getByRole("button", { name: "Save application" }).click();
      await page.getByText("Enter a job title.").waitFor();
      await shot("application-form-new-errors");

      await page.goto(`${base}/applications/${pina.id}/edit`);
      await page.getByLabel("Job title").waitFor();
      await page.waitForFunction(() => document.querySelector("input")?.value !== "");
      await shot("application-form-edit");
      await page.getByLabel("Company", { exact: true }).fill("Pinagsama Tech Philippines");
      await page.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("heading", { name: "Discard changes?" }).waitFor();
      await shot("dialog-discard-changes", view);

      await page.goto(`${base}/applications/${kala.id}/interviews/new`);
      await page.getByLabel(/Date and time/).waitFor();
      await shot("interview-form-new");
      await page.getByRole("button", { name: "Save interview" }).click();
      await page.getByText("Enter the date and time.").waitFor();
      await shot("interview-form-new-errors");

      await page.goto(`${base}/applications/${pina.id}/interviews/${ivs[0].id}/edit`);
      await page.getByLabel(/Date and time/).waitFor();
      await page.waitForFunction(() => document.querySelector('input[type="datetime-local"]')?.value !== "");
      await shot("interview-form-edit");

      await page.goto(`${base}/interviews`);
      await page.getByRole("radio", { name: "Month" }).waitFor();
      await page.waitForFunction(() => !document.body.innerText.includes("Loading"));
      await shot("interviews-agenda");
      await page.goto(`${base}/interviews?view=month`);
      await page.waitForFunction(() => document.querySelector('[role="grid"]') && !document.querySelector('[role="grid"]').hasAttribute("aria-busy"));
      await shot("interviews-month");

      await page.goto(`${base}/account`);
      await page.getByText(email).waitFor();
      await shot("account");
      await page.getByRole("button", { name: "Delete account" }).first().click();
      await page.getByRole("heading", { name: "Delete your account?" }).waitFor();
      await shot("dialog-delete-account", view);

      await page.goto(`${base}/import`);
      await page.getByLabel("Pasted table").waitFor();
      await shot("import-paste");
      await page.getByLabel("Pasted table").fill(tsv);
      await page.getByRole("button", NEXT).click();
      await page.getByRole("heading", { name: "Match the columns", level: 1 }).waitFor();
      await shot("import-columns");
      await page.getByLabel("Dates like 03/04/2026 are").selectOption("dmy");
      await page.getByRole("button", NEXT).click();
      await page.getByRole("heading", { name: "Match the statuses", level: 1 }).waitFor();
      await shot("import-statuses");
      await page.getByLabel("(blank)", { exact: true }).selectOption("applied");
      await page.getByLabel(/^Waiting on the hiring manager/).selectOption("screening");
      await page.getByRole("button", NEXT).click();
      await page.getByText(/of 4 rows ticked/).waitFor();
      await shot("import-preview");

      await page.goto(`${base}/admin`);
      await page.getByText("Kuya Miguel, frontend meetup").waitFor();
      await shot("admin");

      // Inbox last: accepting one suggestion shows the toast.
      await addSuggestions(`${theme}-${width}`);
      await page.goto(`${base}/inbox`);
      await page.getByRole("article").first().waitFor();
      await shot("inbox");
      await page.getByRole("article").first().getByRole("button", { name: "Dismiss" }).click();
      await page.getByRole("status").first().waitFor();
      await shot("inbox-toast", view);
      await ctx.close();
    }
  }
  await browser.close();
  writeIndex();
  console.log(`${shots} screenshots in ${OUT}; index at ${path.join(ROOT, "index.html")}`);
}).catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
