// What is sent to Talaan, which labels a thread gets, and how far back a run reads.

var DAY_MS = 86400000;
var LABELS = { applied: "Talaan/Applied", interviewing: "Talaan/Interview", rejected: "Talaan/Rejected" };

// The server counts code points and rejects NUL and lone surrogates.
function clip(text, max) {
  return Array.from(text.replace(/[\0\p{Surrogate}]/gu, "").trim()).slice(0, max).join("").trim();
}

// The server rejects the whole item for a bad job_url or from_domain, so those are left out.
function usableUrl(url) {
  var found = /^https?:\/\/[a-z0-9.-]+(?::(\d{1,5}))?(?:[\/?#]\S*)?$/i.exec(url || "");
  var ok = found && url.length <= 2000 && !/\p{Cc}/u.test(url) && !(found[1] > 65535);
  return ok ? url : "";
}

function usableDomain(domain) {
  var host = /^(?=.{1,100}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;
  return host.test(domain) ? domain : "";
}

// A fixed whitelist: extracted fields only, never the subject, body or address.
function toItem(msg, match) {
  var suffix = match.review ? " (check)" : "";
  var item = {
    type: match.type,
    company: clip(match.company, 200),
    job_title: clip(match.jobTitle, 200),
    proposed_status: match.proposedStatus,
    // The Manila date (UTC+8, no daylight saving).
    event_date: new Date(Number(msg.date) + 8 * 3600000).toISOString().slice(0, 10),
    // No URL without a title: a URL match would attach the card and hide the application picker.
    job_url: match.jobTitle === NO_TITLE ? "" : usableUrl(match.jobUrl),
    source: "gmail_script",
    source_key: clip("gmail:" + msg.id + ":" + match.ruleId, 200),
    rule_label: clip(match.label, 60 - suffix.length) + suffix,
    from_domain: usableDomain(senderDomain(msg.from)),
  };
  Object.keys(item).forEach(function (key) {
    if (!item[key]) delete item[key];
  });
  return item;
}

function labelsFor(match) {
  return [LABELS[match.proposedStatus]].concat(match.review ? ["Talaan/Review"] : []);
}

// props are strings from Script Properties: lastComplete (TALAAN_LAST_COMPLETE, epoch ms),
// resumeBefore (TALAAN_RESUME_BEFORE, epoch seconds) and chainStarted (TALAAN_CHAIN_STARTED,
// epoch ms). 60 days is the most the server's dedupe allows.
function planWindow(props, now) {
  var last = Number(props.lastComplete || NaN);
  var days = isNaN(last) ? 30 : Math.min(60, Math.max(3, Math.ceil((now - last) / DAY_MS) + 1));
  var before = /^\d+$/.test(props.resumeBefore) ? props.resumeBefore : "";
  return before ? { days: days, before: before } : { days: days };
}

// The props after a run; a missing key means delete that property. run: startedAt (epoch ms),
// complete, and resumeBefore when the time budget stopped it. lastComplete is when the chain of
// runs STARTED: mail that arrived while it was resuming is newer than anything it listed.
function advanceWindow(props, run) {
  var started = props.chainStarted || String(run.startedAt);
  if (run.complete) return { lastComplete: started };
  if (!run.resumeBefore) return props;
  var next = { resumeBefore: String(run.resumeBefore), chainStarted: started };
  if (props.lastComplete) next.lastComplete = props.lastComplete;
  return next;
}
