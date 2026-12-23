import assert from "node:assert/strict";
import test from "node:test";
import * as f from "./fixtures/messages.mjs";
import * as p from "./fixtures/payloads.mjs";
import { load, plain } from "./load.mjs";

const { RULES, classify, buildQuery, htmlToText, toItem, readMessage, INDEED_LINK } = load();
const all = RULES.map((r) => ({ ...r, enabled: true }));

const check = (msg, expected, rules = all) => {
  const got = plain(classify(msg, rules));
  const picked = got && Object.fromEntries(Object.keys(expected).map((k) => [k, got[k]]));
  assert.deepStrictEqual(picked, expected);
};

const confirmation = (jobTitle) => ({
  type: "new_application",
  proposedStatus: "applied",
  company: "Examplia Labs",
  jobTitle,
  review: false,
});
for (const [name, msg, title] of [
  ["JobStreet", f.jobstreet, "Backend Developer"],
  ["LinkedIn", f.linkedin, "Data Analyst"],
  ["Indeed", f.indeed, "QA Engineer"],
  ["Kalibrr", f.kalibrr, "Product Designer"],
]) {
  test(`${name} confirmation`, () => check(msg, confirmation(title)));
}

const generic = { company: "Examplia Labs", jobTitle: "Backend Developer", review: true };
const applied = { type: "new_application", proposedStatus: "applied", ...generic };

test("generic confirmation needs review", () =>
  check(f.genericConfirmation, {
    ...applied,
    jobUrl: "https://ph.jobstreet.com/job/1000073",
  }, RULES));

test("rejection is not a confirmation", () => {
  check(f.linkedinRejection, {
    type: "status_change",
    proposedStatus: "rejected",
    company: "Examplia Labs",
    jobTitle: "Data Analyst",
    review: false,
  });
  check(f.rejection, { type: "status_change", proposedStatus: "rejected", ...generic }, RULES);
});

test("interview invite", () =>
  check(f.interview, { type: "status_change", proposedStatus: "interviewing", ...generic }, RULES));

test("polite wording stays a confirmation", () => {
  check(f.politeConfirmation, applied, RULES);
});

test("untitled rejection and interview", () => {
  const untitled = { company: "Examplia Labs", jobTitle: "Role not stated", review: true };
  check(f.untitledRejection, { proposedStatus: "rejected", ...untitled });
  check(f.untitledInterview, { proposedStatus: "interviewing", ...untitled });
});

test("untitled confirmation is skipped", () =>
  check(f.untitledConfirmation, { skip: "no_title" }, RULES));

const from = (address) => ({ ...f.personalSender, from: address });

test("a sender's name is never the company", () => {
  const expected = { company: "Examplia", review: true };
  check(f.personalSender, expected, RULES);
  check(f.personalSender, expected, all.map((r) => ({ ...r, review: false })));
});

test("with no company in the text, the sender domain names it", () => {
  for (const [domain, company] of [
    ["careers.examplia.com.ph", "Examplia"],
    ["mail.examplia.com", "Examplia"],
    ["examplia.co.uk", "Examplia"],
    ["examplia.net.ph", "Examplia"],
    ["examplia.ph", "Examplia"],
    ["Examplia-Labs.io", "Examplia-labs"],
  ]) {
    check(from(`Maria Santos <hr@${domain}>`), { company, review: true }, RULES);
  }
  for (const address of ["Maria Santos <hr@localhost>", "hr@com.ph", "hr@[192.168.0.1]", "Maria Santos"]) {
    check(from(address), { skip: "no_company" }, RULES);
  }
});

test("job board, ATS, mailer and free-mail domains never name the company", () => {
  const names = (
    "linkedin jobstreet seek jobsdb indeed indeedemail kalibrr " +
    "greenhouse greenhouse-mail lever workday myworkday myworkdayjobs smartrecruiters jobvite " +
    "ashby ashbyhq bamboohr workable workablemail icims taleo successfactors recruitee breezy " +
    "teamtailor applytojob sendgrid amazonses mailgun mandrillapp mcsv sparkpostmail " +
    "gmail googlemail yahoo ymail outlook hotmail live icloud me aol proton protonmail gmx zoho"
  ).split(" ");
  const real = [
    "greenhouse.io", "us.greenhouse-mail.io", "hire.lever.co", "examplia.breezy.hr",
    "yahoo.com.ph", "linkedin.com", "jobstreet.com.ph",
  ];
  for (const domain of [...names.map((n) => `mail.${n}.com`), ...real]) {
    const got = plain(classify(from(`Maria Santos <x@${domain}>`), RULES));
    assert.equal(got?.skip, "no_company", domain);
  }
  check(f.platformNoCompany, { skip: "no_company" });
});

test("a company in the text is used whatever the sender domain", () => {
  for (const domain of ["gmail.com", "greenhouse.io", "sendgrid.net"]) {
    const msg = { ...from(`Maria Santos <x@${domain}>`), subject: "Your application to Examplia Labs" };
    check(msg, { company: "Examplia Labs" }, RULES);
  }
});

test("alerts and newsletters are ignored", () => {
  assert.equal(classify(f.jobAlert, all), null);
  assert.equal(classify(f.newsletter, all), null);
});

test("unproven platform rules ship disabled", () => {
  for (const r of RULES.filter((r) => r.platform)) {
    if (r.basis === null) assert.equal(r.enabled, false, `${r.id} has no basis`);
    if (r.enabled) assert.ok(r.basis, `${r.id} is enabled without a basis`);
  }
  for (const r of RULES.filter((r) => !r.platform)) {
    assert.deepStrictEqual([r.enabled, r.review], [true, true], r.id);
  }
});

test("query limits reading to candidates", () => {
  const q = buildQuery(3);
  assert.match(q, /\bnewer_than:3d\b/);
  assert.deepStrictEqual(q.match(/from:[^ {}]+/g), [
    "from:jobstreet.com",
    "from:jobstreet.com.ph",
    "from:jobs-noreply@linkedin.com",
    "from:indeedapply@indeed.com",
    "from:kalibrr.com",
    "from:me",
  ]);
  assert.match(q, /subject:application/);
  assert.doesNotMatch(q, /before:/);
  assert.match(q, / -from:me$/);
  assert.match(buildQuery(30, "1700000000"), / -from:me$/);
  assert.match(buildQuery(30, "1700000000"), /\bbefore:1700000000\b/);
});

test("generic rules split 'application to <title> at <company>'", () =>
  check(
    { ...f.linkedinRejection, from: f.rejection.from },
    { company: "Examplia Labs", jobTitle: "Data Analyst", review: true },
    RULES,
  ));

const NOT_SENT = "Your application was not successful.";
const mail = (subject, body) => ({ ...f.noCompany, subject, body });

test("company stops where the name stops", () => {
  const tail =
    "Thank you for applying for the Backend Developer position at Examplia Labs and our recruiter Maria Santos will call you soon";
  check(mail("Thank you", tail), { company: "Examplia Labs" }, RULES);
  const dashed = mail("Your application with Examplia Labs - Maria Santos", NOT_SENT);
  check(dashed, { company: "Examplia Labs" }, RULES);
});

test("table cells do not run into the company", () => {
  const html =
    `<p>${NOT_SENT}</p><table><tr><td>Thank you for applying to Examplia Labs</td>` +
    "<td>Contact: maria.santos@examplia.example</td></tr></table>";
  check(mail("Update", htmlToText(html)), { company: "Examplia Labs" }, RULES);
});

test("table cells do not run into the title", () => {
  const html =
    "<p>Thank you for applying to Examplia Labs.</p><table><tr><td>Position: Tester</td>" +
    "<td>Recruiter: Maria Santos maria@examplia.example</td></tr></table>";
  check(mail("Update", htmlToText(html)), { jobTitle: "Tester" }, RULES);
  const split = html.replace("Position: Tester</td>", "Position:</td><td>Tester</td>");
  check(mail("Update", htmlToText(split)), { jobTitle: "Tester" }, RULES);
});

test("real names survive the cut", () => {
  for (const name of [
    "Smith and Co",
    "ePLDT",
    "Bank of the Philippine Islands",
    "7-Eleven",
    "Johnson & Johnson",
  ]) {
    check(mail(`Thank you for applying to ${name}`, NOT_SENT), { company: name }, RULES);
  }
});

test("names are capped and never hold an address or link", () => {
  const words = "Q B C D E F G H I J K L M N";
  check(mail(`Thank you for applying to ${words}`, NOT_SENT), { company: "Q B C D E F G H" }, RULES);
  check(
    mail("Thank you for applying to Examplia Labs", `Position: ${words}\n${NOT_SENT}`),
    { jobTitle: "Q B C D E F G H I J K L" },
    RULES,
  );
  for (const bad of ["Maria@examplia.example", "HTTPS://examplia.example"]) {
    check(mail(`Thank you for applying to ${bad}`, NOT_SENT), { company: "Examplia" }, RULES);
  }
});

test("a paragraph without punctuation does not swallow the next one", () => {
  const html =
    "<p>If you have questions reply here</p>" +
    "<p>We have decided to move forward with other candidates for the Tester role at Examplia Labs.</p>";
  check(mail("Update", htmlToText(html)), { proposedStatus: "rejected" }, RULES);
});

test("a job board or tracking system is never the company", () => {
  for (const name of [
    "JobStreet", "JobStreet by SEEK", "SEEK", "LinkedIn", "Indeed", "Kalibrr", "Workable",
    "Greenhouse", "Lever", "Workday", "SmartRecruiters",
  ]) {
    check(mail(`Thank you for applying to ${name}`, NOT_SENT), { skip: "no_company" }, RULES);
  }
});

test("titles keep their lowercase words", () => {
  for (const title of [
    "Software engineer",
    "software engineer",
    "C++ developer",
    "Specialist in Marketing",
  ]) {
    const msg = mail("Thank you for applying to Examplia Labs", `Position: ${title}`);
    check(msg, { jobTitle: title }, RULES);
  }
});

test("a leading job board word is not a company", () => {
  for (const name of ["Indeed Apply", "JobStreet Philippines", "MyWorkday", "LinkedIn Jobs"]) {
    check(mail(`Thank you for applying to ${name}`, NOT_SENT), { skip: "no_company" }, RULES);
  }
  check(mail("Thank you for applying to Leverage", NOT_SENT), { company: "Leverage" }, RULES);
});

const link = (msg, url, rules) =>
  classify({ ...msg, body: `${msg.body}\nSee ${url}.` }, rules).jobUrl;

test("only a rule with its own link pattern keeps jk", () => {
  const keeps = all.map((r) =>
    r.id === "indeed-applied" ? { ...r, extract: { ...r.extract, link: INDEED_LINK } } : r,
  );
  const noLinks = { ...f.indeed, body: f.indeed.body.replace(/\nhttps.*/g, "") };
  const viewjob = "https://ph.indeed.com/viewjob?from=mail&jk=abc123&tk=secret#x";
  assert.equal(link(noLinks, viewjob, keeps), "https://ph.indeed.com/viewjob?jk=abc123");
  assert.equal(link(noLinks, "https://ph.indeed.com/viewjob?tk=secret", keeps), undefined);
  assert.equal(link(noLinks, "https://other.example/viewjob?jk=abc123", keeps), undefined);
  const generic = { ...f.genericConfirmation, from: f.indeed.from, body:
    "Thank you for applying for the Tester position at Examplia Labs." };
  assert.equal(link(generic, viewjob, RULES), undefined);
  assert.equal(link(generic, "https://ph.indeed.com/jobs/9?jk=abc123", RULES), undefined);
});

const said = (body) => mail("Your application to Examplia Labs", body);

test("a condition inside a sentence does not hide it", () => {
  for (const [body, proposedStatus] of [
    ["We thought you should hear it from us directly: we have decided to move forward with other candidates.", "rejected"],
    ["Even if this is not the news you hoped for, we will not be moving forward with your application.", "rejected"],
    ["As you should have seen on our site, we would like to invite you to an interview next week.", "interviewing"],
  ]) {
    check(said(body), { proposedStatus }, RULES);
  }
});

test("a sentence that starts with a condition says nothing yet", () => {
  for (const opener of ["If", "Should you be", "Once", "When", "Unless", "In case"]) {
    const body = `${opener} shortlisted, we would like to invite you to an interview.`;
    assert.equal(classify(said(body), RULES), null, body);
  }
  const body = "Unless you hear from us in 14 days, your application was not successful.";
  assert.equal(classify(said(body), RULES), null, body);
});

test("a new line that starts with a condition is its own statement", () => {
  const body = "Hi Sam,\nIf shortlisted, we would like to invite you to an interview";
  assert.equal(classify(said(body), RULES), null);
});

test("two jobs behind one tracker never share a job_url", () => {
  for (const id of ["1", "2"]) {
    const url = `https://click.mailer.example/jobs/open?u=${id}`;
    const msg = { ...f.rejection, body: `${f.rejection.body}\nSee ${url}.` };
    assert.equal("job_url" in plain(toItem(msg, classify(msg, RULES))), false, url);
  }
});

test("when and once are conditions only when they look ahead", () => {
  for (const [body, proposedStatus] of [
    ["When we reviewed your application, we decided to move forward with other candidates.", "rejected"],
    ["Once again, thank you for applying.", "applied"],
  ]) {
    const msg = said(`${body}\nPosition: Tester`);
    check(msg, { proposedStatus }, RULES);
  }
  for (const body of [
    "Once we have received your application, we will contact you.",
    "When your application was not successful, we'll write to you.",
    "When your application was not successful, we’ll write to you.",
    "Once your application has been received, you may hear from us.",
    "When your application was unsuccessful, we might say why.",
    "Once we've received your application, you would get a reference.",
  ]) {
    assert.equal(classify(said(body), RULES), null, body);
  }
});

test("a title of filler words is no title", () => {
  const url = "https://ph.jobstreet.com/job/1000042";
  for (const title of ["open", "a", "this position", "The Open Role", "job opportunity", "vacancy."]) {
    const body = `Position: ${title}\n${url}`;
    const subject = "Thank you for applying to Examplia Labs";
    check(mail(subject, body), { skip: "no_title" }, RULES);
    const rejected = mail(subject, `${body}\n${NOT_SENT}`);
    check(rejected, { proposedStatus: "rejected", jobTitle: "Role not stated" }, RULES);
    assert.equal("job_url" in plain(toItem(rejected, classify(rejected, RULES))), false);
  }
  const open = said("Thank you for applying for the open position.");
  check(open, { skip: "no_title" }, RULES);
  const real = said("Thank you for applying.\nPosition: Open Source Engineer");
  check(real, { jobTitle: "Open Source Engineer" }, RULES);
});

test("more free-mail and mailer domains never name the company", () => {
  for (const domain of [
    "pm.me", "msn.com", "mail.com", "eu.mail.com", "zohorecruit.com", "zohomail.com",
    "rocketmail.com", "yahoo.com.ph", "outlook.com", "hotmail.com", "live.com", "icloud.com",
    "proton.me", "protonmail.com", "aol.com", "gmx.net", "mail.sendgrid.net", "mailchimp.com",
    "mail1.mcsv.net", "mail2.rsgsv.net", "x.mailchimpapp.net", "mcdlv.net", "x.list-manage.com",
    "mailchi.mp", "amazonses.com", "us-west-2.amazonses.com", "mg.mailgun.org", "mailgun.net",
    "mandrillapp.com", "mandrill.com", "constantcontact.com", "in.ccsend.com", "hubspot.com",
    "bf1.hubspotemail.net", "x.hs-send.com", "hubspotlinks.com", "mailjet.com", "x.mjt.lu",
    "postmarkapp.com", "pm.mtasv.net", "brevo.com", "sendinblue.com", "a.sendibm1.com",
    "sparkpost.com", "e.sparkpostmail.com",
  ]) {
    const got = plain(classify(from(`Maria Santos <x@${domain}>`), RULES));
    assert.equal(got?.skip, "no_company", domain);
  }
  for (const domain of ["examplia.me", "examplia.live", "mail.examplia.com", "examplia.pm"]) {
    check(from(`x@${domain}`), { company: "Examplia" }, RULES);
  }
});

test("once again and once more are not conditions", () => {
  for (const opener of ["Once again", "Once more"]) {
    const body =
      "Thank you for applying for the Tester position at Examplia Labs.\n" +
      `${opener}, we regret that we will not be moving forward with your application.`;
    check(said(body), { proposedStatus: "rejected" }, RULES);
  }
});

test("May the month is not a possibility word", () => {
  const body = "When we met in May, we had already decided to move forward with other candidates.";
  check(said(body), { proposedStatus: "rejected" }, RULES);
  const maybe = "When your application was not successful, you may hear why.";
  assert.equal(classify(said(maybe), RULES), null);
});

// The shapes written from the owner's examples, checked with the rules as shipped.
const decode = (data, charset) => new TextDecoder(charset).decode(Buffer.from(data, "base64url"));
const fromPayload = (payload) => {
  const read = plain(readMessage({ payload }, decode));
  return { ...f.rejection, from: read.from, subject: read.subject, body: read.body, html: read.html };
};
const sent = (msg) => {
  const match = classify(msg);
  return match && !match.skip ? plain(toItem(msg, match)) : plain(match);
};
// What a platform confirmation or rejection posts.
const posts = (msg, ruleId, expected) => {
  const item = sent(msg);
  const fields = ["company", "job_title", "proposed_status", "job_url"];
  const got = Object.fromEntries(fields.map((k) => [k, item?.[k]]));
  assert.deepStrictEqual(got, { job_url: undefined, ...expected });
  assert.equal(item.source_key, `gmail:${msg.id}:${ruleId}`);
  assert.doesNotMatch(item.rule_label, /check/);
  assert.doesNotMatch(JSON.stringify(item), /Sam\b|Sample City/);
};
const basis = (id) => RULES.find((r) => r.id === id).basis;
// Whether the Gmail search of buildQuery would list the message.
const selected = (msg) => {
  const address = msg.from.replace(/>$/, "").split("<").pop();
  const domain = address.split("@").pop();
  const terms = /^\{([^}]*)\}/.exec(buildQuery(3))[1].split(" ");
  return terms.some((term) => {
    const [key, value] = term.split(":");
    if (key === "from") return [address, domain].includes(value) || domain.endsWith(`.${value}`);
    return new RegExp(`\\b${value}\\b`, "i").test(msg.subject);
  });
};
const analyst = { company: "Examplia Labs", job_title: "Data Analyst" };

test("LinkedIn confirmation as sent, with or without the name in the subject", () => {
  const applied = { ...analyst, proposed_status: "applied" };
  const view = "https://www.linkedin.com/jobs/view/1000001/";
  posts(f.linkedin, "linkedin-applied", { ...applied, job_url: view });
  const comm = "https://www.linkedin.com/jobs/view/1000002/";
  posts(f.linkedinNamed, "linkedin-applied", { ...applied, job_url: comm });
  posts(fromPayload(p.linkedinHtml), "linkedin-applied", applied);
  assert.equal(basis("linkedin-applied"), "owner-example:linkedin-confirmation");
});

test("LinkedIn rejection as sent beats the confirmation", () => {
  const rejected = { ...analyst, proposed_status: "rejected" };
  const view = "https://www.linkedin.com/jobs/view/1000003/";
  posts(f.linkedinRejection, "linkedin-rejected", { ...rejected, job_url: view });
  posts(fromPayload(p.linkedinRejectionHtml), "linkedin-rejected", rejected);
  const both = { ...f.linkedinRejection, subject: f.linkedin.subject };
  assert.equal(sent(both).proposed_status, "rejected");
  assert.equal(basis("linkedin-rejected"), "owner-example:linkedin-rejection");
});

test("LinkedIn rules read only the jobs address", () => {
  const other = { ...f.linkedin, from: "Maria Santos <messages-noreply@linkedin.com>" };
  assert.equal(classify(other), null);
});

test("JobStreet confirmation as sent", () => {
  const applied = { company: "Examplia Labs", job_title: "Backend Developer", proposed_status: "applied" };
  const url = "https://ph.jobstreet.com/job/1000005/";
  posts(f.jobstreet, "jobstreet-applied", { ...applied, job_url: url });
  posts(f.jobstreetDamaged, "jobstreet-applied", applied);
  posts(fromPayload(p.jobstreetHtml), "jobstreet-applied", applied);
  assert.equal(basis("jobstreet-applied"), "owner-example:jobstreet-confirmation");
});

test("Indeed confirmation as sent, without a job link", () => {
  const applied = { company: "Examplia Labs", job_title: "QA Engineer", proposed_status: "applied" };
  for (const msg of [f.indeed, f.indeedSpaced, fromPayload(p.indeedHtml)]) {
    posts(msg, "indeed-applied", applied);
  }
  assert.equal(basis("indeed-applied"), "owner-example:indeed-confirmation");
});

test("Kalibrr confirmation as sent, split on the last 'at'", () => {
  const applied = { company: "Examplia Labs", job_title: "Product Designer", proposed_status: "applied" };
  posts(f.kalibrr, "kalibrr-applied", applied);
  posts(fromPayload(p.kalibrrHtml), "kalibrr-applied", applied);
  const twice = { ...f.kalibrr, subject: "Application sent to Developer at Large at Examplia Labs!" };
  posts(twice, "kalibrr-applied", { ...applied, job_title: "Developer at Large" });
  assert.equal(basis("kalibrr-applied"), "owner-example:kalibrr-confirmation");
});

test("direct employer rejections", () => {
  for (const [msg, company, job_title] of [
    [f.atsRejection, "Examplia Labs", "Tester, Associate"],
    [f.recruiterRejection, "Samplewick", "Role not stated"],
    [f.resultRejection, "Samplewick Corporation", "Role not stated"],
  ]) {
    const item = sent(msg);
    assert.deepStrictEqual(
      [item?.company, item?.job_title, item?.proposed_status, item?.job_url, item?.rule_label],
      [company, job_title, "rejected", undefined, "Rejection wording (check)"],
      msg.subject,
    );
    assert.doesNotMatch(JSON.stringify(item), /Sam\b|Maria|Santos/);
  }
  const straight = { ...f.atsRejection, body: f.atsRejection.body.replace("’", "'") };
  assert.equal(sent(straight)?.proposed_status, "rejected");
});

test("only a rejection reads the company from 'joining'", () => {
  const body = "We would like to invite you to an interview. Test your sound before joining Zoom.";
  check(mail("Next steps", body), { company: "Examplia" }, RULES);
});

test("applicant systems of the examples never name the company", () => {
  for (const domain of ["pinpoint.email", "recooty.com", "mail.recooty.com"]) {
    check(from(`x@${domain}`), { skip: "no_company" }, RULES);
  }
});

test("an exam invitation proposes screening", () => {
  const expected = {
    type: "status_change",
    proposedStatus: "screening",
    company: "Samplewick",
    jobTitle: "Role not stated",
    review: true,
  };
  check(f.examInvite, expected, RULES);
  check({ ...f.examInvite, subject: "Next steps" }, expected, RULES);
  check({ ...f.examInvite, body: "Good day!" }, expected, RULES);
  for (const line of [
    "You are invited to take our online assessment.",
    "We would like to invite you to a coding test.",
  ]) {
    check(said(line), { proposedStatus: "screening" }, RULES);
  }
});

test("an exam that is only a possibility changes nothing", () => {
  for (const line of [
    "Shortlisted applicants will be invited to take an online assessment.",
    "We will invite you to a technical exam if your profile matches.",
    "If shortlisted, we invite you to take a technical exam.",
  ]) {
    const msg = said(`Thank you for applying.\nPosition: Tester\n\n${line}`);
    check(msg, { proposedStatus: "applied" }, RULES);
  }
});

const PAY = /\$|₱|12,345|23,456|USD|PHP|Pay\b/;

test("a recruiter pitch is not a job event, whatever invitation it words", () => {
  assert.equal(classify(f.pitch, RULES), null);
  assert.equal(classify(f.pitchWithInvite, RULES), null);
  const exam = { ...f.pitch, body: `${f.pitch.body}\n\nWe invite you to take an online assessment.` };
  assert.equal(classify(exam, RULES), null);
});

test("pitch wording never hides a confirmation or a rejection", () => {
  for (const [line, proposed_status] of [
    ["Thank you for applying.", "applied"],
    ["Your application was not successful.", "rejected"],
  ]) {
    const item = sent({ ...f.pitch, body: `${f.pitch.body}\n\n${line}` });
    assert.deepStrictEqual(
      [item?.proposed_status, item?.company, item?.job_title],
      [proposed_status, "Samplecorp", "Software Engineer"],
    );
    assert.doesNotMatch(JSON.stringify(item), PAY);
  }
  const invite = { ...f.pitchWithInvite, body: f.pitchWithInvite.body.replace("Complete Your Application", "") };
  assert.equal(sent(invite)?.proposed_status, "interviewing");
});

test("pay next to a name is cut off", () => {
  for (const pay of ["$12,345", "₱12,345", "PHP 12,345", "USD12,345"]) {
    const body = `Thank you for applying.\nCompany: Samplecorp ${pay}\nRole: Software Engineer ${pay}`;
    const item = sent(mail("Update", body));
    assert.deepStrictEqual([item.company, item.job_title], ["Samplecorp", "Software Engineer"], pay);
  }
  const php = sent(mail("Update", "Thank you for applying to Samplecorp.\nRole: Senior PHP Developer"));
  assert.equal(php.job_title, "Senior PHP Developer");
});

test("an amount without a currency sign is cut off too", () => {
  for (const pay of [
    "Php 50,000", "P50,000", "50,000 per month", "50k/month", "INR 50,000", "Rs. 50,000",
    "50000 monthly", "php 5000", "| 50,000",
  ]) {
    for (const body of [
      `Thank you for applying.\nCompany: Samplecorp ${pay}\nRole: Software Engineer ${pay}`,
      `Thank you for applying for the Software Engineer ${pay} position at Samplecorp.`,
    ]) {
      const item = sent(mail("Update", body));
      assert.deepStrictEqual([item.company, item.job_title], ["Samplecorp", "Software Engineer"], body);
    }
  }
});

test("numbers that are part of a title stay", () => {
  for (const title of [
    "Software Engineer 2", "L3 Support", "Y2025 Graduate Program", "ISO 27001 Auditor",
    "4K Video Editor", "401k Specialist", "Senior PHP 8 Developer", "Engineer P3", "Analyst 25k-30k",
  ]) {
    const item = sent(mail("Update", `Thank you for applying to Samplecorp.\nRole: ${title}`));
    assert.equal(item.job_title, title);
  }
});

test("a title is cut at a currency, a grouped number or pay-period wording", () => {
  for (const pay of [
    "12,345", "Php 50,000", "$77k", "50000 per month", "per annum", "50000/year", "90k hourly",
    "INR 50000 annually", "per hour", "P50000", "USD 5k", "SGD 5000", "EUR 4,000", "P 80k", "Rs. 900",
  ]) {
    const item = sent(mail("Update", `Thank you for applying to Samplecorp.\nRole: Software Engineer ${pay}`));
    assert.equal(item.job_title, "Software Engineer", pay);
  }
});

test("the search lists every example shape", () => {
  for (const msg of [
    f.linkedin, f.linkedinNamed, f.linkedinRejection, f.jobstreet, f.jobstreetDamaged, f.indeed, f.kalibrr,
    f.atsRejection, f.recruiterRejection, f.resultRejection, f.examInvite,
  ]) {
    assert.ok(selected(msg), msg.subject);
  }
  for (const raw of [p.linkedinHtml, p.linkedinRejectionHtml, p.jobstreetHtml, p.indeedHtml, p.kalibrrHtml]) {
    const msg = fromPayload(raw);
    assert.ok(selected(msg), msg.subject);
  }
  assert.ok(!selected({ from: "messages-noreply@linkedin.com", subject: "Lunch on Friday" }));
  assert.ok(!selected({ from: "x@examplia.example", subject: "Lunch on Friday" }));
});

test("a Private Advertiser posting is kept whole and marked for review", () => {
  for (const name of ["Private Advertiser", "Private advertiser", "PRIVATE ADVERTISER", "private advertiser"]) {
    const msg = { ...f.jobstreet, body: f.jobstreet.body.replace("Examplia Labs", `${name}.`) };
    check(msg, { company: name, review: true }, RULES);
  }
});

test("Private Advertiser is matched as a whole-word prefix", () => {
  const named = (name) => ({ ...f.jobstreet, body: f.jobstreet.body.replace("Examplia Labs", `${name}.`) });
  const hidden = "Private Advertiser Philippines";
  check(named(hidden), { company: hidden, review: true }, RULES);
  const other = "Private Advertisers Group";
  check(named(other), { company: other, review: false }, RULES);
});

test("a title keeps what follows ' - ' and '|'; a company is still cut there", () => {
  const titled = (title) => sent(mail("Update", `Thank you for applying to Samplecorp.\nRole: ${title}`));
  for (const title of [
    "Kite Tester, Trainee - Paper",
    "Developer - Remote",
    "Tester | Remote",
    "QA Analyst – Moon Shift",
    "Engineer - Payments | Hybrid",
    "C++ Developer",
  ]) {
    assert.equal(titled(title).job_title, title);
  }
  for (const company of ["Samplecorp - Sample City", "Samplecorp | Careers"]) {
    const item = sent(mail("Update", `Thank you for applying.\nCompany: ${company}\nRole: Tester`));
    assert.equal(item.company, "Samplecorp", company);
  }
});

test("cutting pay from a title leaves no separator behind", () => {
  for (const tail of ["| $77k", "- PHP 50,000", "|₱50,000", "– 50,000 per month", "/ $20", "- | $5", ", $9"]) {
    const item = sent(mail("Update", `Thank you for applying to Samplecorp.\nRole: Software Engineer ${tail}`));
    assert.equal(item.job_title, "Software Engineer", tail);
  }
});

test("LinkedIn confirmation on separate lines reads only its own block", () => {
  const applied = {
    company: "Examplia Labs",
    job_title: "Kite Tester, Trainee - Paper",
    proposed_status: "applied",
  };
  const view = "https://www.linkedin.com/jobs/view/1000007/";
  posts(f.linkedinLines, "linkedin-applied", { ...applied, job_url: view });
  const spaced = { ...f.linkedinLines, body: f.linkedinLines.body.replaceAll("\n", "\r\n\r\n") };
  posts(spaced, "linkedin-applied", { ...applied, job_url: view });
  // With no link of its own, a suggested job's link is not borrowed.
  const bare = { ...f.linkedinLines, body: f.linkedinLines.body.replace(/View job: \S+/, "") };
  posts(bare, "linkedin-applied", applied);
  assert.ok(selected(f.linkedinLines));
});

test("a LinkedIn InMail rejection names the job and company, never a person", () => {
  const line = f.inMailRejection.subject;
  const inBody = {
    ...f.inMailRejection,
    subject: "You have a new message",
    body: `${line}\n${f.inMailRejection.body}`,
  };
  // The company then comes from "interest in working with".
  const unlabelled = { ...f.inMailRejection, subject: "You have a new message" };
  for (const [msg, job_title] of [
    [f.inMailRejection, "Kite Analyst - Moon Shift"],
    [inBody, "Kite Analyst - Moon Shift"],
    [unlabelled, "Role not stated"],
  ]) {
    const item = sent(msg);
    assert.deepStrictEqual(
      [item?.company, item?.job_title, item?.proposed_status, item?.job_url, item?.rule_label],
      ["Examplia Labs", job_title, "rejected", undefined, "Rejection wording (check)"],
      msg.subject,
    );
    assert.doesNotMatch(JSON.stringify(item), /Maria|Santos|Sam\b|messaging/);
  }
  assert.ok(selected(f.inMailRejection));
});

test("a wrapped JobStreet sentence is read as one line", () => {
  const applied = {
    company: "Examplia Holdings Inc",
    job_title: "Senior Balloon Inspector - Rubber | Sample Parade Team",
    proposed_status: "applied",
  };
  posts(f.jobstreetWrapped, "jobstreet-applied", applied);
  const crlf = { ...f.jobstreetWrapped, body: f.jobstreetWrapped.body.replaceAll("\n", "\r\n") };
  posts(crlf, "jobstreet-applied", applied);
  const at = (company) => ({
    ...f.jobstreetWrapped,
    body: f.jobstreetWrapped.body.replace("Examplia Holdings Inc.", company),
  });
  for (const [written, company] of [
    ["Examplia Holdings\nInc. Philippines.", "Examplia Holdings Inc. Philippines"],
    ["Examplia Technologies, Inc.", "Examplia Technologies, Inc"],
    ["Examplia Labs. We wish you well.", "Examplia Labs"],
    ["Examplia Inc.\nSam, we wish you well.", "Examplia Inc"],
  ]) {
    posts(at(written), "jobstreet-applied", { ...applied, company });
  }
});

test("the listed job is the fallback when the JobStreet sentence gives nothing", () => {
  const listed = {
    company: "Examplia Labs",
    job_title: "Backend Developer - Payments",
    proposed_status: "applied",
  };
  posts(f.jobstreetListed, "jobstreet-applied", listed);
});

test("what the plain text does not name is read from the HTML", () => {
  posts(fromPayload(p.indeedStub), "indeed-applied", {
    company: "Examplia Labs",
    job_title: "QA Engineer - Remote",
    proposed_status: "applied",
  });
  // A generic rule too.
  const generic = fromPayload(
    p.both("careers@mailer.example", "Update", "Your application was not successful.",
      "<p>Position: Tester</p><p>Company: Examplia Labs</p>"),
  );
  check(generic, { company: "Examplia Labs", jobTitle: "Tester", proposedStatus: "rejected" }, RULES);
});

test("the HTML only supplies what is missing and never changes the kind", () => {
  const from = "careers@examplia.example";
  const named = "<p>Position: Tester</p><p>Company: Samplewick</p>";
  for (const [text, html, proposedStatus] of [
    ["Your application was not successful.", `<p>Thank you for applying.</p>${named}`, "rejected"],
    ["Thank you for applying.", `<p>Your application was not successful.</p>${named}`, "applied"],
  ]) {
    const msg = fromPayload(p.both(from, "Update", `${text}\nCompany: Examplia Labs`, html));
    check(msg, { proposedStatus, company: "Examplia Labs", jobTitle: "Tester" }, RULES);
  }
  const quiet = fromPayload(p.both(from, "Hello", "See you at lunch.", `<p>Thank you for applying.</p>${named}`));
  assert.equal(classify(quiet, RULES), null);
});

test("a greeting is never a LinkedIn title: the company line must follow the title", () => {
  const sent = f.linkedinLines.body.split("\n")[0];
  for (const greeting of ["Hi Sam,", "Hello Sam,", "Dear Sam,", "Hi Sam Lee"]) {
    const body = [sent, "", greeting, "", "We received it."].join("\n");
    assert.deepStrictEqual(
      plain(classify({ ...f.linkedinLines, body }, RULES)),
      { skip: "no_title", ruleId: "linkedin-applied" },
      greeting,
    );
  }
});

const NOISE = [
  "Examplia Labs has viewed your application",
  "The Tester job has closed",
  "There is new activity in jobs you applied for",
  "Job Alert: Tester roles for you",
  "Save your searches",
];
const fromJobstreet = (subject) => ({
  ...f.jobstreetWrapped,
  from: "JobStreet <noreply@e.jobstreet.com>",
  subject,
});

test("JobStreet notices are not job mail, even with application wording inside", () => {
  for (const subject of NOISE) {
    assert.equal(classify(fromJobstreet(subject), RULES), null, subject);
  }
  // The same words from anyone else are read as usual.
  const body = "Company: Examplia Labs\nYour application was not successful.";
  const other = { ...fromJobstreet(NOISE[1]), from: "careers@examplia.example", body };
  assert.notEqual(classify(other, RULES), null);
});

test("the Gmail search leaves out only JobStreet's notices", () => {
  const q = buildQuery(3);
  const excluded = /-\(from:\{jobstreet\.com jobstreet\.com\.ph\} \{([^}]*)\}\)/.exec(q)?.[1] ?? "";
  const phrases = [...excluded.matchAll(/subject:"([^"]+)"/g)].map((m) => m[1]);
  for (const subject of NOISE) {
    assert.ok(phrases.some((p) => subject.toLowerCase().includes(p)), subject);
  }
  for (const subject of ["Your application was successfully submitted", "Application update"]) {
    assert.ok(!phrases.some((p) => subject.toLowerCase().includes(p)), subject);
    assert.ok(selected(fromJobstreet(subject)), subject);
  }
});

test("a JobStreet confirmation and an 'Application update' still match", () => {
  check(fromJobstreet("Your application was successfully submitted"), { proposedStatus: "applied" }, RULES);
  const update = {
    ...fromJobstreet("Application update"),
    body: "Company: Examplia Labs\nYour application was not successful.",
  };
  check(update, { proposedStatus: "rejected", company: "Examplia Labs" }, RULES);
});

test("* and _ formatting around a title or company is stripped", () => {
  const read = (company, title) =>
    sent(mail("Update", `Thank you for applying.\nCompany: ${company}\nRole: ${title}`));
  for (const [company, title] of [
    ["*Samplecorp*", "*Backend Developer*"],
    ["_Samplecorp_", "_Backend Developer_"],
    ["**Samplecorp**.", "**Backend Developer**."],
    ["*Samplecorp.*", "_*Backend Developer*_"],
    ["*Samplecorp* (Sample City)", "*Backend Developer* (Remote)"],
    ["*Samplecorp* | Careers", "*Backend Developer* | $50"],
  ]) {
    const item = read(company, title);
    assert.deepStrictEqual([item?.company, item?.job_title], ["Samplecorp", "Backend Developer"], title);
  }
  assert.equal(read("Samplecorp", "snake_case Engineer").job_title, "snake_case Engineer");
});

test("only a known clean job page is sent as a link", () => {
  const linked = (url) =>
    classify({ ...f.rejection, body: `${f.rejection.body}\nSee ${url}.` }, RULES).jobUrl;
  const token = "aB3dEf9GhIjK2lMnOpQr";
  for (const url of [
    `https://careers.examplia.example/jobs/status/${token}`,
    `https://examplia.example/careers/unsubscribe/${token}`,
    `https://examplia.example/jobs/42`,
    `https://www.linkedin.com/jobs/view/1000001/${token}`,
    `https://www.linkedin.com/jobs/view/${token}`,
    `https://linkedin.com.examplia.example/jobs/view/1000001`,
    `https://user:${token}@www.linkedin.com/jobs/view/1000001`,
    `https://ph.jobstreet.com/job/1000005/apply/${token}`,
    `https://${token}.jobstreet.com/job/1000005`,
  ]) {
    assert.equal(linked(url), undefined, url);
  }
  for (const [url, sentUrl] of [
    [`https://www.linkedin.com/jobs/view/1000001/?trk=${token}`, "https://www.linkedin.com/jobs/view/1000001/"],
    ["https://www.linkedin.com/comm/jobs/view/1000001", "https://www.linkedin.com/jobs/view/1000001/"],
    [`https://ph.jobstreet.com/job/1000005#${token}`, "https://ph.jobstreet.com/job/1000005"],
    ["https://www.jobstreet.com.ph/job/1000005", "https://www.jobstreet.com.ph/job/1000005"],
  ]) {
    assert.equal(linked(url), sentUrl, url);
  }
});

// [status, company, title] of the card a mail makes, else the skip reason or null.
const outcome = (msg) => {
  const item = sent(msg);
  return item && (item.skip || [item.proposed_status, item.company, item.job_title]);
};
const THANKS = "Thank you for applying for the Tester position at Examplia Labs.";

test("a sender without an address is neither a domain nor a company", () => {
  const named = { ...from("juan.delacruz"), body: THANKS };
  for (const sender of ["juan.delacruz", "Maria @ juan.delacruz"]) {
    assert.equal(outcome(from(sender)), "no_company", sender);
    assert.equal("from_domain" in sent({ ...named, from: sender }), false, sender);
  }
  assert.deepStrictEqual(outcome(named), ["applied", "Examplia Labs", "Tester"]);
});

test("a sender with an address still gives its domain", () => {
  for (const [sender, domain] of [
    ["Maria Santos <hr@careers.examplia.com.ph>", "careers.examplia.com.ph"],
    ["hr@examplia.ph", "examplia.ph"],
  ]) {
    const item = sent(from(sender));
    assert.deepStrictEqual([item.company, item.from_domain], ["Examplia", domain]);
  }
});

test("a phrase that a condition leads into, later in the sentence, says nothing yet", () => {
  for (const line of [
    "We will let you know if your application was not successful.",
    "Please note that if you do not hear from us within two weeks, your application has been unsuccessful.",
    "Please note that should you not hear from us, your application was not successful.",
    "We will be in touch only if we would like to invite you to an interview.",
    "We will write in case your application was not successful.",
  ]) {
    assert.deepStrictEqual(outcome(said(`${THANKS} ${line}`)), ["applied", "Examplia Labs", "Tester"], line);
  }
});

test("a decision that only sits near an 'if' still counts", () => {
  for (const [line, status] of [
    ["Even if this is not the news you hoped for, we will not be moving forward with your application.", "rejected"],
    ["You asked if there was news, and we have decided to move forward with other candidates.", "rejected"],
    ["We wanted to ask if Tuesday works, as we would like to invite you to an interview.", "interviewing"],
    ["We would like to invite you to an interview, and if you have questions, write to us.", "interviewing"],
  ]) {
    assert.deepStrictEqual(outcome(said(`${THANKS} ${line}`)), [status, "Examplia Labs", "Tester"], line);
  }
});

test("an application that is not for a job is ignored", () => {
  for (const [subject, body] of [
    ["Your credit card application", "We regret that your application was not successful."],
    ["Your application for Loan at Samplebank", NOT_SENT],
    ["Your application", "Thank you for your application for a housing loan. We are not in a position to approve it. " + NOT_SENT],
    ["Visa application", NOT_SENT],
    ["Application for admission", NOT_SENT],
  ]) {
    assert.equal(outcome({ ...mail(subject, body), from: "x@samplebank.example" }), null, subject);
  }
});

test("a job at a bank or a school is still a job", () => {
  for (const [subject, body, company, title] of [
    ["Your application for Loan Officer at Samplebank", NOT_SENT, "Samplebank", "Loan Officer"],
    ["Your application for Insurance Application Developer at Examplia Labs", NOT_SENT, "Examplia Labs", "Insurance Application Developer"],
    ["Your application to Visa", NOT_SENT, "Visa", "Role not stated"],
    ["Your credit card application", `${NOT_SENT} The role is filled.`, "Examplia", "Role not stated"],
    ["Your application to Examplia Labs", NOT_SENT, "Examplia Labs", "Role not stated"],
  ]) {
    assert.deepStrictEqual(outcome(mail(subject, body)), ["rejected", company, title], subject);
  }
});

const INVITED = "We would like to invite you to an interview for the Tester position at Examplia Labs.";
const WROTE_LINE = "On Mon, Mar 2, 2026 at 3:00 PM HR <hr@examplia.example> wrote:";

test("an event that is only quoted in a reply is not sent again", () => {
  for (const [subject, body] of [
    ["Re: Your application", `Yes, 3pm works.\n\n${WROTE_LINE}\n> ${INVITED}`],
    ["Your application", `Yes, 3pm works.\n\n${WROTE_LINE}\n\n${INVITED}`],
    ["Re: Your application", `Yes, 3pm works.\r\n\r\n${WROTE_LINE.replace("HR ", "HR\r\n")}\r\n\r\n> ${INVITED}`],
    ["RE: Your application", `Yes, 3pm works.\n\nFrom: HR\nSent: Monday\nTo: Sam\nSubject: x\n\n${INVITED}`],
    ["Your application", `Yes.\n\n-----Original Message-----\n${INVITED}`],
    // The subject only repeats the mail it answers.
    ["Re: Thank you for applying to Examplia Labs", "Yes, 3pm works.\nPosition: Tester"],
  ]) {
    assert.equal(outcome(mail(subject, body)), null, body);
  }
  const html = `<div>Yes, 3pm works.</div><div>${WROTE_LINE.replace("<", "&lt;").replace(">", "&gt;")}</div><blockquote>${INVITED}</blockquote>`;
  assert.equal(outcome(mail("Re: Your application", htmlToText(html))), null);
});

test("news written in a reply or a forwarded mail is read", () => {
  const subject = "Re: Your application for Tester at Examplia Labs";
  const rejected = ["rejected", "Examplia Labs", "Tester"];
  const above = `${NOT_SENT}\n\n${WROTE_LINE}\n> ${INVITED}`;
  assert.deepStrictEqual(outcome(mail(subject, above)), rejected);
  const below = `${WROTE_LINE}\n> Any news?\n\n${NOT_SENT}`;
  assert.deepStrictEqual(outcome(mail(subject, below)), rejected);
  const forwarded =
    "---------- Forwarded message ---------\nFrom: HR <hr@examplia.example>\nDate: Mon\nSubject: x\n\n" + THANKS;
  assert.deepStrictEqual(outcome(mail("Fwd: Your application", forwarded)), ["applied", "Examplia Labs", "Tester"]);
});

test("a title that is only in the quoted mail is not sent, from the HTML either", () => {
  const text = `Your application to Examplia Labs was received. ${NOT_SENT}\n\n${WROTE_LINE}\n`;
  const msg = { ...mail("Re: Your application", `${text}> ${THANKS}`), html: `<p>${NOT_SENT}</p><p>On Monday HR wrote:</p><p>${THANKS}</p>` };
  assert.deepStrictEqual(outcome(msg), ["rejected", "Examplia Labs", "Role not stated"]);
});

const MOVED_ON = "We have decided to move forward with other candidates.";
const fromMailer = (body) => ({ ...mail("Update", body), from: "HR <hr@mailer.example>" });
const APPLIED_TO = "Thank you for applying to Examplia Labs.";

test("no sentence, person or phone number is sent as a title or company", () => {
  const untitled = ["rejected", "Mailer", "Role not stated"];
  const tester = ["applied", "Examplia Labs", "Tester"];
  for (const [body, expected] of [
    [`Thank you for the time you spent with Maria Santos discussing the Tester role. ${MOVED_ON}`, untitled],
    ["Thank you for your application to Examplia Labs. Maria Santos will call you at 0917 555 0100.", "no_title"],
    ["Thank you for applying for the Tester position at Examplia Labs and Maria Santos will call you.", tester],
    [`${APPLIED_TO}\nPosition: Tester. Maria Santos will call you at 0917 555 0100.`, tester],
    [`${APPLIED_TO}\nPosition: Tester 0917 555 0100`, "no_title"],
    [`${APPLIED_TO}\nPosition: Tester 0917.555.0100`, "no_title"],
    [`Thank you for discussing the Tester role with Maria Santos. ${MOVED_ON}`, untitled],
    [`Thank you for the chat with Maria Santos about the Tester role. ${MOVED_ON}`, untitled],
    [`We will not take you to the next stage of the Tester role. ${MOVED_ON}`, untitled],
    ["Thank you for applying for the Tester position at Examplia Labs 0917-555-0100.", tester],
  ]) {
    assert.deepStrictEqual(outcome(fromMailer(body)), expected, body);
  }
});

test("real titles and companies survive those limits", () => {
  const position = (title, tail = "at Examplia Labs") => `Thank you for applying for the ${title} position ${tail}.`;
  for (const [body, company, title] of [
    [position("Tester", "with Examplia Labs"), "Examplia Labs", "Tester"],
    [position("Tester", "at Smith and Co"), "Smith and Co", "Tester"],
    [position("Tester", "at Johnson and Johnson"), "Johnson and Johnson", "Tester"],
    [position("Tester", "at Smith and Co in Sample City"), "Smith and Co", "Tester"],
    [position("Tester", "at Bank of the Philippine Islands"), "Bank of the Philippine Islands", "Tester"],
    [position("Sr. Engineer"), "Examplia Labs", "Sr. Engineer"],
    [position("Head of the Tax Team"), "Examplia Labs", "Head of the Tax Team"],
    [`${APPLIED_TO}\nPosition: Sr. Engineer`, "Examplia Labs", "Sr. Engineer"],
    [`${APPLIED_TO}\nPosition: 2026-2027 Graduate Program`, "Examplia Labs", "2026-2027 Graduate Program"],
    [`${APPLIED_TO}\nPosition: Engineer with German`, "Examplia Labs", "Engineer with German"],
  ]) {
    assert.deepStrictEqual(outcome(fromMailer(body)), ["applied", company, title], body);
  }
  const interest = `Thank you for your interest in the Tester position with Examplia Labs. ${NOT_SENT}`;
  assert.equal(outcome(fromMailer(interest))[1], "Examplia Labs");
});

const viewJob = (id, path = "comm/jobs/view") => `View job: https://www.linkedin.com/${path}/${id}/?trackingId=abc`;
const SUGGESTED = [
  "View similar jobs you may be interested in",
  ...[2000011, 2000012, 2000013].map((id) => `Data Wrangler\nSamplewick\nOther City\n${viewJob(id)}`),
].join("\n\n");
const plainView = (id) => `https://www.linkedin.com/jobs/view/${id}/`;

test("a LinkedIn confirmation sends its own link, not one of three suggested jobs", () => {
  const body = [
    "Your application was sent to Examplia Labs", "", "Data Analyst", "Examplia Labs", "Sample City", "",
    viewJob(1000010), "", "---------", "Applied on March 1---------", "", SUGGESTED,
  ].join("\n");
  const applied = { ...analyst, proposed_status: "applied", job_url: plainView(1000010) };
  posts({ ...f.linkedin, body }, "linkedin-applied", applied);
});

test("a LinkedIn rejection sends its own link in the confirmation's form, or none", () => {
  const start = f.linkedinRejection.body.replace(/\nView job: .*/, "");
  const other = viewJob(2000009);
  for (const [tail, id] of [
    [viewJob(1000003), 1000003],
    [`${viewJob(1000003)}\n${SUGGESTED}`, 1000003],
    [`https://www.linkedin.com/comm/jobs/search/?x=1\n${viewJob(1000003)}`, 1000003],
    [`Similar jobs\n${other}`],
    [SUGGESTED],
    [`${viewJob(1000003)}\nData Wrangler\n${other}`],
    [`Data Wrangler\n${other.replace("View job: ", "")}`],
  ]) {
    const job_url = id && plainView(id);
    const msg = { ...f.linkedinRejection, body: `${start}\n${tail}` };
    posts(msg, "linkedin-rejected", { ...analyst, proposed_status: "rejected", job_url });
  }
});

test("a general mail with links to two jobs sends neither", () => {
  const one = "https://ph.jobstreet.com/job/1000021";
  assert.equal(link(f.rejection, `${one} https://ph.jobstreet.com/job/1000022`, RULES), undefined);
  assert.equal(link(f.rejection, `${one} ${one}#a`, RULES), one);
});

test("a job ID or pay that is cut from a title is not taken for a phone number", () => {
  for (const [body, expected] of [
    ["Thank you for applying for the Software Engineer (JR0012345) position at Examplia Labs.", ["applied", "Examplia Labs", "Software Engineer"]],
    [`${APPLIED_TO}\nPosition: Tester PHP 25000-30000`, ["applied", "Examplia Labs", "Tester"]],
    [`${APPLIED_TO}\nPosition: Software Engineer (JR0012345)\n${NOT_SENT}`, ["rejected", "Examplia Labs", "Software Engineer"]],
    // A phone number that starts before the cut leaves no part of itself behind.
    [`${APPLIED_TO}\nPosition: Tester 0917 (555) 0100`, "no_title"],
    [`${APPLIED_TO}\nPosition: Tester +63 (917) 555 0100`, "no_title"],
    [`${APPLIED_TO}\nPosition: Tester 0917 555 0100 PHP 25000`, "no_title"],
  ]) {
    assert.deepStrictEqual(outcome(fromMailer(body)), expected, body);
  }
});

test("a polite condition does not hide an invitation or a thank-you", () => {
  const invite = "we would like to invite you to an interview.";
  for (const [body, status] of [
    [`${THANKS} We were impressed by your profile and, if you are still interested, ${invite}`, "interviewing"],
    [`${THANKS} We liked your profile and, should you still be interested, ${invite}`, "interviewing"],
    ["Position: Tester\nCompany: Examplia Labs\n\nFeel free to ask if you have questions and thank you for applying.", "applied"],
    // A condition about the decision still says nothing yet.
    [`${THANKS} Please note that if shortlisted, ${invite}`, "applied"],
    [`${THANKS} Note that if we have a role available, ${invite}`, "applied"],
  ]) {
    assert.deepStrictEqual(outcome(fromMailer(body)), [status, "Examplia Labs", "Tester"], body);
  }
});

test("the company is read from 'considered for' and 'candidate for' the position with it", () => {
  for (const lead of ["Thank you for being considered for", "You were a strong candidate for"]) {
    const body = `${lead} the Tester position with Examplia Labs. ${NOT_SENT}`;
    assert.deepStrictEqual(outcome(fromMailer(body)), ["rejected", "Examplia Labs", "Tester"], body);
  }
});

test("a person named after 'interview for the position with' is never sent", () => {
  const body = "We would like to invite you to an interview for the Tester position with Maria Santos.";
  for (const [sender, expected] of [
    ["HR <hr@examplia.example>", ["interviewing", "Examplia", "Tester"]],
    ["HR <no-reply@us.greenhouse-mail.io>", "no_company"],
    ["HR <hr@gmail.com>", "no_company"],
  ]) {
    const msg = { ...mail("Update", body), from: sender };
    assert.deepStrictEqual(outcome(msg), expected, sender);
    assert.doesNotMatch(JSON.stringify(sent(msg)), /Maria|Santos/, sender);
  }
});

test("news forwarded from Outlook is read, but not a reply quoted in a forward", () => {
  const original = `-----Original Message-----\nFrom: HR\nSent: Monday\nTo: Sam\nSubject: x\n\n${APPLIED_TO}\n${MOVED_ON}`;
  for (const subject of ["FW: Your application", "Fwd: Your application"]) {
    assert.deepStrictEqual(outcome(mail(subject, original)), ["rejected", "Examplia Labs", "Role not stated"], subject);
    assert.equal(outcome(mail(subject, `Yes, 3pm works.\n\n${WROTE_LINE}\n> ${INVITED}`)), null, subject);
  }
});

test("a general mention of visa or insurance applications does not hide a job mail", () => {
  for (const [body, expected] of [
    ["Thank you for your application for Software Engineer at Examplia Labs. Please note that we do not sponsor visa applications.", ["applied", "Examplia Labs", "Software Engineer"]],
    [`${APPLIED_TO} ${NOT_SENT} We also accept insurance applications at our branches.`, ["rejected", "Examplia Labs", "Role not stated"]],
  ]) {
    assert.deepStrictEqual(outcome(fromMailer(body)), expected, body);
  }
});

test("a title with 'with' in it does not lose the company", () => {
  const msg = mail("Your application for Support Agent with Mandarin at Examplia Labs", NOT_SENT);
  for (const sender of ["HR <no-reply@us.greenhouse-mail.io>", "HR <hr@mailer.example>"]) {
    assert.deepStrictEqual(outcome({ ...msg, from: sender }), ["rejected", "Examplia Labs", "Role not stated"], sender);
  }
});
