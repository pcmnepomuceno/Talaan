// Gmail API payload to plain text. The decoder is injected, decode(base64urlData, charset),
// so base64 and charsets are the platform's job (Utilities in Apps Script, Buffer in tests).

function headerValue(payload, name) {
  var wanted = name.toLowerCase();
  var header = (payload.headers || []).find(function (h) {
    return h.name.toLowerCase() === wanted;
  });
  return header ? header.value : "";
}

function charsetOf(part) {
  var found = /charset="?([^";\s]+)/i.exec(headerValue(part, "Content-Type"));
  return found ? found[1].toLowerCase() : "utf-8";
}

var ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", ndash: "–", mdash: "—",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", ntilde: "ñ", Ntilde: "Ñ",
};

var MAX_TEXT = 100000;

// Linear on broken HTML: an unclosed comment, style or script runs to the end, and tag patterns
// never cross another "<". Blocks end a paragraph, cells and <br> end a line. The cap is on the
// text, so a large stylesheet never pushes the message out.
function htmlToText(html) {
  return html
    .replace(/<!--[\s\S]*?(?:-->|$)|<(head|style|script)\b[\s\S]*?(?:<\/\1\s*>|(?=<body\b)|$)/gi, "")
    .replace(/\s+/g, " ")
    .replace(/<\/?(?:p|div|tr|table|ul|ol|li|h[1-6])\b[^<>]*>/gi, "\n\n")
    .replace(/<br\b[^<>]*>|<\/t[dh]\s*>/gi, "\n")
    .replace(/<\/?[a-z!][^<>]*>/gi, "")
    .replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (whole, name) {
      if (name[0] !== "#") return Object.hasOwn(ENTITIES, name) ? ENTITIES[name] : whole;
      var code = Number("0" + name.slice(1)); // "0x41" is hex, "08369" decimal
      var valid = code <= 0x10ffff && (code < 0xd800 || code > 0xdfff);
      return valid ? String.fromCodePoint(code) : whole;
    })
    .replace(/[ \t]+/g, " ")
    .replace(/ ?\n ?/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT);
}

// text/plain if there is any, else stripped text/html. Attachments (filename set) are never read.
// {type: the part used, text, html: the HTML part as sent}.
function bodyPart(payload, decode) {
  var found = { "text/plain": [], "text/html": [] };
  (function walk(part) {
    if (part.filename) return;
    (part.parts || []).forEach(walk);
    if (Object.hasOwn(found, part.mimeType) && part.body && part.body.data) {
      try {
        found[part.mimeType].push(decode(part.body.data, charsetOf(part)));
      } catch (e) {
        // The error can quote the message, so only the part type goes on.
        throw { mimeType: part.mimeType };
      }
    }
  })(payload);
  var plain = found["text/plain"].join("\n").trim();
  var html = found["text/html"].join("\n");
  if (plain) return { type: "text/plain", text: plain, html: html };
  return { type: html ? "text/html" : "none", text: htmlToText(html), html: html };
}

function bodyText(payload, decode) {
  return bodyPart(payload, decode).text;
}
