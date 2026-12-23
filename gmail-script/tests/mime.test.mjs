import assert from "node:assert/strict";
import test from "node:test";
import * as f from "./fixtures/payloads.mjs";
import { load } from "./load.mjs";

const { headerValue, charsetOf, htmlToText, bodyPart } = load();
const decode = (data, charset) => new TextDecoder(charset).decode(Buffer.from(data, "base64url"));
const text = (payload) => bodyPart(payload, decode).text;

test("headers are found in any case", () => {
  const payload = { headers: [{ name: "Subject", value: "Hello" }] };
  assert.equal(headerValue(payload, "subject"), "Hello");
  assert.equal(headerValue(payload, "From"), "");
  assert.equal(headerValue({}, "From"), "");
});

test("charset comes from Content-Type, else utf-8", () => {
  assert.equal(charsetOf(f.latin1), "iso-8859-1");
  assert.equal(charsetOf({}), "utf-8");
});

test("multipart/alternative prefers text/plain, decoded as UTF-8", () => {
  assert.match(f.alternative.parts[0].body.data, /[-_]/);
  assert.equal(text(f.alternative), "Plain: Señora, ₱ >>>???");
});

test("a non-UTF-8 charset reaches the decoder", () =>
  assert.equal(text(f.latin1), "Résumé reçu"));

test("HTML only is stripped", () =>
  assert.equal(
    text(f.htmlOnly),
    "Thank you for applying to Examplia Labs.\n\nR&D <team> ₱ A ’s\n\nLine\nTwo\n\nPosition:\nTester",
  ));

test("bad entities are left alone", () =>
  assert.equal(
    htmlToText("&#99999999; &#xD800; &unknown; &constructor;"),
    "&#99999999; &#xD800; &unknown; &constructor;",
  ));

test("attachments are skipped", () => assert.equal(text(f.nested), "The message"));

test("a part with no data is empty", () => assert.equal(text(f.noData), ""));

test("odd mime types do not throw", () => {
  for (const mimeType of ["constructor", "toString", "__proto__"]) {
    assert.doesNotThrow(() => text({ mimeType, body: { data: "eA" } }), mimeType);
  }
});

test("unclosed tags are handled in linear time", () => {
  for (const piece of ["<p", "<!--", "<style", "<script>", "<head>"]) {
    const html = piece.repeat(Math.ceil(3_000_000 / piece.length));
    const start = Date.now();
    htmlToText(html);
    assert.ok(Date.now() - start < 3000, `${piece} took ${Date.now() - start} ms`);
  }
});

const SENTENCE = "Thank you for applying to Examplia Labs.";

test("a large stylesheet does not push the text out", () => {
  const css = ".a { color: red }\n".repeat(Math.ceil(115_000 / 18));
  assert.equal(htmlToText(`<head><style>${css}</style></head><body><p>${SENTENCE}</p>`), SENTENCE);
});

test("large styled markup does not push the text out", () => {
  const cell = '<td style="padding:0;margin:0;font-family:Arial,sans-serif;color:#222">&nbsp;</td>';
  const rows = `<table><tr>${cell.repeat(Math.ceil(116_000 / cell.length))}</tr></table>`;
  assert.match(htmlToText(`${rows}<p>Your application was not successful.</p>`), /not successful\.$/);
});

test("the stripped text is capped", () =>
  assert.equal(htmlToText("<p>" + "x".repeat(150_000)).length, 100_000));
