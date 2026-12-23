// Pure rules, no Apps Script calls: which emails are job events, and what they say.
// A rule id is permanent: it is part of source_key, so renaming one brings old cards back.

var NO_TITLE = "Role not stated";

// Domains or whole addresses. These are what the search lists.
var PLATFORM_DOMAINS = {
  jobstreet: ["jobstreet.com", "jobstreet.com.ph"],
  linkedin: ["jobs-noreply@linkedin.com"],
  indeed: ["indeedapply@indeed.com"],
  kalibrr: ["kalibrr.com"],
};

// Kind order is precedence: rejections and interviews also thank you for applying.
var KINDS = ["rejected", "interviewing", "screening", "applied"];

var EXAM = "(?:technical|written|online|coding|aptitude) (?:exam(?:ination)?|assessment|test)\\b";

var PHRASES = {
  rejected: [
    /\b(?:will not|won't) be (?:moving|proceeding|progressing) (?:forward )?(?:with )?your (?:application|candidacy)/i,
    /\bregret to inform you\b.{0,120}?\b(?:will not|won't) be moving forward\b/i,
    /\b(?:cannot|can't) offer you a position\b/i,
    /\b(?:decided|chosen) not to (?:move|proceed) (?:forward )?with your (?:application|candidacy)/i,
    /\b(?:decided|chosen) to (?:move|proceed|go) (?:forward )?with (?:other|another) (?:candidate|applicant)/i,
    /\byour application (?:was not|has not been|was un|has been un)\s?successful/i,
  ],
  interviewing: [
    /\b(?:would like|'d like|are pleased|are happy) to invite you (?:to|for) (?:an? |the )?(?:[\w-]+ )?interview/i,
    /\b(?:choose|pick|select|book) a (?:time|slot|schedule) for your (?:[\w-]+ )?interview/i,
    /^(?:invitation to (?:an )?interview|interview invitation)\b/i,
  ],
  // An exam is screening, not an interview. Only an invitation made now: "will be invited" is not.
  screening: [
    new RegExp("\\b(?:we|like to|pleased to|happy to) invite you\\b.{0,120}?\\b" + EXAM, "i"),
    new RegExp("\\byou (?:are|have been) invited\\b.{0,120}?\\b" + EXAM, "i"),
    new RegExp("\\binvitation to (?:take )?(?:the |an? |our )?" + EXAM, "i"),
  ],
  applied: [
    /\bthank(?:s| you) for (?:applying|your application)\b/i,
    /\b(?:we have|we've) received your application\b/i,
    /\byour application (?:has been|was) (?:successfully )?(?:received|submitted)\b/i,
  ],
};

// Where a company name ends: end of line or sentence, never the dot in "Examplia.io", the dot of
// "Rs." or the comma inside an amount (the amount must reach cleanName whole to be cut).
var END = "(?=(?<!\\bRs)\\.\\s|\\.$|,(?!\\d{3})|[!|\\n]|$)";
var NOT_A_NAME = "(?!(?:the|our|this|a|an|your)\\b)";

// A sentence ends at ". ", but not after "Sr." and the like.
var STOP = "(?<!\\b(?:Sr|Jr|Asst|Assoc|Engr|Mgr|Exec|Rs|Inc|Corp|Co|Ltd))[.!?]\\s";
// One character of a title inside a sentence: never past its end, nor over a word no title holds.
var IN_TITLE = "(?:(?!" + STOP + "|\\b(?:you|your|we|our|this|that|will|with|about|(?<!\\bof )the|(?:stage|step|round|phase) of)\\b).)";

var GENERIC_EXTRACT = {
  company: [
    new RegExp("\\b(?:position|role|opening) at " + NOT_A_NAME + "(.+?)" + END, "im"),
    new RegExp("^company:[ \\t]*\\n?[ \\t]*(.+?)$", "im"),
    new RegExp("\\bapplication (?:for|to) " + NOT_A_NAME + "(?:" + IN_TITLE + "|\\bwith\\b){2,100}? at " + NOT_A_NAME + "(.+?)" + END, "im"),
    new RegExp("\\b(?:applying|application) (?:to|at|with) " + NOT_A_NAME + "(.+?)" + END, "im"),
    // "with" may lead to a person ("discuss the role with ..."), so only after words about applying, and last.
    new RegExp("\\b(?:(?:applying|applied|application|considered|candidate) (?:for|to)|interest(?:ed)? in) (?:(?:the|our|an?) )?" +
      IN_TITLE + "{2,100}? (?:position|role|opening) with " + NOT_A_NAME + "(.+?)" + END, "im"),
  ],
  title: [
    new RegExp("\\b(?:for|to) (?:the|our) ((?:(?! (?:for|to) )" + IN_TITLE + "){2,100}?) (?:position|role|opening)\\b", "i"),
    new RegExp("^(?:position|role|job title):[ \\t]*\\n?[ \\t]*((?:(?!" + STOP + ").)+)", "im"),
    new RegExp("\\bapplication (?:for|to) " + NOT_A_NAME + "(" + IN_TITLE + "{2,100}?) at ", "i"),
  ],
};

// basis: the neutral id of the owner's example the rule was written from. from: the senders of
// that example (domains or whole addresses); the platform's domains otherwise.
function rule(id, label, platform, status, subject, body, extract, basis, from) {
  return {
    id: id,
    label: label,
    platform: platform,
    // A platform rule is enabled only when it has a basis.
    enabled: !platform || Boolean(basis),
    basis: basis || null,
    fromDomains: from || (platform ? PLATFORM_DOMAINS[platform] : []),
    subject: subject,
    body: body,
    type: status === "applied" ? "new_application" : "status_change",
    proposedStatus: status,
    extract: extract,
    review: !platform,
  };
}

// A LinkedIn InMail reply: "Your Application (title) | company".
var INMAIL = "\\byour application \\(";

// Rejections often name the employer only as "joining X" or "interest in working with X".
// Elsewhere that is "before joining Zoom".
var REJECTION_EXTRACT = {
  company: [new RegExp(INMAIL + ".{2,100}\\)[ \\t]*\\|[ \\t]*(.+?)" + END, "im")].concat(
    GENERIC_EXTRACT.company,
    new RegExp("\\bjoining " + NOT_A_NAME + "(.+?)" + END, "im"),
    new RegExp("\\binterest in working with " + NOT_A_NAME + "(.+?)(?:(?=[ \\t]+and\\b)|" + END + ")", "im"),
  ),
  title: [new RegExp(INMAIL + "(.{2,100})\\)[ \\t]*\\|", "im")].concat(GENERIC_EXTRACT.title),
};

function generic(id, label, status) {
  var extract = status === "rejected" ? REJECTION_EXTRACT : GENERIC_EXTRACT;
  return rule(id, label, null, status, PHRASES[status], PHRASES[status], extract);
}

// Indeed identifies the job in the query, so its own rule may read a viewjob link and keep jk.
var INDEED_LINK = /\bhttps?:\/\/(?:[\w.-]+(?::[^\s\/@]*)?@)?(?:[\w-]+\.)*indeed\.com\/viewjob\?(?:[^\s<>"')#]*&)?jk=\w+/i;

// A LinkedIn confirmation lists suggested jobs after its own, which ends at its "View job" link.
function linkedinOwnJob(body) {
  return body.split(/\bview similar jobs\b/i)[0].replace(/(\bview job:[ \t]*\S*)[\s\S]*$/i, "$1");
}

// The plain address of the job, without "comm/" or the tracking query.
function linkedinLink(body) {
  var found = /\bhttps?:\/\/(?:[\w-]+\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/(\d+)/i.exec(body);
  return found ? "https://www.linkedin.com/jobs/view/" + found[1] + "/" : undefined;
}

// The title on its own line, between the line that names the company and the company's own line, so
// a greeting under that first line is never a title.
var LINE_AFTER_SENT =
  /^[^\n]*\byour application was sent to ([^\n]+?)\.?[ \t\r]*(?:\n[ \t\r]*)+(?<name>[^\n]+)(?:\n[ \t\r]*)+\1\.?[ \t\r]*$/im;
// LinkedIn also names the job on one line: "title · company · location".
var DOT_TITLE = /^[^\S\n]*([^·\r\n]+?)[^\S\n]*·[^·\r\n]+·/m;
var DOT_COMPANY = /^[^·\r\n]+·[^\S\n]*([^·\r\n]+?)[^\S\n]*·/m;

// JobStreet plain text wraps near 80 columns, so its sentence may cross lines, but never a blank
// one. firstCapture joins the lines again.
var WRAPPED = "(?:[^\\n]|\\n(?![ \\t\\r]*\\n))";
// The company ends at a period that closes a line, or one that does not follow an abbreviation.
var SENTENCE_END = "(?=\\.[ \\t\\r]*(?:\\n|$)|(?<!\\b(?:Inc|Corp|Co|Ltd|St|Sta|Phils|Intl|Mfg))\\.\\s)";
// Below "... and discover more below." the job is listed again: title, then company.
var LISTED = "discover\\s+more\\s+below\\.[ \\t\\r]*(?:\\n[ \\t\\r]*)+";

// A platform rule without a basis is a placeholder shape, not checked against a real email.
var RULES = [
  rule("jobstreet-applied", "JobStreet application", "jobstreet", "applied",
    [/\bapplication (?:for .{2,100}? )?was successfully submitted\b/i],
    [/\bapplication (?:for .{2,100}? )?was successfully submitted\b/i], {
      company: [
        new RegExp("\\bwas\\s+successfully\\s+submitted\\s+to\\s+(" + WRAPPED + "+?)" + SENTENCE_END, "i"),
        new RegExp("\\bwas\\s+successfully\\s+submitted\\s+to\\s+(.+?)" + END, "im"), // No period.
        new RegExp(LISTED + "[^\\n]+(?:\\n[ \\t\\r]*)+([^\\n]+)", "i"),
      ],
      title: [
        new RegExp("\\bapplication\\s+for\\s+(" + WRAPPED + "{2,200}?)\\s+was\\s+successfully\\b", "i"),
        new RegExp(LISTED + "([^\\n]+)", "i"),
      ],
    }, "owner-example:jobstreet-confirmation", ["e.jobstreet.com"]),
  rule("linkedin-applied", "LinkedIn application", "linkedin", "applied",
    [/^(?:[^,]{1,60}, )?your application was sent to /i], [], {
      company: [DOT_COMPANY, /\bapplication was sent to (.+)$/im],
      title: [DOT_TITLE, LINE_AFTER_SENT],
      scope: linkedinOwnJob,
      link: linkedinLink,
    }, "owner-example:linkedin-confirmation"),
  rule("linkedin-rejected", "LinkedIn rejection", "linkedin", "rejected",
    [], [/\bwill not be moving forward\b/i], {
      company: [/^your update from (.+)$/im, /^your application to .+ at (.+)$/im],
      title: [/^your application to (.+) at /im],
      link: linkedinOwnLink,
    }, "owner-example:linkedin-rejection"),
  rule("indeed-applied", "Indeed application", "indeed", "applied",
    [/^indeed application:/i], [], {
      // The body is "Application submitted", the title, then "company - location".
      company: [/^application submitted\s*\n\s*[^\n]+\n\s*([^\r\n]+?) [-–] /im],
      title: [/^indeed application:[ \t]*(.+)$/im],
      link: false, // The example has no job link (INDEED_LINK waits for one that does).
    }, "owner-example:indeed-confirmation"),
  rule("kalibrr-applied", "Kalibrr application", "kalibrr", "applied",
    [/^application sent to .+ at /i], [], {
      // The first group is greedy, so the split is on the last " at ".
      company: [/^application sent to .+ at (.+)$/im],
      title: [/^application sent to (.+) at /im],
      link: false,
    }, "owner-example:kalibrr-confirmation"),
  generic("generic-rejected", "Rejection wording", "rejected"),
  generic("generic-interview", "Interview wording", "interviewing"),
  generic("generic-exam", "Exam invitation", "screening"),
  generic("generic-applied", "Application confirmation", "applied"),
];

function senderAddress(from) {
  return (/<([^<>]*)>\s*$/.exec(from) || [null, from])[1].trim().toLowerCase();
}

function senderDomain(from) {
  // Without an address the header may be only a person's name.
  var found = /^[^\s@]+@([^\s@]+)$/.exec(senderAddress(from));
  return found ? found[1] : "";
}

function inDomains(domain, domains) {
  return domains.some(function (d) {
    return domain === d || domain.endsWith("." + d);
  });
}

// Match text, one statement per sentence, paragraph or line that opens with a condition. A
// statement that STARTS with one is dropped ("If shortlisted, we would like to invite you").
// "When" and "once" also tell the past, so they need a word that looks ahead. Only a lowercase
// "may" is such a word: "May" is the month.
var CONDITION =
  /^\W*(?:(?:if|should|unless|in case)\b|(?:when|once(?!\s+(?:again|more)\b))\b(?=.*\b(?:will|we'll|may|might|would)\b))/i;

function statements(text) {
  return text
    .replace(/’/g, "'")
    .split(/\n\s*\n|(?<=[.!?])\s+|\n(?=(?:If|Should|Once|When|Unless|In case)\b)/)
    .map(function (s) {
      return s.replace(/\s+/g, " ").trim();
    })
    .filter(function (s) {
      return !CONDITION.test(
        s.replace(/\bmay\b/gi, function (word) {
          return word === "may" ? word : "";
        }),
      );
    });
}

// Whether the text before a phrase makes it only a possibility: "let you know if <phrase>", or
// "note that if you hear nothing, <phrase>". "Even if" does not. ponytail: a condition after the
// phrase is not seen, because a real invitation can end in "if" too.
var IF_BEFORE = /(?<!\beven )\b(?:if|unless|in case)\b(?:,[^,]*,)?[^,;:–—]*$/i;
var IF_LEADS =
  /(?:,|\b(?:that|and|but)) (?!(?:if|should) you\b[^,]*\b(?:interested|available)\b)(?:if|unless|in case|should (?:you|we|your))\b[^;:–—]*,(?! (?:and|but|so|as)\b)[^,;:–—]*$/i;

function says(pattern, statement) {
  return Array.from(statement.matchAll(new RegExp(pattern.source, pattern.flags + "g"))).some(function (found) {
    var before = statement.slice(0, found.index);
    return /^thank/i.test(found[0]) || (!IF_BEFORE.test(before) && !IF_LEADS.test(before));
  });
}

function matches(r, msg, domain) {
  var sender =
    !r.fromDomains.length ||
    r.fromDomains.indexOf(senderAddress(msg.from)) >= 0 ||
    inDomains(domain, r.fromDomains);
  if (!r.enabled || !sender) return false;
  function hit(patterns, text) {
    return statements(text).some(function (s) {
      return patterns.some(function (p) {
        return says(p, s);
      });
    });
  }
  // A reply keeps the subject of the mail it answers.
  return (!REPLY.test(msg.subject) && hit(r.subject, msg.subject)) || hit(r.body, msg.body);
}

var CONNECTORS = ["and", "of", "the", "&", "de", "ng", "sa", "for", "-"];
// A title made only of these says nothing ("the open position").
var FILLER = ["open", "a", "the", "this", "position", "role", "opportunity", "vacancy", "job"];
// Job boards and applicant tracking systems send the email; they are not the employer.
// Matched on the leading word, so "Indeed Apply" is out and "Leverage" is in.
var NOT_EMPLOYERS =
  /^(?:jobstreet|seek|linkedin|indeed|kalibrr|workable|greenhouse|lever|workday|myworkday|smartrecruiters)\b/i;

// An amount written without a currency sign: after a currency word, grouped, "50k" or 5+ digits.
var MONEY =
  /\b(?:(?:php|p|rs\.?|inr|usd) ?(?:\d{1,3}(?:[,.]\d{3})+|\d{4,})|\d{1,3}(?:[,.]\d{3})+|\d+k\b|\d{5,})/i;

// A title keeps plain numbers ("ISO 27001", "4K", "25k-30k"): it is cut only at a currency code, a
// comma-grouped number or pay-period wording, with the currency word and number that lead into it.
// "PHP 8" and "P3" are not money, so those two words need more digits than the rest.
var TITLE_PAY =
  /(?:\b(?:php|usd|rs\.?|inr|p) ?)?(?:\d{1,3}(?:,\d{3})+|(?:\d[\d.]*k? ?)?\bper (?:month|year|hour|annum)\b|\d[\d.]*k? ?(?:\/ ?(?:month|year|hour)|monthly|annually|hourly)\b)|\b(?:sgd|eur|inr|rs\.?) ?\d|\b(?:php|usd) ?(?:\d{2}|\d+k\b)|\bp ?(?:\d{4}|\d+k\b)/i;

// Subjects of JobStreet mail that is never about the user's application. buildQuery leaves them out
// of the search; classify ignores any that arrive anyway.
var JOBSTREET_NOTICES = [
  "has viewed your application",
  "job has closed",
  "new activity in jobs you applied for",
  "job alert",
  "save your searches",
];

// JobStreet's stand-in for an employer who hides the name.
var HIDDEN_EMPLOYER = /^private advertiser\b/i;

// Where a capture is cut. Only a company is cut at " - " and "|": titles use both.
var COMPANY_CUT = / [-–] |[?;:|\n]| \(|[$₱€£]|\b(?:PHP|USD) ?\d{2}/;
var TITLE_CUT = /[?;:\n]| \(|[$₱€£]|\b(?:PHP|USD) ?\d{2}/;
// What a cut can leave at the end: "Engineer |", "Engineer -" or the "*" of "*Engineer*".
var TRAILING = /(?:\s+[-–—\/|]|\s*[*_]|[|.,!])+$/;

// Seven digits or more, spaced or not, but not two years ("2026-2027").
var PHONE = /\+?(?!\b20\d\d ?[-–] ?20\d\d\b)(?<!\d[ -]?)\d(?:[ ().-]*\d){6,}/;

// A capture often runs on into a sentence, a recruiter or an address. A company is the leading run
// of name-like words; a title is often sentence case, so it only gets the cuts and the cap.
// ponytail: an all-lowercase brand is dropped; loosen it when a real email shows the need.
function cleanName(value, maxWords, capitalised) {
  if (/@|:\/\//.test(value)) return "";
  if (capitalised) value = value.split(PHONE)[0];
  var cut = value.split(capitalised ? MONEY : TITLE_PAY)[0].split(capitalised ? COMPANY_CUT : TITLE_CUT)[0];
  // A number that starts after the cut is a job ID or pay, and is gone already.
  if (!capitalised && value.search(PHONE) >= 0 && value.search(PHONE) < cut.length) return "";
  var words = cut.trim().replace(/^[*_]+/, "").split(/\s+/);
  var kept = HIDDEN_EMPLOYER.test(words.join(" ")) ? 2 : 0; // Words that need no capital.
  var end = 0;
  while (end < words.length && end < maxWords) {
    var word = words[end];
    if (capitalised && end >= kept && !/[\p{Lu}\p{N}]/u.test(word) && CONNECTORS.indexOf(word) < 0) break;
    end++;
  }
  // "Examplia Labs and Maria Santos will call": the name ran on into another sentence. A place or
  // purpose after it ("Smith and Co in ...") is no such sign.
  var and = words.indexOf("and");
  var ranOn = end < words.length && end < maxWords && !/^(?:in|on|as|via|through|based)$/.test(words[end]);
  if (capitalised && ranOn && and > 0 && and < end) end = and;
  while (end && CONNECTORS.indexOf(words[end - 1]) >= 0) end--;
  var name = words.slice(0, end).join(" ").replace(capitalised ? /[.,!*_]+$/ : TRAILING, "");
  var filler = name.toLowerCase().split(" ").every(function (w) {
    return FILLER.indexOf(w) >= 0;
  });
  return !capitalised && filler ? "" : name;
}

function firstCapture(patterns, msg, maxWords, capitalised) {
  for (var i = 0; i < patterns.length; i++) {
    var texts = [msg.subject, msg.body];
    for (var j = 0; j < texts.length; j++) {
      var found = patterns[i].exec(texts[j]);
      var name = found ? cleanName((found.groups ? found.groups.name : found[1]).replace(/\s+/g, " "), maxWords, capitalised) : "";
      if (name) return name;
    }
  }
  return "";
}

// Job boards, applicant tracking systems, mailers and free mail: their domain is not the employer.
// A bare word blocks that name under any suffix; an entry with a dot blocks that domain only.
var NOT_EMPLOYER_DOMAINS = (
  "linkedin jobstreet seek jobsdb indeed indeedemail kalibrr " +
  "greenhouse greenhouse-mail lever workday myworkday myworkdayjobs smartrecruiters jobvite " +
  "ashby ashbyhq bamboohr workable workablemail icims taleo successfactors recruitee breezy " +
  "teamtailor applytojob zohorecruit pinpoint.email recooty.com " +
  "sendgrid amazonses mailgun mandrill mandrillapp mailchimp mailchimpapp mcsv rsgsv mcdlv " +
  "list-manage mailchi.mp constantcontact ccsend hubspot hubspotemail hs-send hubspotlinks " +
  "mailjet mjt.lu postmarkapp mtasv brevo sendinblue sendibm1 sparkpost sparkpostmail " +
  "gmail googlemail yahoo ymail rocketmail outlook hotmail live msn icloud me aol proton " +
  "protonmail pm.me gmx zoho zohomail mail.com"
).split(" ");

// "careers.examplia.com.ph" is "Examplia": the label before the suffix, where a country code
// may have a second level ("com.ph", "co.uk"). "" when the domain cannot name an employer.
function domainCompany(domain) {
  if (!/^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(domain)) return "";
  var labels = domain.split(".");
  if (/(?:^|\.)(?:com|co|net|org|edu|gov|ac|or|ne)\.[a-z]{2}$/.test(domain)) labels.pop();
  var name = labels[labels.length - 2];
  var dotted = NOT_EMPLOYER_DOMAINS.filter(function (d) {
    return d.indexOf(".") >= 0;
  });
  var blocked = NOT_EMPLOYER_DOMAINS.indexOf(name) >= 0 || inDomains(domain, dotted);
  if (!name || name.startsWith("xn--") || blocked) return "";
  return name[0].toUpperCase() + name.slice(1);
}

// The only links sent: job pages whose whole address is known. A path can hold a personal token,
// so any other link is left out, and so are queries, fragments and credentials.
var JOB_PAGES = [
  /^https?:\/\/(?:www\.|[a-z]{2}\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/\d+\/?(?=[?#]|$)/i,
  /^https?:\/\/(?:www\.|[a-z]{2}\.)?jobstreet\.com(?:\.[a-z]{2})?\/job\/\d+\/?(?=[?#]|$)/i,
];

// What comes before a list of other jobs.
function ownPart(body) {
  return body.split(
    /\b(?:similar|recommended|suggested|other|more|related) (?:jobs|roles|openings|positions|opportunities)\b|\bjobs (?:you may|you might|for you|based on|like)\b/i,
  )[0];
}

// The page that all these links lead to. Undefined when they name more than one job, or when one is
// not a known page: the mail's own job is then not certain, and Talaan matches on the link first.
function onlyLink(links) {
  var pages = (links || []).map(function (link) {
    var url = link.replace(/[.,;:!?]+$/, "");
    var page = JOB_PAGES.map(function (pattern) {
      return pattern.exec(url);
    }).find(Boolean);
    return page ? linkedinLink(page[0]) || page[0] : "";
  });
  var same = pages.every(function (page) {
    return page === pages[0];
  });
  return (same && pages[0]) || undefined;
}

// The one link that keeps a query is the jk of an Indeed link that the matched rule's own pattern
// found. Otherwise the job the mail's jobs and careers links agree on.
function jobLink(body, own) {
  var found = own && own.exec(body);
  if (found) {
    var parts = /^(https?:\/\/)(?:[^\/?#]*@)?([^\/?#]*)/i.exec(found[0]);
    return parts[1] + parts[2] + "/viewjob?jk=" + /[?&]jk=(\w+)$/i.exec(found[0])[1];
  }
  return onlyLink(ownPart(body).match(/\bhttps?:\/\/[^\s<>"')?#]*\/(?:jobs?|careers?)\/[^\s<>"')]+/gi));
}

// A LinkedIn rejection also links to searches and settings, so only job pages are compared, and one
// must carry the "View job:" label.
function linkedinOwnLink(body) {
  var own = ownPart(body);
  if (!/\bview job:\s*https?:/i.test(own)) return undefined;
  return onlyLink(own.match(/\bhttps?:\/\/(?:[\w-]+\.)?linkedin\.com\/(?:comm\/)?jobs\/view\/\d+(?=[\/?#\s]|$)/gi));
}

// A staffing agency's advert: company, role and pay as fields, and a button to apply.
var PITCH = [
  /^\W*company[ \t]*:/im,
  /^\W*role[ \t]*:/im,
  /^\W*(?:pay|pay rate|rate|salary|compensation)[ \t]*:/im,
  /\bcomplete your application\b/i,
];

var REPLY = /^\s*(?:re|aw|sv)\s*:/i;
var FORWARD = /^\s*fwd?\s*:/i;
var WROTE = /^[ \t]*On\b[^\n]{0,200}(?:\n[^\n]{0,200}){0,2}\bwrote:[ \t]*$/im;
var ORIGINAL = /^[ \t]*-{2,}[ \t]*Original Message[ \t]*-{2,}/im;
var HEADERS = /^[ \t]*\*?From:.*\n[ \t]*\*?(?:Sent|Date):/im;

// The body without the mail it answers: that event already has its card. A forwarded mail is kept,
// because it is the news itself.
function unquoted(subject, body) {
  var text = body.replace(/\r\n/g, "\n");
  var reply = REPLY.test(subject);
  var forward = FORWARD.test(subject);
  var wrote = WROTE.exec(text);
  if (!reply && !wrote && (forward || !ORIGINAL.test(text))) return body;
  // Quoted with ">": only those lines go, so an answer written below them stays.
  if (wrote && /^\s*>/.test(text.slice(wrote.index + wrote[0].length))) text = text.replace(wrote[0], "");
  text = text.replace(/^[ \t]*>.*$/gm, "");
  [WROTE].concat(forward ? [] : ORIGINAL, reply ? HEADERS : []).forEach(function (start) {
    var at = text.search(start);
    if (at >= 0) text = text.slice(0, at);
  });
  return text;
}

// Banks, embassies and schools take applications too. ponytail: a list, so a kind that is not on it
// still makes a "(check)" card; add it when a real email shows the need.
var OTHER_THING = "(?:credit cards?|(?:\\w+ )?loans?|mortgages?|visas?|scholarships?|admissions?|insurance|passports?)";
var OTHER_APPLICATION = new RegExp(
  "\\b(?:" + OTHER_THING + " application|(?:application|applying) for (?:an? |the |your |our )?(?:\\w+ )?" +
    // "Loan Officer" and "Insurance Application Developer" are jobs.
    OTHER_THING + ")\\b(?! (?!(?:at|with|to|for|and|has|was|is|could|cannot|status|update)\\b)\\w)",
  "i",
);
var JOB_WORD =
  /(?<!\bin a )\bposition\b|\b(?:role|candidates?|candidacy|recruit\w*|hiring|vacanc(?:y|ies)|job|employment)\b/i;

// null: not a job email. {skip, ruleId}: one we cannot use. Otherwise the match.
function classify(msg, rules) {
  var domain = senderDomain(msg.from);
  var subject = msg.subject.toLowerCase().replace(/\s+/g, " ");
  var notice = JOBSTREET_NOTICES.some(function (phrase) {
    return subject.indexOf(phrase) >= 0;
  });
  if (notice && inDomains(domain, PLATFORM_DOMAINS.jobstreet)) return null;
  msg = Object.assign({}, msg, { body: unquoted(msg.subject, msg.body) });
  function rank(r) {
    return KINDS.indexOf(r.proposedStatus) * 2 + (r.platform ? 0 : 1);
  }
  var r = (rules || RULES)
    .filter(function (candidate) {
      return matches(candidate, msg, domain);
    })
    .sort(function (a, b) {
      return rank(a) - rank(b);
    })[0];
  if (!r) return null;
  var words = msg.subject + "\n" + msg.body;
  if (!r.platform && OTHER_APPLICATION.test(words) && !JOB_WORD.test(words)) return null;
  // Only an invitation can come from an advert: a confirmation or rejection is never hidden.
  var invitation = r.proposedStatus === "interviewing" || r.proposedStatus === "screening";
  var advert = PITCH.every(function (p) {
    return p.test(msg.body);
  });
  if (invitation && advert) return null;

  // Some rules read only part of the body.
  var scope = r.extract.scope || String;
  var body = scope(msg.body);
  var link = r.extract.link;
  // What the plain text does not name is looked for in the HTML. The kind is already decided.
  var formatted;
  function read(patterns, maxWords, capitalised) {
    var found = firstCapture(patterns, { subject: msg.subject, body: body }, maxWords, capitalised);
    if (found || !msg.html) return found;
    if (formatted === undefined) formatted = scope(unquoted(msg.subject, htmlToText(msg.html)));
    return firstCapture(patterns, { subject: msg.subject, body: formatted }, maxWords, capitalised);
  }
  var company = read(r.extract.company, 8, true);
  var review = r.review;
  if (!company) {
    company = domainCompany(domain);
    review = true;
  }
  if (!company || NOT_EMPLOYERS.test(company)) return { skip: "no_company", ruleId: r.id };
  var title = read(r.extract.title, 12);
  if (!title && r.proposedStatus === "applied") return { skip: "no_title", ruleId: r.id };
  return {
    ruleId: r.id,
    label: r.label,
    type: r.type,
    proposedStatus: r.proposedStatus,
    company: company,
    jobTitle: title || NO_TITLE,
    jobUrl: link === false ? undefined : typeof link === "function" ? link(body) : jobLink(body, link),
    review: review || !title || HIDDEN_EMPLOYER.test(company),
  };
}

// Reads only likely senders and subjects. ponytail: a rejection from a company domain under an
// unrelated subject is never read; add phrases here when a real one is missed.
function buildQuery(days, before, olderThan) {
  var words = ["application", "applying", "applied", "interview", "candidacy", "exam", "assessment"];
  var terms = words.map(function (w) {
    return "subject:" + w;
  });
  Object.keys(PLATFORM_DOMAINS).forEach(function (p) {
    PLATFORM_DOMAINS[p].forEach(function (d) {
      terms.push("from:" + d);
    });
  });
  var older = olderThan ? " older_than:" + olderThan + "d" : "";
  var range = "} newer_than:" + days + "d" + older + (before ? " before:" + before : "");
  var notices = JOBSTREET_NOTICES.map(function (phrase) {
    return 'subject:"' + phrase + '"';
  });
  var from = "from:{" + PLATFORM_DOMAINS.jobstreet.join(" ") + "}";
  var excluded = " -(" + from + " {" + notices.join(" ") + "})";
  return "{" + terms.join(" ") + range + excluded + " -from:me";
}
