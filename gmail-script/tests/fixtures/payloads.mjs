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

// Platform shapes as HTML-only mail (synthetic values).
const mail = (from, subject, html) => ({
  ...part("text/html", `<html><head><style>td { color: black }</style></head><body>${html}</body></html>`),
  headers: [
    { name: "From", value: from },
    { name: "Subject", value: subject },
    { name: "Content-Type", value: 'text/html; charset="UTF-8"' },
  ],
});
const LINKEDIN = "LinkedIn <jobs-noreply@linkedin.com>";
export const linkedinHtml = mail(
  LINKEDIN,
  "Sam, Your application was sent to Examplia Labs",
  "<table><tr><td>Your application was sent to <b>Examplia Labs</b></td></tr>" +
    '<tr><td><a href="https://www.linkedin.com/comm/jobs/view/1000004">Data Analyst &middot; ' +
    "Examplia Labs &middot; Sample City</a></td></tr></table>",
);
export const linkedinRejectionHtml = mail(
  LINKEDIN,
  "Your application to Data Analyst at Examplia Labs",
  "<h2>Your update from Examplia Labs</h2><p>Data Analyst · Examplia Labs · Sample City</p>" +
    "<p>Unfortunately, we will not be moving forward with your application.</p>",
);
export const jobstreetHtml = mail(
  "JobStreet <noreply@e.jobstreet.com>",
  "Your application was successfully submitted",
  "<div>Hi Sam, your application for <b>Backend Developer</b> was successfully submitted to " +
    '<b>Examplia Labs</b></div><p><a href="https://ph.jobstreet.com/job/1000005/">View job</a></p>',
);
export const indeedHtml = mail(
  "Indeed Apply <indeedapply@indeed.com>",
  "Indeed Application: QA Engineer",
  "<h1>Application submitted</h1><table><tr><td><h2>QA Engineer</h2></td></tr>" +
    "<tr><td>Examplia Labs - Sample City</td></tr></table>" +
    '<a href="https://ph.indeed.com/cmp/Examplia-Labs">Company page</a>',
);
export const kalibrrHtml = mail(
  "Kalibrr <support@kalibrr.com>",
  "Application sent to Product Designer at Examplia Labs!",
  "<h1>Application sent!</h1><p>Your application has been successfully submitted.</p>",
);

// Both versions, where only the HTML names the job.
export const both = (from, subject, text, html) => ({
  mimeType: "multipart/alternative",
  headers: [
    { name: "From", value: from },
    { name: "Subject", value: subject },
  ],
  parts: [part("text/plain", text), part("text/html", `<html><body>${html}</body></html>`)],
});
export const indeedStub = both(
  "Indeed Apply <indeedapply@indeed.com>",
  "Indeed Application: QA Engineer - Remote",
  "Your application has been submitted. Good luck!\n\nContact us: https://support.indeed.com/hc\n\nIndeed, Sample Street",
  "<h1>Application submitted</h1><table><tr><td><h2>QA Engineer - Remote</h2></td></tr>" +
    "<tr><td>Examplia Labs - Sample City</td></tr></table>",
);
