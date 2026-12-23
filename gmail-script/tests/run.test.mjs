import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const { runOnce, postBatch, TALAAN_API, TIME_BUDGET_MS, BATCH } = load();
const NOW = Date.parse("2026-06-01T00:00:00Z");
const TOKEN = "tln_secret_token_value";

const answer = (statuses = []) => (items) => ({
  status: 200,
  body: JSON.stringify({
    results: items.map((_, index) => ({ index, status: statuses[index] || "created" })),
  }),
});
const status = (code) => () => ({ status: code, body: "{}" });
const timeout = () => {
  throw new Error("Timeout: " + TOKEN);
};

// A synthetic Gmail API message; i = 0 is the newest, one minute apart.
const mail = (i, subject, body, threadId = `t${i}`) => ({
  id: `m${i}`,
  threadId,
  internalDate: String(NOW - (i + 1) * 60000),
  payload: {
    mimeType: "text/plain",
    headers: [
      { name: "From", value: "Examplia Careers <careers@examplia.example>" },
      { name: "Subject", value: subject },
    ],
    body: { data: Buffer.from(body).toString("base64url") },
  },
});
const SENTENCE = "Thank you for applying for the Tester position at Examplia Labs.";
const applied = (i, threadId) => mail(i, "Thank you for applying", SENTENCE, threadId);
const rejected = (i, threadId) =>
  mail(i, "Update", "Your application to Examplia Labs was received. Your application was not successful.", threadId);
const unknown = (i) => mail(i, "Hello", "A private note about lunch.");
const untitled = (i) => mail(i, "Thank you for applying to Examplia Labs", "We will be in touch.");
const many = (n, make = applied) => Array.from({ length: n }, (_, i) => make(i));

const LABEL_IDS = {
  "Talaan/Applied": "L1",
  "Talaan/Interview": "L2",
  "Talaan/Rejected": "L3",
  "Talaan/Review": "L4",
};

// Fakes that record every call. `replies` answer the POSTs in order; then all are created.
function fakes({
  messages = [],
  replies = [],
  labels = LABEL_IDS,
  props = {},
  pageSize = 100,
  readMs = 0,
  clock = { t: NOW },
} = {}) {
  const seen = { fetches: [], sleeps: [], logs: [], queries: [], reads: [], labelled: [], writes: [] };
  const store = { TALAAN_TOKEN: TOKEN, ...props };
  const deps = {
    gmail: {
      listIds(query, pageToken) {
        seen.queries.push(query);
        const before = Number(/before:(\d+)/.exec(query)?.[1] ?? Infinity);
        const ids = messages.filter((m) => m.internalDate / 1000 < before).map((m) => m.id);
        const from = Number(pageToken || 0);
        const next = from + pageSize < ids.length ? String(from + pageSize) : undefined;
        return { ids: ids.slice(from, from + pageSize), nextPageToken: next };
      },
      get(id) {
        seen.reads.push(id);
        clock.t += readMs;
        const message = messages.find((m) => m.id === id);
        if (message.flaky && seen.reads.filter((r) => r === id).length === 1) throw new Error("once");
        if (message.broken) throw new Error("cannot read");
        return message;
      },
      labels: () => Object.entries(labels).map(([name, id]) => ({ id, name })),
      addLabels: (threadId, ids) => seen.labelled.push([threadId, plain(ids)]),
    },
    fetch(url, options) {
      seen.fetches.push({ url, options: plain(options) });
      const reply = replies.shift() || answer();
      return reply(JSON.parse(options.payload).items);
    },
    props: {
      get: (key) => store[key] ?? null,
      set(key, value) {
        seen.writes.push(["set", key]);
        store[key] = value;
      },
      remove(key) {
        seen.writes.push(["remove", key]);
        delete store[key];
      },
    },
    log: (text) => seen.logs.push(String(text)),
    now: () => clock.t,
    sleep(ms) {
      seen.sleeps.push(ms);
      clock.t += ms;
    },
    lock: { tryLock: () => true, release: () => {} },
    decode: (data, charset) => new TextDecoder(charset).decode(Buffer.from(data, "base64url")),
  };
  return { deps, seen, clock, store };
}

const run = (options, runOptions) => {
  const f = fakes(options);
  runOnce(f.deps, runOptions);
  return f;
};
const items = (fetch) => JSON.parse(fetch.options.payload).items;
const threads = (seen) => seen.labelled.map(([thread]) => thread);
const summary = (seen) => JSON.parse(seen.logs.at(-1)?.replace(/^[^{]*/, "") || "null");

test("the settings", () => {
  assert.match(TALAAN_API, /^https:\/\/[\w-]+\.onrender\.com\/api\/v1$/);
  assert.deepStrictEqual([TIME_BUDGET_MS, BATCH], [270000, 20]);
});

const ITEMS = [{ company: "Examplia Labs" }, { company: "Examplia" }];
const post = (options) => {
  const f = fakes(options);
  const result = plain(postBatch(f.deps, ITEMS, TOKEN, NOW + TIME_BUDGET_MS));
  return { ...f, result };
};

test("a batch is posted once with the token only in Authorization", () => {
  const { result, seen } = post();
  assert.deepStrictEqual(result, {
    results: [{ index: 0, status: "created" }, { index: 1, status: "created" }],
  });
  assert.equal(seen.fetches.length, 1);
  const [{ url, options }] = seen.fetches;
  assert.equal(url, "https://talaan-0rhm.onrender.com/api/v1/suggestions");
  assert.deepStrictEqual(options, {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: `Bearer ${TOKEN}` },
    payload: JSON.stringify({ items: ITEMS }),
  });
});

test("a 5xx or a thrown fetch is retried once with the same body", () => {
  for (const first of [status(503), timeout]) {
    const { result, seen } = post({ replies: [first] });
    assert.equal(result.results?.length, 2);
    assert.deepStrictEqual(seen.sleeps, [5000]);
    assert.equal(seen.fetches.length, 2);
    assert.equal(seen.fetches[0].options.payload, seen.fetches[1].options.payload);
  }
});

test("a second failure stops without throwing", () => {
  for (const [replies, stop] of [
    [[status(503), status(503)], "HTTP 503"],
    [[timeout, timeout], "no response"],
  ]) {
    const { result, seen } = post({ replies });
    assert.deepStrictEqual(result, { stop });
    assert.equal(seen.fetches.length, 2);
    assert.doesNotMatch(seen.logs.join("\n"), new RegExp(TOKEN));
  }
});

test("a retry needs 70 seconds of budget", () => {
  const f = fakes({ replies: [status(503)] });
  const result = plain(postBatch(f.deps, ITEMS, TOKEN, NOW + 69999));
  assert.deepStrictEqual(result, { stop: "time budget" });
  assert.deepStrictEqual([f.seen.fetches.length, f.seen.sleeps.length], [1, 0]);
});

test("nothing is posted after the budget", () => {
  const f = fakes();
  assert.deepStrictEqual(plain(postBatch(f.deps, ITEMS, TOKEN, NOW)), { stop: "time budget" });
  assert.equal(f.seen.fetches.length, 0);
});

test("429, 413 and 422 are never retried", () => {
  for (const code of [429, 413, 422]) {
    const { result, seen } = post({ replies: [status(code)] });
    assert.deepStrictEqual(result, { stop: `HTTP ${code}` });
    assert.equal(seen.fetches.length, 1);
  }
});

test("401 is one fetch and throws without the token", () => {
  for (const code of [401, 403]) {
    const f = fakes({ replies: [status(code)] });
    assert.throws(
      () => postBatch(f.deps, ITEMS, TOKEN, NOW + TIME_BUDGET_MS),
      (error) => {
        assert.equal(
          error.message,
          `Talaan refused the token (${code}). Create a new token and update TALAAN_TOKEN.`,
        );
        return true;
      },
    );
    assert.equal(f.seen.fetches.length, 1);
  }
});

test("a 200 that is not the expected JSON stops without throwing", () => {
  for (const body of [
    "<html>",
    "null",
    "{}",
    '{"results":{}}',
    '{"results":[]}',
    '{"results":[null,null]}',
    '{"results":[{"index":1,"status":"created"},{"index":0,"status":"created"}]}',
  ]) {
    const { result, seen } = post({ replies: [() => ({ status: 200, body })] });
    assert.deepStrictEqual(result, { stop: "unexpected response" }, body);
    assert.equal(seen.fetches.length, 1);
  }
});

test("labels follow only created, duplicate and already_tracked", () => {
  const replies = [answer(["created", "duplicate", "already_tracked", "rejected", "inbox_full"])];
  const { seen } = run({ messages: many(5), replies });
  assert.deepStrictEqual(seen.labelled, [
    ["t0", ["L1", "L4"]],
    ["t1", ["L1", "L4"]],
    ["t2", ["L1", "L4"]],
  ]);
});

test("no label on a failed or refused POST", () => {
  const failed = run({ messages: many(2), replies: [status(500), status(500)] });
  assert.equal(failed.seen.fetches.length, 2);
  assert.deepStrictEqual(failed.seen.labelled, []);
  const f = fakes({ messages: many(2), replies: [status(401)] });
  assert.throws(() => runOnce(f.deps), (error) => !error.message.includes(TOKEN));
  assert.deepStrictEqual([f.seen.fetches.length, f.seen.labelled, f.seen.writes], [1, [], []]);
});

test("45 matches over several pages make 3 POSTs", () => {
  const { seen } = run({ messages: many(45), pageSize: 10 });
  assert.deepStrictEqual(seen.fetches.map((x) => items(x).length), [20, 20, 5]);
  assert.equal(seen.labelled.length, 45);
  assert.match(seen.queries[0], /newer_than:30d -\(.*\) -from:me$/);
});

test("inbox_full stops the run after its batch", () => {
  const { seen } = run({ messages: many(45), replies: [answer(["created", "inbox_full"])] });
  assert.equal(seen.fetches.length, 1);
  assert.equal(seen.reads.length, 20);
  assert.equal(summary(seen).stopped, "inbox full");
});

test("429 stops the run after one POST", () => {
  const { seen } = run({ messages: many(45), replies: [status(429)] });
  assert.deepStrictEqual([seen.fetches.length, seen.labelled.length], [1, 0]);
});

test("a 503 then a 200 labels the batch", () => {
  const { seen } = run({ messages: many(2), replies: [status(503)] });
  assert.equal(seen.fetches.length, 2);
  assert.deepStrictEqual(threads(seen), ["t0", "t1"]);
});

test("the token is never in a log line, nor is any mail text", () => {
  const messages = [applied(0), unknown(1), { ...applied(2), broken: true }, untitled(3)];
  const { seen } = run({ messages, replies: [timeout, answer(["rejected"])] });
  assert.equal(seen.fetches.length, 2);
  assert.ok(seen.fetches.every((x) => !x.options.payload.includes(TOKEN)));
  const logs = seen.logs.join("\n");
  assert.match(logs, /Could not read message m2/);
  for (const secret of [TOKEN, SENTENCE, "lunch", "We will be in touch", "careers@"]) {
    assert.ok(!logs.includes(secret), secret);
  }
});

test("a later email in a labelled thread is still posted", () => {
  const { seen } = run({ messages: [rejected(0, "same"), applied(1, "same")] });
  assert.equal(seen.fetches.length, 1);
  assert.equal(items(seen.fetches[0]).length, 2);
  assert.deepStrictEqual(seen.labelled, [
    ["same", ["L3", "L4"]],
    ["same", ["L1", "L4"]],
  ]);
});

test("a missing label is logged once and skipped", () => {
  const { ["Talaan/Review"]: _, ...labels } = LABEL_IDS;
  const { seen } = run({ messages: many(3), labels });
  assert.deepStrictEqual(seen.labelled.map(([, ids]) => ids), [["L1"], ["L1"], ["L1"]]);
  assert.deepStrictEqual(seen.logs.filter((l) => l.includes("missing")), [
    "Label Talaan/Review is missing; run talaanSetup to recreate it.",
  ]);
  const none = run({ messages: many(2), labels: {} });
  assert.deepStrictEqual([none.seen.fetches.length, none.seen.labelled], [1, []]);
});

test("a thread that cannot be labelled does not stop the run", () => {
  const f = fakes({ messages: many(25) });
  let calls = 0;
  f.deps.gmail.addLabels = () => {
    calls++;
    throw new Error("quota");
  };
  runOnce(f.deps);
  assert.deepStrictEqual([calls, f.seen.fetches.length], [25, 2]);
  assert.ok(f.seen.logs.includes("Could not label thread t0."));
});

test("the summary counts results, skips and rejected fields", () => {
  const messages = [applied(0), applied(1), unknown(2), untitled(3), { ...applied(4), broken: true }];
  const refuse = () => ({
    status: 200,
    body: JSON.stringify({
      results: [
        { index: 0, status: "created" },
        { index: 1, status: "rejected", errors: [{ field: "company", reason: "x" }, { field: null }] },
      ],
    }),
  });
  const { seen } = run({ messages, replies: [refuse] });
  assert.ok(seen.logs.includes("Rejected items: 1; fields: company, item."));
  assert.deepStrictEqual(summary(seen), {
    read: 4,
    results: { created: 1, rejected: 1 },
    skipped: { not_job: 1, no_title: 1, read_error: 1 },
    stopped: null,
  });
});

test("with no token nothing is read or posted", () => {
  const { seen } = run({ messages: many(1), props: { TALAAN_TOKEN: "" } });
  assert.deepStrictEqual([seen.queries.length, seen.fetches.length], [0, 0]);
  assert.deepStrictEqual(seen.logs, ["TALAAN_TOKEN is not set; nothing to do."]);
});

// The cursor for a message: its time in seconds, plus 1.
const cursor = (i) => String(Math.floor((NOW - (i + 1) * 60000) / 1000) + 1);
const kept = ({ TALAAN_TOKEN, ...rest }) => rest;
const slow = (ms, clock, reply = answer()) => (sent) => {
  clock.t += ms;
  return reply(sent);
};

test("a finished run records when it started and clears the cursor", () => {
  const props = { TALAAN_RESUME_BEFORE: "1999999999", TALAAN_CHAIN_STARTED: String(NOW - 5000) };
  const chain = run({ messages: many(2), props, readMs: 1000 });
  assert.deepStrictEqual(kept(chain.store), { TALAAN_LAST_COMPLETE: String(NOW - 5000) });
  assert.match(chain.seen.queries[0], /before:1999999999/);
  const single = run({ messages: many(2), readMs: 1000 });
  assert.deepStrictEqual(kept(single.store), { TALAAN_LAST_COMPLETE: String(NOW) });
});

test("a later run reads from the last complete run", () => {
  const { seen } = run({ props: { TALAAN_LAST_COMPLETE: String(NOW - 3600000) } });
  assert.match(seen.queries[0], /newer_than:3d -\(.*\) -from:me$/);
});

test("the time guard posts what it read and sets the cursor", () => {
  // 80 s per read: after the third, only the 30 s kept for the last POST are left.
  const messages = [applied(0), applied(1), unknown(2), applied(3)];
  const { seen, store } = run({ messages, readMs: 80000 });
  assert.deepStrictEqual(seen.reads, ["m0", "m1", "m2"]);
  assert.deepStrictEqual(seen.fetches.map((x) => items(x).length), [2]);
  assert.deepStrictEqual(kept(store), {
    TALAAN_RESUME_BEFORE: cursor(2),
    TALAAN_CHAIN_STARTED: String(NOW),
  });
});

test("items that could not be posted are read again", () => {
  const messages = [unknown(0), applied(1), applied(2)];
  const { seen, store } = run({ messages, readMs: 95000 });
  assert.equal(seen.fetches.length, 0);
  assert.equal(store.TALAAN_RESUME_BEFORE, cursor(1));
});

test("no retry without 70 seconds left: a time stop", () => {
  const clock = { t: NOW };
  const replies = [slow(210000, clock, status(503))];
  const { seen, store } = run({ messages: many(25), replies, clock });
  assert.equal(seen.fetches.length, 1);
  assert.equal(store.TALAAN_RESUME_BEFORE, cursor(0));
});

test("a window full of unknown mail still gets finished", () => {
  const messages = [applied(0), ...many(12, unknown).slice(1), applied(12)];
  const clock = { t: NOW };
  const f = fakes({ messages, readMs: 50000, clock });
  for (let runs = 0; runs < 10 && !f.store.TALAAN_LAST_COMPLETE; runs++) {
    runOnce(f.deps);
    clock.t += 3600000;
  }
  assert.equal(f.store.TALAAN_LAST_COMPLETE, String(NOW));
  assert.ok(f.seen.reads.includes("m12"));
  assert.ok(f.seen.fetches.flatMap(items).some((x) => x.source_key.startsWith("gmail:m12:")));
});

test("any other stop writes no property", () => {
  const props = { TALAAN_LAST_COMPLETE: "1", TALAAN_RESUME_BEFORE: "1999999999" };
  for (const replies of [[status(429)], [status(500), status(500)], [answer(["inbox_full"])]]) {
    const { seen } = run({ messages: many(25), replies, props });
    assert.deepStrictEqual(seen.writes, []);
  }
});

const SKIPPING = "Another run is in progress; skipping.";
const lock = (free) => {
  const calls = [];
  return {
    calls,
    tryLock: () => (calls.push("try"), free),
    release: () => calls.push("release"),
  };
};

test("held lock skips: nothing is read, posted or written", () => {
  const f = fakes({ messages: many(1) });
  f.deps.lock = lock(false);
  f.deps.gmail.labels = () => assert.fail("labels were read");
  runOnce(f.deps);
  const { queries, reads, fetches, writes, logs } = f.seen;
  assert.deepStrictEqual([queries, reads, fetches, writes], [[], [], [], []]);
  assert.deepStrictEqual(logs, [SKIPPING]);
  assert.deepStrictEqual(f.deps.lock.calls, ["try"]);
});

test("the lock is released, after a throw too", () => {
  for (const replies of [[], [status(401)]]) {
    const f = fakes({ messages: many(1), replies });
    f.deps.lock = lock(true);
    try {
      runOnce(f.deps);
    } catch {
      assert.deepStrictEqual(f.seen.writes, []);
    }
    assert.deepStrictEqual(f.deps.lock.calls, ["try", "release"]);
  }
});

test("dry run posts nothing, labels nothing and writes nothing", () => {
  const f = fakes({ messages: [...many(21), rejected(21)] });
  f.deps.lock = lock(true);
  f.deps.gmail.labels = () => assert.fail("labels were read");
  runOnce(f.deps, { dryRun: true });
  const { fetches, labelled, writes, logs } = f.seen;
  assert.deepStrictEqual([fetches.length, labelled.length, writes.length], [0, 0, 0]);
  const would = logs.filter((l) => l.startsWith("Would post "));
  assert.equal(would.length, 22);
  assert.match(would[0], /"company":"Examplia Labs","job_title":"Tester".*; labels: Talaan\/Applied, Talaan\/Review$/);
  assert.match(would[21], /; labels: Talaan\/Rejected, Talaan\/Review$/);
  assert.ok(!logs.join("\n").includes(SENTENCE) && !logs.join("\n").includes(TOKEN));
  assert.deepStrictEqual(summary(f.seen).results, { would_post: 22 });
  assert.deepStrictEqual(f.deps.lock.calls, ["try", "release"]);
});

const broken = (i) => ({ ...applied(i), broken: true });
const readsOf = (seen, id) => seen.reads.filter((r) => r === id).length;
const OUTAGE = "too many unreadable messages";
// Applications m0..m(n-1), with those listed in `bad` unreadable.
const withBroken = (n, ...bad) => many(n, (i) => (bad.includes(i) ? broken(i) : applied(i)));
const LATER = { TALAAN_LAST_COMPLETE: String(NOW - 3600000) };
const CHAIN = { TALAAN_RESUME_BEFORE: "1999999999", TALAAN_CHAIN_STARTED: String(NOW - 5000) };

test("an unreadable message is read twice, then skipped", () => {
  const flaky = run({ messages: [{ ...applied(0), flaky: true }] });
  assert.deepStrictEqual([readsOf(flaky.seen, "m0"), flaky.seen.fetches.length], [2, 1]);
  assert.equal(summary(flaky.seen).skipped.read_error, undefined);
  const { seen } = run({ messages: withBroken(4, 0) });
  assert.equal(readsOf(seen, "m0"), 2);
  assert.equal(items(seen.fetches[0]).length, 3);
  assert.match(seen.logs.at(-1), /^Summary: read 3, unreadable 1, /);
  assert.ok(!seen.logs.join("\n").includes(SENTENCE));
});

test("a message that cannot be decoded is unreadable", () => {
  const f = fakes({ messages: [applied(0)] });
  f.deps.decode = () => {
    throw new Error(SENTENCE);
  };
  runOnce(f.deps);
  assert.deepStrictEqual(f.seen.writes, []);
  assert.equal(summary(f.seen).skipped.read_error, 1);
  assert.ok(!f.seen.logs.join("\n").includes(SENTENCE));
});

test("a first run with a failed read starts the 30 days again", () => {
  for (const props of [{}, CHAIN]) {
    const { seen, store } = run({ messages: withBroken(5, 4), props });
    assert.equal(seen.labelled.length, 4);
    assert.equal(summary(seen).stopped, null);
    assert.deepStrictEqual(kept(store), {});
  }
});

test("a first run stopped by time moves the cursor past the unreadable message", () => {
  // 40 s per read, and the unreadable one is read twice: five messages are tried.
  const { seen, store } = run({ messages: withBroken(8, 1), readMs: 40000 });
  assert.equal(summary(seen).stopped, "time budget");
  assert.deepStrictEqual(kept(store), {
    TALAAN_RESUME_BEFORE: cursor(4),
    TALAAN_CHAIN_STARTED: String(NOW),
  });
});

test("the cursor passes a message that was fetched but could not be decoded", () => {
  const messages = many(8);
  messages[4].payload.body.data = "undecodable";
  const f = fakes({ messages, readMs: 40000 });
  const decode = f.deps.decode;
  f.deps.decode = (data, charset) => {
    if (data === "undecodable") throw new Error("bad");
    return decode(data, charset);
  };
  runOnce(f.deps);
  assert.equal(summary(f.seen).stopped, "time budget");
  // Strictly before it: the usual extra second would list it again.
  assert.equal(f.store.TALAAN_RESUME_BEFORE, String(Number(cursor(4)) - 1));
});

test("a later run skips an unreadable message and completes", () => {
  const { store } = run({ messages: withBroken(4, 1), props: LATER });
  assert.deepStrictEqual(kept(store), { TALAAN_LAST_COMPLETE: String(NOW) });
});

test("a run that could read nothing is never complete", () => {
  // The second case is a split pass with one message left.
  for (const [messages, props] of [
    [[broken(0), broken(1)], LATER],
    [[broken(0)], { ...LATER, ...CHAIN }],
  ]) {
    const { seen, store } = run({ messages, props });
    assert.deepStrictEqual([seen.writes, kept(store)], [[], props]);
  }
});

test("more than a quarter unreadable is an outage: reading stops and nothing is written", () => {
  for (const props of [{}, LATER, { ...LATER, ...CHAIN }]) {
    const { seen, store } = run({ messages: withBroken(12, 0, 1, 2), props });
    assert.equal(readsOf(seen, "m8"), 0);
    assert.equal(summary(seen).stopped, OUTAGE);
    assert.equal(seen.labelled.length, 5); // What was read is still posted.
    assert.deepStrictEqual([seen.writes, kept(store)], [[], props]);
  }
});

test("a quarter exactly, or a bad start of fewer than eight reads, goes on", () => {
  for (const bad of [[0, 1], [6, 7]]) {
    const { seen, store } = run({ messages: withBroken(10, ...bad), props: LATER });
    assert.equal(readsOf(seen, "m9"), 1, String(bad));
    assert.deepStrictEqual(kept(store), { TALAAN_LAST_COMPLETE: String(NOW) });
  }
});

test("fewer than eight reads are not an outage: the run completes", () => {
  for (const [n, ...bad] of [[3, 2], [7, 4, 5, 6]]) {
    const { seen, store } = run({ messages: withBroken(n, ...bad), props: LATER });
    assert.equal(summary(seen).stopped, null, `${bad.length} of ${n}`);
    assert.deepStrictEqual(kept(store), { TALAAN_LAST_COMPLETE: String(NOW) });
  }
});

test("eight reads with three unreadable are an outage", () => {
  const { seen } = run({ messages: withBroken(8, 5, 6, 7), props: LATER });
  assert.equal(summary(seen).stopped, OUTAGE);
  assert.deepStrictEqual(seen.writes, []);
});

test("a time stop with fewer than eight reads keeps its cursor", () => {
  // 80 s per read, and the unreadable one is read twice: two messages are tried.
  const { seen, store } = run({ messages: withBroken(8, 0), readMs: 80000 });
  assert.equal(summary(seen).stopped, "time budget");
  assert.equal(store.TALAAN_RESUME_BEFORE, cursor(1));
});

const summaryLine = (seen) => seen.logs.at(-1);

test("the summary counts what was read, what was not, and the body format", () => {
  const none = run({ messages: [broken(0), broken(1)] });
  assert.match(summaryLine(none.seen), /^Summary: read 0, unreadable 2, body format none\. /);
  assert.deepStrictEqual([none.seen.writes, kept(none.store)], [[], {}]);
  const some = run({ messages: [applied(0), unknown(1)] });
  assert.match(summaryLine(some.seen), /^Summary: read 2, unreadable 0, body format string\. /);
  const bytes = fakes({ messages: [applied(0)] });
  bytes.deps.gmail.get = () => {
    const message = applied(0);
    message.payload.body.data = Array.from(Buffer.from(SENTENCE));
    return message;
  };
  bytes.deps.decode = () => {
    throw new Error(SENTENCE);
  };
  runOnce(bytes.deps);
  assert.match(summaryLine(bytes.seen), /^Summary: read 0, unreadable 1, body format bytes\. /);
  assert.ok(!bytes.seen.logs.join("\n").includes(SENTENCE));
});

const failing = (get, decode) => {
  const f = fakes({ messages: [applied(0)] });
  if (get) f.deps.gmail.get = get;
  if (decode) f.deps.decode = decode;
  runOnce(f.deps);
  return f.seen.logs.filter((l) => l.startsWith("Could not read message "));
};
const throwing = (text) => () => {
  throw new Error(text);
};

test("an unreadable message logs one line with its category", () => {
  for (const [text, kind] of [
    ["User-rate limit exceeded.  Retry after 2026-06-01T00:00:10Z", "rate_limit"],
    ["Rate Limit Exceeded", "rate_limit"],
    ["Quota exceeded for quota metric 'Queries'", "rate_limit"],
    ["Too many concurrent requests for user", "rate_limit"],
    ["Service invoked too many times for one day: gmail.", "rate_limit"],
    ["Request failed with code 429", "rate_limit"],
    ["Requested entity was not found.", "not_found"],
    ["Invalid argument", "other"],
  ]) {
    const message = `API call to gmail.users.messages.get failed with error: ${text}`;
    const short = message.replace(/\s+/g, " ").slice(0, 100);
    assert.deepStrictEqual(failing(throwing(message)), [`Could not read message m0: ${kind} (${short})`], text);
  }
  const [line] = failing(throwing(`Bad header Bearer ${TOKEN}`));
  assert.equal(line, "Could not read message m0: other (Bad header Bearer [token])");
});

test("a decode or classify error logs no error message, only the part type", () => {
  const html = applied(0);
  html.payload.mimeType = "text/html";
  assert.deepStrictEqual(failing(() => html, throwing(`rate limit ${SENTENCE}`)), [
    "Could not read message m0: decode_error (text/html)",
  ]);
  const unparsable = () => ({
    id: "m0",
    get payload() {
      throw new Error(SENTENCE);
    },
  });
  assert.deepStrictEqual(failing(unparsable), ["Could not read message m0: other"]);
});

const RATE = "API call to gmail.users.messages.get failed with error: User-rate limit exceeded";

// Message m<i> throws `error` the first `times` times it is read.
const faulty = (n, i, error, times = Infinity, options = {}) => {
  const f = fakes({ messages: many(n), ...options });
  const get = f.deps.gmail.get;
  let thrown = 0;
  f.deps.gmail.get = (id) => {
    const message = get(id);
    if (id === `m${i}` && thrown < times) {
      thrown++;
      throw new Error(error);
    }
    return message;
  };
  runOnce(f.deps);
  return f;
};

test("a rate-limit or server error is retried after 1, 2 and 4 seconds", () => {
  for (const error of [
    RATE,
    "Backend Error",
    "Internal error encountered.",
    "The service is currently unavailable.",
    "Service unavailable",
    "We're sorry, a server error occurred. Please wait a bit and try again.",
    "Request failed with code 502",
  ]) {
    const recovered = faulty(1, 0, error, 3);
    assert.deepStrictEqual(recovered.seen.sleeps, [1000, 2000, 4000], error);
    assert.equal(items(recovered.seen.fetches[0]).length, 1, error);
    assert.equal(readsOf(faulty(1, 0, error).seen, "m0"), 4, error);
  }
});

test("any other error is retried once, without a backoff", () => {
  const { seen } = faulty(2, 0, "Requested entity was not found.");
  assert.deepStrictEqual([readsOf(seen, "m0"), seen.sleeps], [2, [700, 700]]);
});

test("reads are 700 ms apart, and a backoff already covers that gap", () => {
  for (const error of [RATE, "Backend Error"]) {
    assert.deepStrictEqual(faulty(4, 1, error, 1).seen.sleeps, [700, 1000, 700, 700], error);
  }
});

test("time running out during a backoff is a time stop, and the cursor stays before the message", () => {
  // Reading must end 240 s in.
  const second = faulty(2, 1, RATE, Infinity, { readMs: 119500 });
  assert.deepStrictEqual([second.seen.sleeps, readsOf(second.seen, "m1")], [[], 1]);
  assert.equal(summary(second.seen).stopped, "time budget");
  assert.equal(summary(second.seen).skipped.read_error, undefined);
  assert.equal(second.seen.fetches.length, 1);
  assert.equal(second.store.TALAAN_RESUME_BEFORE, cursor(0));
  const first = faulty(1, 0, RATE, Infinity, { readMs: 239500 });
  assert.deepStrictEqual([first.seen.sleeps, first.seen.writes], [[], []]);
  assert.equal(summary(first.seen).stopped, "time budget");
});

test("the gap between reads never runs past the reading time", () => {
  const f = fakes({ messages: many(3) });
  const get = f.deps.gmail.get;
  f.deps.gmail.get = (id) => {
    const message = get(id);
    if (id === "m0") f.clock.t = NOW + 239500; // Reading must end 240 s in.
    return message;
  };
  runOnce(f.deps);
  assert.deepStrictEqual([f.seen.sleeps, f.seen.reads], [[], ["m0", "m1"]]);
  assert.equal(summary(f.seen).stopped, "time budget");
  assert.equal(f.store.TALAAN_RESUME_BEFORE, cursor(1));
});

test("only the dry run says where a no_company or no_title skip came from", () => {
  const nameless = mail(1, "Thank you for applying", "Secret body words.");
  nameless.payload.headers[0].value = "Private Person <hr.person@gmail.com>";
  const messages = [untitled(0), nameless, unknown(2)];
  const skips = (seen) => seen.logs.filter((l) => l.startsWith("Skipped "));
  const dry = run({ messages }, { dryRun: true });
  assert.deepStrictEqual(skips(dry.seen), [
    "Skipped m0: no_title; from_domain examplia.example; rule generic-applied",
    "Skipped m1: no_company; from_domain gmail.com; rule generic-applied",
  ]);
  const logs = dry.seen.logs.join("\n");
  for (const secret of [
    "Thank you",
    "We will be in touch",
    "Secret body",
    "Examplia Labs",
    "Examplia Careers",
    "Private Person",
    "hr.person",
    "careers@",
  ]) {
    assert.ok(!logs.includes(secret), secret);
  }
  assert.deepStrictEqual(skips(run({ messages }).seen), []);
});

test("a rate limit that outlasts the retries stops the run and saves the cursor", () => {
  for (const props of [{}, LATER, { ...LATER, ...CHAIN }]) {
    const { seen, store } = faulty(5, 2, RATE, Infinity, { props });
    assert.equal(summary(seen).stopped, "Gmail rate limit");
    assert.deepStrictEqual([readsOf(seen, "m2"), readsOf(seen, "m3")], [4, 0]);
    assert.equal(seen.labelled.length, 2); // What was read is still posted.
    assert.equal(summary(seen).skipped.read_error, undefined);
    assert.equal(store.TALAAN_RESUME_BEFORE, cursor(1));
    assert.ok(seen.logs.includes("Stopping: Gmail rate limit."));
  }
  // With nothing read at all, the reason is still Gmail's.
  assert.equal(summary(faulty(1, 0, RATE).seen).stopped, "Gmail rate limit");
});

const BACKEND = "Backend Error";
// Each message in `errors` ({m1: text}) always throws its error.
const failingMail = (n, errors, props = {}) => {
  const f = fakes({ messages: many(n), props });
  const get = f.deps.gmail.get;
  f.deps.gmail.get = (id) => {
    const message = get(id);
    if (errors[id]) throw new Error(errors[id]);
    return message;
  };
  runOnce(f.deps);
  return f;
};

test("one email that always meets a server error is skipped, and the run completes", () => {
  // A first run, a later one, the end of a split first run, and the only email there is.
  for (const [n, props] of [[5, {}], [5, LATER], [5, CHAIN], [1, {}], [1, { ...LATER, ...CHAIN }]]) {
    const bad = n === 1 ? "m0" : "m2";
    const { seen, store } = failingMail(n, { [bad]: BACKEND }, props);
    assert.deepStrictEqual([readsOf(seen, bad), seen.labelled.length], [4, n - 1]);
    assert.deepStrictEqual([summary(seen).stopped, summary(seen).skipped], [null, { server_error: 1 }]);
    assert.deepStrictEqual(kept(store), {
      TALAAN_LAST_COMPLETE: props.TALAAN_CHAIN_STARTED || String(NOW),
    });
    assert.ok(seen.logs.includes(`Could not read message ${bad}: server_error (${BACKEND})`));
  }
});

test("a second email that meets a server error stops the run, and nothing is written", () => {
  for (const props of [{}, LATER, { ...LATER, ...CHAIN }]) {
    for (const errors of [
      { m1: BACKEND, m3: BACKEND },
      { m0: BACKEND, m1: BACKEND },
      { m1: BACKEND, m2: "Requested entity was not found.", m3: BACKEND },
    ]) {
      const { seen, store } = failingMail(5, errors, props);
      assert.equal(summary(seen).stopped, "Gmail server error");
      assert.equal(readsOf(seen, "m4"), 0);
      assert.deepStrictEqual([seen.writes, kept(store)], [[], props]);
      assert.equal(seen.labelled.length, errors.m0 ? 0 : errors.m2 ? 1 : 2);
    }
  }
});

test("a skipped server error does not hide other unreadable mail", () => {
  // The first run still starts again for the message that failed in another way.
  const { store } = failingMail(5, { m1: BACKEND, m3: "Invalid argument" });
  assert.deepStrictEqual(kept(store), {});
});

test("only the dry run counts not_job mail by sender domain, the top ten", () => {
  const from = (i, sender) => {
    const message = unknown(i);
    message.payload.headers[0].value = sender;
    return message;
  };
  const senders = [
    ...Array(3).fill("Secret Sender <hr.person@busy.example>"),
    "juan.delacruz",
    "Mail Person <>",
    ...Array.from({ length: 11 }, (_, i) => `x@d${String(i).padStart(2, "0")}.example`).reverse(),
  ];
  const messages = [...senders.map((sender, i) => from(i, sender)), applied(senders.length)];
  const counted = (seen) => seen.logs.filter((l) => l.startsWith("not_job by from_domain: "));
  const dry = run({ messages }, { dryRun: true });
  const singles = Array.from({ length: 8 }, (_, i) => `d0${i}.example 1`).join(", ");
  assert.deepStrictEqual(counted(dry.seen), [
    `not_job by from_domain: busy.example 3, unknown 2, ${singles}`,
  ]);
  const logs = dry.seen.logs.join("\n");
  for (const secret of ["Hello", "lunch", "Secret Sender", "hr.person", "juan.delacruz", "Mail Person", "x@"]) {
    assert.ok(!logs.includes(secret), secret);
  }
  assert.deepStrictEqual(counted(run({ messages }).seen), []);
});

test("repeated runs get past a Gmail quota of 100 reads, without skipping mail", () => {
  const f = fakes({ messages: many(250) });
  const get = f.deps.gmail.get;
  let used = 0;
  f.deps.gmail.get = (id) => {
    if (used >= 100) throw new Error(RATE);
    used++;
    return get(id);
  };
  for (let i = 0; i < 3; i++) {
    used = 0; // A new hour.
    runOnce(f.deps);
  }
  const posted = new Set(f.seen.fetches.flatMap((fetch) => items(fetch).map((item) => item.source_key)));
  assert.equal(posted.size, 250);
  assert.equal(summary(f.seen).stopped, null);
  assert.deepStrictEqual(Object.keys(f.store).sort(), ["TALAAN_LAST_COMPLETE", "TALAAN_TOKEN"]);
});

test("a rate-limit stop whose post failed saves nothing", () => {
  const { seen } = faulty(5, 2, RATE, Infinity, { replies: [answer(["inbox_full", "inbox_full"])] });
  assert.deepStrictEqual([summary(seen).stopped, seen.writes], ["inbox full", []]);
});

test("full reads stay under 90 a minute, and the waiting counts against the time budget", () => {
  const f = fakes({ messages: many(500) });
  const get = f.deps.gmail.get;
  const at = [];
  f.deps.gmail.get = (id) => {
    at.push(f.clock.t);
    return get(id);
  };
  runOnce(f.deps);
  const busiest = Math.max(...at.map((t) => at.filter((u) => u >= t && u < t + 60000).length));
  assert.ok(busiest < 90, `${busiest} reads in a minute`);
  assert.ok(at.at(-1) < NOW + 240000, "no read after the reading time");
  assert.equal(summary(f.seen).stopped, "time budget");
  assert.ok(f.store.TALAAN_RESUME_BEFORE);
});
