import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const { postBatch, TALAAN_API, TIME_BUDGET_MS, BATCH } = load();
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

// Fakes that record every call. `replies` answer the POSTs in order; then all are created.
function fakes({ replies = [] } = {}) {
  const seen = { fetches: [], sleeps: [], logs: [] };
  const clock = { t: NOW };
  const deps = {
    fetch(url, options) {
      seen.fetches.push({ url, options: plain(options) });
      const reply = replies.shift() || answer();
      return reply(JSON.parse(options.payload).items);
    },
    log: (text) => seen.logs.push(String(text)),
    now: () => clock.t,
    sleep(ms) {
      seen.sleeps.push(ms);
      clock.t += ms;
    },
  };
  return { deps, seen, clock };
}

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
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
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
