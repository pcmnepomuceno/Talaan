// The script may read mail and add labels, never send or delete it (gmail.modify allows both).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const FORBIDDEN =
  /Messages\.(?:send|remove|insert|import)|Threads\.remove|Users\.Settings|Drafts|\.trash\(|\.delete\(|batchDelete|GmailApp|MailApp|(["'])(?:TRASH|SPAM)\1/;
const src = new URL("../src/", import.meta.url);

test("the pattern catches every forbidden call", () => {
  for (const code of [
    'Gmail.Users.Messages.remove("me", id)',
    'Gmail.Users.Messages.insert({}, "me")',
    'Gmail.Users.Messages.import({}, "me")',
    'Gmail.Users.Threads.remove("me", id)',
    'Gmail.Users.Settings.updateVacation({}, "me")',
    'addLabelIds: ["TRASH"]',
    "addLabelIds: ['TRASH']",
    'addLabelIds: ["SPAM"]',
    "addLabelIds: ['SPAM']",
  ]) {
    assert.match(code, FORBIDDEN);
  }
  assert.doesNotMatch('Gmail.Users.Threads.modify({ addLabelIds: ids }, "me", id)', FORBIDDEN);
});

test("no source file can send or delete mail", () => {
  const files = readdirSync(src, { recursive: true }).filter((f) => /\.(?:js|gs)$/.test(f));
  assert.ok(files.includes("sync.js"));
  for (const file of files) {
    const found = FORBIDDEN.exec(readFileSync(new URL(file, src), "utf8"));
    assert.equal(found, null, `${file}: ${found?.[0]}`);
  }
});
