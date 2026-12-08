// The script may read mail and add labels, never send or delete it (gmail.modify allows both).
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";

const FORBIDDEN = /Messages\.send|Drafts|\.trash\(|\.delete\(|batchDelete|GmailApp|MailApp/;
const src = new URL("../src/", import.meta.url);

test("no source file can send or delete mail", () => {
  const files = readdirSync(src, { recursive: true }).filter((f) => /\.(?:js|gs)$/.test(f));
  assert.ok(files.includes("sync.js"));
  for (const file of files) {
    const found = FORBIDDEN.exec(readFileSync(new URL(file, src), "utf8"));
    assert.equal(found, null, `${file}: ${found?.[0]}`);
  }
});
