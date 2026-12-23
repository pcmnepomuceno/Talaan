// Synthetic messages only: no real companies, people or addresses. A platform rule with a basis
// is tested in the shape of that example, with invented values.
let n = 0;
const msg = (from, subject, ...body) => ({
  id: `m${++n}`,
  threadId: `t${n}`,
  from,
  subject,
  body: body.join("\n"),
  date: Date.parse("2026-03-01T20:00:00Z"),
});

const CAREERS = "Examplia Careers <careers@examplia.example>";

export const jobstreet = msg(
  "JobStreet <noreply@e.jobstreet.com>",
  "Your application was successfully submitted",
  "Hi Sam, your application for Backend Developer was successfully submitted to Examplia Labs",
  "https://ph.jobstreet.com/job/1000005/",
);
// The leading "Your" can arrive damaged, and the sentence can wrap.
export const jobstreetDamaged = msg(
  "noreply@e.jobstreet.com",
  "our application was successfully submitted",
  "Hi Sam, our application for Backend Developer was successfully\r\nsubmitted to Examplia Labs.",
);
const LINKEDIN = "LinkedIn <jobs-noreply@linkedin.com>";
export const linkedin = msg(
  LINKEDIN,
  "Your application was sent to Examplia Labs",
  "Sam, your application was sent to Examplia Labs",
  "Data Analyst · Examplia Labs · Sample City",
  "View job: https://www.linkedin.com/jobs/view/1000001/",
);
export const linkedinNamed = msg(
  LINKEDIN,
  "Sam, Your application was sent to Examplia Labs",
  "Your application was sent to Examplia Labs",
  "Data Analyst · Examplia Labs · Sample City (Hybrid)",
  "View job: https://www.linkedin.com/comm/jobs/view/1000002?trackingId=abc",
);
export const indeed = msg(
  "Indeed Apply <indeedapply@indeed.com>",
  "Indeed Application: QA Engineer",
  "Application submitted",
  "QA Engineer",
  "Examplia Labs - Sample City",
  "https://ph.indeed.com/",
  "https://ph.indeed.com/cmp/Examplia-Labs",
  "https://ph.indeed.com/jobs/saved-1",
);
export const indeedSpaced = { ...indeed, body: indeed.body.replaceAll("\n", "\r\n\r\n") };
export const kalibrr = msg(
  "Kalibrr <support@kalibrr.com>",
  "Application sent to Product Designer at Examplia Labs!",
  "Application sent!",
  "Your application has been successfully submitted. See other roles at Examplia Labs.",
  "https://www.kalibrr.com/c/examplia/jobs/1000006",
);
export const linkedinRejection = msg(
  LINKEDIN,
  "Your application to Data Analyst at Examplia Labs",
  "Your update from Examplia Labs",
  "Data Analyst · Examplia Labs · Sample City",
  "Applied on March 1",
  "After review, we will not be moving forward with your application.",
  "View job: https://www.linkedin.com/jobs/view/1000003/",
);
export const genericConfirmation = msg(
  CAREERS,
  "Thank you for applying",
  "Thank you for applying for the Backend Developer position at Examplia Labs.",
  "See https://examplia.example/careers/backend-developer.",
);
export const politeConfirmation = msg(
  CAREERS,
  "Thank you for applying",
  "We received your application for the Backend Developer position at Examplia Labs.",
  "Unfortunately we cannot reply to every applicant. If shortlisted, we will invite you to an interview.",
  "If you are shortlisted, we would like to invite you to an interview.",
);
// An address, an unpunctuated line and a recruiter name next to the fields we extract.
export const chatty = msg(
  CAREERS,
  "Your application with Examplia Labs - Maria Santos",
  "Thank you for applying for the Backend Developer position at Examplia Labs and our recruiter Maria Santos will call you soon",
  "Write to maria.santos@examplia.example",
);
export const rejection = msg(
  CAREERS,
  "Your application",
  "Thank you for applying for the Backend Developer position at Examplia Labs.",
  "We have decided to move",
  "forward with other candidates.",
);
export const interview = msg(
  CAREERS,
  "Next steps",
  "We’d like to invite you to an interview for the Backend Developer position at Examplia Labs.",
);
export const untitledRejection = msg(
  CAREERS,
  "Your application to Examplia Labs",
  "Your application was not successful.",
  "https://examplia.example/jobs/42",
);
export const untitledInterview = msg(
  CAREERS,
  "Interview invitation",
  "Thank you for applying to Examplia Labs. We would like to invite you for an interview.",
);
export const untitledConfirmation = msg(
  CAREERS,
  "Thank you for applying to Examplia Labs",
  "We will be in touch.",
);
export const personalSender = msg(
  '"Maria Santos" <maria@careers.examplia.com.ph>',
  "Your application",
  "Your application was not successful.",
);
export const platformNoCompany = msg(
  "LinkedIn <jobs-noreply@linkedin.com>",
  "Your application",
  "Your application was not successful.",
);
export const noCompany = msg(
  "careers@examplia.example",
  "Your application",
  "Your application was not successful.",
);
export const jobAlert = msg(
  "JobStreet <alerts@jobstreet.com>",
  "10 new jobs for you: Backend Developer at Examplia Labs",
  "Apply now. Interview tips inside.",
);
export const newsletter = msg(
  "Examplia Weekly <news@examplia.example>",
  "How to ace your interview",
  "Unfortunately many applications are rejected. Read our guide before applying.",
);
// Direct employer rejections: three senders, three wordings, no job title unless the subject has it.
export const atsRejection = msg(
  "no-reply.examplia@pinpoint.email",
  "Your application for Tester, Associate at Examplia Labs",
  "Hi Sam,",
  "",
  "We have read everything. We won’t be progressing with your application this time.",
);
export const recruiterRejection = msg(
  "Maria Santos <maria_santos@examplia.example>",
  "Your application was sent to Samplewick",
  "Hi Sam,",
  "",
  "It was kind of you to think of joining Samplewick and to send your details.",
  "",
  "We regret to inform you that, after review, we will not be moving forward.",
);
export const resultRejection = msg(
  "notifications@recooty.com",
  "Application to Samplewick Corporation - Result",
  "Hello Sam,",
  "",
  "We regret to say that we cannot offer you a position for now.",
  "https://samplewick.example/jobs/42",
);
export const examInvite = msg(
  "Maria Santos <maria@samplewick.example>",
  "Samplewick: invitation to a written exam",
  "Good day!",
  "",
  "We have received your application. The trainee program starts with a test.",
  "",
  "We invite you to sit our technical exam next week.",
  "",
  "When: March 5 at 9:00 AM",
);
// A staffing agency advertising a job: not an event of an application.
export const pitch = msg(
  "Maria Santos <maria@staffing.example>",
  "Opening: Software Engineer",
  "Hi Sam,",
  "",
  "Have a look at this requirement and its rate.",
  "",
  "Company: Samplecorp",
  "",
  "Role: Software Engineer",
  "Pay: $12,345 - $23,456 USD",
  "",
  "Use this button: Complete Your Application",
);
export const pitchWithInvite = {
  ...pitch,
  subject: "Interview invitation: Software Engineer",
  body: `${pitch.body}\n\nWe would like to invite you to an interview.`,
};
// A LinkedIn confirmation with the job on three lines, then other jobs LinkedIn suggests.
export const linkedinLines = msg(
  LINKEDIN,
  "Sam, your application was sent to Examplia Labs",
  "Your application was sent to Examplia Labs",
  "",
  "Kite Tester, Trainee - Paper",
  "Examplia Labs",
  "Sample City",
  "",
  "View job: https://www.linkedin.com/comm/jobs/view/1000007/?trackingId=abc&refId=def",
  "",
  "---------",
  "Applied on March 1---------",
  "",
  "Now, take these next steps for more success",
  "",
  "View similar jobs you may be interested in",
  "",
  "Data Wrangler",
  "Samplewick",
  "Other City",
  "View job: https://www.linkedin.com/comm/jobs/view/2000008/?trackingId=ghi",
  "Samplewick Analyst · Samplewick · Other City",
);
// A recruiter's rejection sent as a LinkedIn InMail, not from the jobs address.
export const inMailRejection = msg(
  "Maria Santos <inmail-hit-reply@linkedin.com>",
  "Message replied: Your Application (Kite Analyst - Moon Shift) | Examplia Labs",
  "InMail: You have a new message",
  "Maria Santos",
  "Reply",
  "https://www.linkedin.com/messaging/thread/2-abc123/?trackingId=xyz",
  "",
  "Hi Sam,",
  "",
  "Your interest in working with Examplia Labs and in our paper kites was noted!",
  "",
  "The kite panel met, and your application was not successful.",
  "",
  "Maria Santos",
);
// JobStreet plain text wraps near 80 columns, inside the title or the company.
export const jobstreetWrapped = msg(
  "JobStreet <noreply@e.jobstreet.com>",
  "Your application was successfully submitted",
  "Hi Sam, your application for Senior Balloon Inspector - Rubber | Sample",
  "Parade Team was successfully submitted to Examplia Holdings Inc.",
  "",
  "Track it and discover more below.",
);
// The sentence cannot be read, but the job is listed under it.
export const jobstreetListed = msg(
  "JobStreet <noreply@e.jobstreet.com>",
  "Your application was successfully submitted",
  "Hi Sam, good news. Keep an eye on your inbox and discover more",
  "below.",
  "",
  "Backend Developer - Payments",
  "",
  "Examplia Labs",
  "Sample City",
);
