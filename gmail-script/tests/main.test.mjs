// The Apps Script adapters, run in a vm against fake services: a smoke test of their contracts.
// The real services only exist in the owner's account.
import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const TOKEN = "tln_secret_token_value";
const API = "https://talaan-0rhm.onrender.com/api/v1";
const NAMES = ["Talaan/Applied", "Talaan/Interview", "Talaan/Rejected", "Talaan/Review"];
// Every value is in the palette the Gmail API allows (users.labels, LabelColor).
const COLORS = {
  "Talaan/Applied": { backgroundColor: "#285bac", textColor: "#ffffff" }, // blue
  "Talaan/Interview": { backgroundColor: "#0b804b", textColor: "#ffffff" }, // green
  "Talaan/Rejected": { backgroundColor: "#cc3a21", textColor: "#ffffff" }, // red
  "Talaan/Review": { backgroundColor: "#ffad47", textColor: "#000000" }, // orange
};
const BODY = "Thank you for applying for the Señior Tester position at Examplia Labs.";

const message = (charset = "ISO-8859-1", encoding = "latin1") => ({
  id: "m1",
  threadId: "t1",
  internalDate: String(Date.now() - 60000),
  payload: {
    mimeType: "text/plain",
    headers: [
      { name: "From", value: "careers@examplia.example" },
      { name: "Subject", value: "Thank you for applying" },
      { name: "Content-Type", value: `text/plain; charset=${charset}` },
    ],
    body: { data: Buffer.from(BODY, encoding).toString("base64url") },
  },
});

// Fake globals that record every call. `reply(url)` answers UrlFetchApp.
function world({
  props = { TALAAN_TOKEN: TOKEN },
  pages = [[message()]],
  labels = NAMES,
  triggers = [],
  reply,
  getErrors = [],
} = {}) {
  const calls = [];
  const logs = [];
  const call = (...entry) => calls.push(plain(entry));
  const store = { ...props };
  const answers = reply || ((url) =>
    url.endsWith("/token/self")
      ? [200, { name: "Mail script", scopes: ["suggestions:write"] }]
      : [200, { results: [{ index: 0, status: "created" }] }]);
  const byId = Object.fromEntries(pages.flat().map((m) => [m.id, m]));
  const script = load({
    console: { log: (text) => logs.push(String(text)) },
    Gmail: {
      Users: {
        Messages: {
          list(user, args) {
            call("list", user, args);
            const n = Number(args.pageToken || 0);
            // Gmail leaves `messages` out of an empty answer.
            const page = pages[n]?.length ? { messages: pages[n].map(({ id }) => ({ id })) } : {};
            return n + 1 < pages.length ? { ...page, nextPageToken: String(n + 1) } : page;
          },
          get(user, id, args) {
            call("get", user, id, args);
            if (getErrors.length) throw new Error(getErrors.shift());
            return byId[id];
          },
        },
        Labels: {
          list: () => ({ labels: labels.map((name) => ({ name, id: `L-${name}` })) }),
          create: (resource, user) => call("createLabel", resource, user),
          update: (...args) => call("changeLabel", ...args),
          patch: (...args) => call("changeLabel", ...args),
        },
        Threads: { modify: (resource, user, id) => call("modify", resource, user, id) },
      },
    },
    UrlFetchApp: {
      fetch(url, options) {
        call("fetch", url, options);
        const [status, body] = answers(url);
        return { getResponseCode: () => status, getContentText: () => JSON.stringify(body) };
      },
    },
    Utilities: {
      base64DecodeWebSafe: (data) => {
        if (typeof data !== "string") throw new Error("not a string");
        return Array.from(Buffer.from(data, "base64url"));
      },
      newBlob: (bytes) => ({
        getDataAsString: (charset) => new TextDecoder(charset).decode(Uint8Array.from(bytes)),
      }),
      sleep: (ms) => call("sleep", ms),
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: (ms) => (call("tryLock", ms), true),
        releaseLock: () => call("releaseLock"),
      }),
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (key) => store[key] ?? null,
        setProperty: (key, value) => (call("setProperty", key), (store[key] = value)),
        deleteProperty: (key) => (call("deleteProperty", key), delete store[key]),
      }),
    },
    ScriptApp: {
      AuthMode: { FULL: "FULL" },
      requireAllScopes: (mode) => call("requireAllScopes", mode),
      getProjectTriggers: () => triggers.map((name) => ({ getHandlerFunction: () => name })),
      newTrigger: (name) => ({
        timeBased: () => ({
          everyHours: (hours) => ({ create: () => call("createTrigger", name, hours) }),
        }),
      }),
    },
  });
  const of = (kind) => calls.filter(([k]) => k === kind).map(([, ...rest]) => rest);
  return { script, calls, logs, of, store };
}

test("talaanRun reads, posts and labels through the services", () => {
  const w = world();
  w.script.talaanRun({ triggerUid: "1" });
  const [[user, args]] = w.of("list");
  assert.equal(user, "me");
  assert.match(args.q, / -from:me$/);
  assert.deepStrictEqual(w.of("get"), [["me", "m1", { format: "full" }]]);
  const [[url, options]] = w.of("fetch");
  assert.equal(url, `${API}/suggestions`);
  const { payload, ...rest } = options;
  assert.deepStrictEqual(rest, {
    muteHttpExceptions: true,
    method: "post",
    contentType: "application/json",
    headers: { Authorization: `Bearer ${TOKEN}` },
  });
  assert.equal(JSON.parse(payload).items[0].job_title, "Señior Tester");
  const ids = ["L-Talaan/Applied", "L-Talaan/Review"];
  assert.deepStrictEqual(w.of("modify"), [[{ addLabelIds: ids }, "me", "t1"]]);
  assert.ok(w.store.TALAAN_LAST_COMPLETE);
  assert.deepStrictEqual([w.of("tryLock"), w.of("releaseLock").length], [[[0]], 1]);
});

test("pages are followed, and an empty answer has no messages", () => {
  const w = world({ pages: [[], []] });
  w.script.talaanRun();
  assert.deepStrictEqual(w.of("list").map(([, a]) => a.pageToken), [undefined, "1"]);
  assert.equal(w.of("fetch").length, 0);
  assert.ok(w.store.TALAAN_LAST_COMPLETE);
});

test("an unknown charset is read as UTF-8", () => {
  const w = world({ pages: [[message("x-nonsense", "utf8")]] });
  w.script.talaanDryRun();
  assert.match(w.logs.join("\n"), /Señior Tester/);
});

test("a body that arrives as bytes is read too", () => {
  const raw = message("UTF-8", "utf8");
  // Apps Script bytes are signed.
  raw.payload.body.data = Array.from(Int8Array.from(Buffer.from(BODY, "utf8")));
  const w = world({ pages: [[raw]] });
  w.script.talaanDryRun();
  assert.match(w.logs.join("\n"), /Señior Tester/);
  assert.match(w.logs.at(-1), /^Summary: read 1, unreadable 0, body format bytes\. /);
});

test("talaanDryRun writes nothing anywhere", () => {
  const w = world();
  w.script.talaanDryRun();
  const kinds = new Set(w.calls.map(([kind]) => kind));
  assert.deepStrictEqual([...kinds].sort(), ["get", "list", "releaseLock", "tryLock"]);
  assert.match(w.logs.join("\n"), /Would post /);
  assert.ok(!w.logs.join("\n").includes(TOKEN));
});

test("the dry run can back off too", () => {
  const w = world({ getErrors: ["User-rate limit exceeded"] });
  w.script.talaanDryRun();
  // The backoff, then the usual gap before the next read.
  const [backoff, gap] = w.of("sleep").flat();
  assert.deepStrictEqual([w.of("sleep").length, backoff], [2, 1000]);
  assert.ok(gap > 600 && gap <= 700, `gap ${gap}`); // This test runs on the real clock.
  assert.match(w.logs.join("\n"), /Would post /);
});

test("an HTTP error is an answer, and a refused token escapes", () => {
  const down = world({ reply: () => [503, {}] });
  down.script.talaanRun();
  assert.deepStrictEqual([down.of("fetch").length, down.of("sleep")], [2, [[5000]]]);
  const refused = world({ reply: () => [401, {}] });
  assert.throws(() => refused.script.talaanRun(), /Talaan refused the token \(401\)/);
  assert.equal(refused.of("releaseLock").length, 1);
});

test("talaanSetup checks the token, makes labels and one hourly trigger", () => {
  const w = world({ labels: ["Talaan/Applied"], triggers: ["otherFunction"] });
  w.script.talaanSetup();
  assert.deepStrictEqual(w.calls[0], ["requireAllScopes", "FULL"]);
  assert.deepStrictEqual(w.of("fetch"), [
    [`${API}/token/self`, { muteHttpExceptions: true, headers: { Authorization: `Bearer ${TOKEN}` } }],
  ]);
  assert.deepStrictEqual(
    w.of("createLabel"),
    NAMES.slice(1).map((name) => [{ name, color: COLORS[name] }, "me"]),
  );
  assert.deepStrictEqual(w.of("changeLabel"), []); // The label that was there keeps its color.
  assert.deepStrictEqual(w.of("createTrigger"), [["talaanRun", 1]]);
  assert.ok(w.logs.includes("Token: Mail script"));
  assert.match(w.logs.at(-1), /Failure notifications.*Notify me immediately/);
  assert.ok(!w.logs.join("\n").includes(TOKEN));
});

test("talaanSetup gives all four new labels their color", () => {
  const w = world({ labels: [] });
  w.script.talaanSetup();
  assert.deepStrictEqual(
    w.of("createLabel"),
    NAMES.map((name) => [{ name, color: COLORS[name] }, "me"]),
  );
});

test("a second talaanSetup creates and recolors nothing", () => {
  const w = world({ triggers: ["talaanRun"] });
  w.script.talaanSetup();
  assert.deepStrictEqual([w.of("createLabel"), w.of("changeLabel"), w.of("createTrigger")], [[], [], []]);
  assert.ok(w.logs.includes("Token: Mail script"));
});

test("talaanSetup stops on a token it cannot use", () => {
  for (const [options, error] of [
    [{ reply: () => [401, {}] }, /^Talaan refused the token \(401\)\./],
    [{ reply: () => [403, {}] }, /^Talaan refused the token \(403\)\./],
    [{ reply: () => [503, {}] }, /^Talaan answered HTTP 503\./],
    [{ reply: () => [200, { name: "x", scopes: ["export:read"] }] }, /cannot add suggestions/],
    [{ props: {} }, /TALAAN_TOKEN/],
  ]) {
    const w = world({ labels: [], ...options });
    assert.throws(
      () => w.script.talaanSetup(),
      (e) => error.test(e.message) && !e.message.includes(TOKEN),
      String(error),
    );
    assert.deepStrictEqual([w.of("createLabel"), w.of("createTrigger")], [[], []]);
  }
});

const part = (mimeType, text) => ({ mimeType, body: { data: Buffer.from(text).toString("base64url") } });
const shown = (parts, options = {}) => {
  const raw = { id: "m1", payload: { mimeType: "multipart/alternative", parts } };
  const w = world({ props: { DEBUG_MESSAGE_ID: " m1 " }, pages: [[raw]], ...options });
  w.script.talaanShowText();
  return w;
};
const NUMBERED = Array.from({ length: 45 }, (_, i) => `line ${i + 1}`);
const HTML = '<p>Hello there</p><a class="b" href="https://x.example/p?code=hidden">View job</a>';

test("talaanShowText logs the first 40 lines of one message and only reads", () => {
  const text = ["https://x.example/job", "", ...NUMBERED].join("\r\n\r\n");
  const w = shown([part("text/plain", text)]);
  assert.deepStrictEqual(w.logs, [
    "Message m1, part used: text/plain",
    "https://x.example/job",
    ...NUMBERED.slice(0, 39),
    "Link in the shown text: yes",
    "Link in the HTML part's hrefs: no",
  ]);
  assert.deepStrictEqual(w.of("get"), [["me", "m1", { format: "full" }]]);
  const kinds = new Set(w.calls.map(([kind]) => kind));
  assert.deepStrictEqual([...kinds], ["get"]); // No fetch, label, property write or search.
});

test("talaanShowText chooses the part the rules read, and reports hrefs without printing them", () => {
  assert.deepStrictEqual(shown([part("text/html", HTML)]).logs, [
    "Message m1, part used: text/html",
    "Hello there",
    "View job",
    "Link in the shown text: no",
    "Link in the HTML part's hrefs: yes",
  ]);
  assert.deepStrictEqual(shown([part("text/plain", "Plain words"), part("text/html", HTML)]).logs, [
    "Message m1, part used: text/plain",
    "Plain words",
    "Link in the shown text: no",
    "Link in the HTML part's hrefs: yes",
  ]);
  assert.equal(shown([]).logs[0], "Message m1, part used: none");
  const notALink = shown([part("text/html", '<a data-href="https://x.example/p">View</a>')]);
  assert.equal(notALink.logs.at(-1), "Link in the HTML part's hrefs: no");
});

test("talaanShowText says plainly when it has no message to show", () => {
  const unset = shown([], { props: {} });
  assert.deepStrictEqual(unset.logs, ["Add the script property DEBUG_MESSAGE_ID, then run this again."]);
  assert.deepStrictEqual(unset.calls, []);
  const failed = shown([], { getErrors: ["Hello there"] });
  assert.deepStrictEqual(failed.logs, ["Could not read message m1."]);
});

const SPLIT = {
  TALAAN_TOKEN: TOKEN,
  TALAAN_LAST_COMPLETE: "1",
  TALAAN_RESUME_BEFORE: "1999999999",
  TALAAN_CHAIN_STARTED: "2",
};

test("talaanDryRunOlder searches 30 to 60 days back, whatever the window properties say", () => {
  for (const props of [SPLIT, { TALAAN_TOKEN: TOKEN }]) {
    const w = world({ props });
    w.script.talaanDryRunOlder({ triggerUid: "1" });
    const [[, args]] = w.of("list");
    assert.match(args.q, /\} newer_than:60d older_than:30d -\(.*\) -from:me$/);
  }
  const usual = world({ props: SPLIT });
  usual.script.talaanDryRun();
  assert.match(usual.of("list")[0][1].q, /\} newer_than:\d+d before:1999999999 -\(.*\) -from:me$/);
});

test("talaanDryRunOlder writes nothing anywhere", () => {
  // An unreadable message on a first run is what would reset the window in a real run.
  for (const getErrors of [[], ["gone", "gone"]]) {
    const w = world({ props: SPLIT, getErrors });
    w.script.talaanDryRunOlder();
    const kinds = new Set(w.calls.map(([kind]) => kind));
    kinds.delete("sleep"); // A retried read waits for the gap between reads.
    assert.deepStrictEqual([...kinds].sort(), ["get", "list", "releaseLock", "tryLock"]);
    assert.deepStrictEqual(w.store, SPLIT);
  }
});
