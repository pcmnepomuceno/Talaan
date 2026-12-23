import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const { planWindow, advanceWindow, buildQuery } = load();
const DAY = 86400000;
const NOW = Date.parse("2026-06-01T00:00:00Z");
const days = (gap) => planWindow({ lastComplete: String(NOW - gap * DAY) }, NOW).days;

test("first run reads 30 days", () => {
  assert.deepStrictEqual(plain(planWindow({}, NOW)), { days: 30 });
  assert.equal(planWindow({ lastComplete: "junk" }, NOW).days, 30);
});

test("later runs read 3 days, wider after a gap", () => {
  assert.equal(days(1 / 24), 3);
  assert.equal(days(10), 11);
  assert.equal(days(9.5), 11);
});

test("caps at 60", () => assert.equal(days(90), 60));

test("a cursor adds before:", () => {
  const w = planWindow({ resumeBefore: "1700000000" }, NOW);
  assert.equal(w.before, "1700000000");
  assert.match(buildQuery(w.days, w.before), /newer_than:30d before:1700000000 -\(.*\) -from:me$/);
});

test("a cursor that is not all digits is ignored", () => {
  for (const resumeBefore of ["junk", "1700000000 from:anyone", "-5", "1.5"]) {
    assert.deepStrictEqual(plain(planWindow({ resumeBefore }, NOW)), { days: 30 }, resumeBefore);
  }
});

const at = (day) => NOW + day * DAY;
const stopped = (props, day) =>
  plain(advanceWindow(props, { startedAt: at(day), complete: false, resumeBefore: "1700000000" }));
const completed = (props, day) =>
  plain(advanceWindow(props, { startedAt: at(day), finishedAt: at(day) + 60000, complete: true }));

test("a budget stop remembers where the chain started", () => {
  const first = stopped({ lastComplete: String(at(-1)) }, 0);
  assert.deepStrictEqual(first, {
    lastComplete: String(at(-1)),
    resumeBefore: "1700000000",
    chainStarted: String(at(0)),
  });
  assert.equal(stopped(first, 3).chainStarted, String(at(0)));
});

test("completion records the start, never the finish, and clears the chain", () => {
  assert.deepStrictEqual(completed(stopped({}, 0), 5), { lastComplete: String(at(0)) });
  assert.deepStrictEqual(completed({ lastComplete: "1" }, 2), { lastComplete: String(at(2)) });
});

test("any other stop changes nothing", () => {
  const props = { lastComplete: "1", resumeBefore: "2", chainStarted: "3" };
  assert.deepStrictEqual(plain(advanceWindow(props, { startedAt: at(0), complete: false })), props);
});

test("mail that arrives mid-chain is still covered", () => {
  const chain = stopped(stopped({ lastComplete: String(at(-1)) }, 0), 3);
  const next = at(5) + DAY / 24;
  const { days } = planWindow(completed(chain, 5), next);
  assert.ok(next - days * DAY <= at(1), `${days} days does not reach day 1`);
});
