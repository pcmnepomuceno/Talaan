// Synthetic Gmail API payloads (users.messages.get, format=full): body.data is base64url.
const data = (text, encoding = "utf8") => Buffer.from(text, encoding).toString("base64url");

export const part = (mimeType, text, { charset = "UTF-8", encoding, filename = "" } = {}) => ({
  mimeType,
  filename,
  headers: [{ name: "Content-Type", value: `${mimeType}; charset="${charset}"` }],
  body: { data: data(text, encoding) },
});
const multi = (mimeType, ...parts) => ({ mimeType, filename: "", body: { size: 0 }, parts });

export const alternative = multi(
  "multipart/alternative",
  part("text/plain", "Plain: Señora, ₱ >>>???"),
  part("text/html", "<p>HTML version</p>"),
);
export const htmlOnly = part(
  "text/html",
  "<html><head><title>T</title></head><style>p { color: red }</style><body>" +
    "<script>var x = 1;</script><p>Thank you for applying to\n<b>Examplia</b>&nbsp;Labs.</p>" +
    "<div>R&amp;D &lt;team&gt; &#8369; &#x41; &rsquo;s</div>Line<br>Two" +
    "<table><tr><td>Position:</td><td>Tester</td></tr></table></body></html>",
);
export const nested = multi(
  "multipart/mixed",
  multi("multipart/alternative", part("text/plain", "The message")),
  part("text/plain", "ATTACHED NOTES", { filename: "notes.txt" }),
);
export const noData = multi(
  "multipart/alternative",
  { mimeType: "text/plain", filename: "", body: { size: 0 } },
);
export const latin1 = part("text/plain", "Résumé reçu", {
  charset: "ISO-8859-1",
  encoding: "latin1",
});
