import assert from "node:assert/strict";
import test from "node:test";
import * as f from "./fixtures/messages.mjs";
import { load, plain } from "./load.mjs";

const { classify, toItem, labelsFor } = load();
const item = (msg, match = classify(msg)) => plain(toItem(msg, match));

const WHITELIST = [
  "type", "company", "job_title", "proposed_status", "event_date", "job_url", "source",
  "source_key", "rule_label", "from_domain",
];

test("Role not stated is sent without job_url", () => {
  const match = classify(f.untitledRejection);
  assert.equal(match.jobUrl, "https://examplia.example/jobs/42");
  const sent = item(f.untitledRejection, match);
  assert.equal("job_url" in sent, false);
  assert.equal(sent.job_title, "Role not stated");
});

test("whitelist: exactly these fields", () => {
  assert.deepStrictEqual(item(f.genericConfirmation), {
    type: "new_application",
    company: "Examplia Labs",
    job_title: "Backend Developer",
    proposed_status: "applied",
    event_date: "2026-03-02",
    job_url: "https://examplia.example/careers/backend-developer",
    source: "gmail_script",
    source_key: `gmail:${f.genericConfirmation.id}:generic-applied`,
    rule_label: "Application confirmation (check)",
    from_domain: "examplia.example",
  });
});

test("no subject, body text or address leaves the script", () => {
  const msgs = [f.genericConfirmation, f.rejection, f.interview, f.untitledRejection, f.chatty];
  for (const msg of msgs) {
    const sent = item(msg);
    assert.deepStrictEqual(Object.keys(sent).filter((k) => !WHITELIST.includes(k)), []);
    const json = JSON.stringify(sent);
    assert.doesNotMatch(json, /@|Maria|Santos|recruiter|call you/);
    for (const line of [msg.subject, ...msg.body.split("\n")]) {
      assert.ok(!json.includes(line), line);
    }
  }
});

const match = {
  ruleId: "r",
  label: "L".repeat(80),
  type: "status_change",
  proposedStatus: "rejected",
  company: "C".repeat(199) + "😀tail",
  jobTitle: "T\u0000\ud800" + "t".repeat(300),
  review: true,
};

test("server length limits and text rules hold", () => {
  const sent = item({ ...f.rejection, id: "i".repeat(300) }, match);
  assert.equal(sent.company, "C".repeat(199) + "😀");
  assert.equal(sent.job_title, "T" + "t".repeat(199));
  assert.equal(sent.source_key.length, 200);
  assert.ok(sent.source_key.startsWith("gmail:"));
  assert.equal(sent.rule_label, "L".repeat(52) + " (check)");
  assert.equal(item(f.rejection, { ...match, review: false }).rule_label, "L".repeat(60));
});

test("values the server would reject are omitted", () => {
  for (const jobUrl of [
    undefined,
    "ftp://examplia.example/jobs/1",
    "https://user@examplia.example/jobs/1",
    "https://examplia.example:99999/jobs/1",
    "https://examplia.example/jobs/" + "x".repeat(2000),
  ]) {
    const sent = item({ ...f.rejection, from: "someone@localhost" }, { ...match, jobUrl });
    assert.equal("job_url" in sent, false, String(jobUrl));
    assert.equal("from_domain" in sent, false);
  }
});

test("labels are additive", () => {
  const labels = (proposedStatus, review) => plain(labelsFor({ proposedStatus, review }));
  assert.deepStrictEqual(labels("rejected", true), ["Talaan/Rejected", "Talaan/Review"]);
  assert.deepStrictEqual(labels("applied", false), ["Talaan/Applied"]);
  assert.deepStrictEqual(labels("interviewing", false), ["Talaan/Interview"]);
  // There is no screening label: the review label alone marks the thread.
  assert.deepStrictEqual(labels("screening", true), ["Talaan/Review"]);
});

test("a numeric string date works", () => {
  const msg = { ...f.genericConfirmation, date: String(f.genericConfirmation.date) };
  assert.doesNotThrow(() => toItem(msg, classify(f.genericConfirmation)));
  assert.equal(item(msg).event_date, "2026-03-02");
});
