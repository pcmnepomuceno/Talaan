import assert from "node:assert/strict";
import test from "node:test";
import { load, plain } from "./load.mjs";

const { planWindow, buildQuery } = load();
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
  assert.match(buildQuery(w.days, w.before), /newer_than:30d before:1700000000 -from:me$/);
});

test("a cursor that is not all digits is ignored", () => {
  for (const resumeBefore of ["junk", "1700000000 from:anyone", "-5", "1.5"]) {
    assert.deepStrictEqual(plain(planWindow({ resumeBefore }, NOW)), { days: 30 }, resumeBefore);
  }
});
