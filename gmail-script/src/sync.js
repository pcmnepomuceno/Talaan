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

var RETRY_MIN_MS = 70000;

// The results of a 200, one per item in order, or null when the body is anything else.
function readResults(body, count) {
  try {
    var results = JSON.parse(body).results;
    var ok = results.length === count && results.every(function (r, i) {
      return r.index === i && typeof r.status === "string";
    });
    return ok ? results : null;
  } catch (e) {
    return null;
  }
}

// POSTs one batch: {results}, or {stop: reason}. A timeout or 5xx is retried once; that is safe
// because the server dedupes on source_key. A refused token throws, so Apps Script emails the
// user. Nothing the server or the exception says is logged.
function postBatch(deps, items, token, deadline) {
  var request = {
    method: "post",
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
    payload: JSON.stringify({ items: items }),
  };
  for (var attempt = 1; ; attempt++) {
    if (deps.now() >= deadline) return { stop: "time budget" };
    var response = null;
    try {
      response = deps.fetch(TALAAN_API + "/suggestions", request);
    } catch (e) {
      response = null;
    }
    var code = response && response.status;
    if (code === 401 || code === 403) {
      throw new Error(
        "Talaan refused the token (" + code + "). Create a new token and update TALAAN_TOKEN.",
      );
    }
    if (code === 200) {
      var results = readResults(response.body, items.length);
      return results ? { results: results } : { stop: "unexpected response" };
    }
    var failure = response ? "HTTP " + code : "no response";
    if ((response && code < 500) || attempt === 2) return { stop: failure };
    if (deadline - deps.now() < RETRY_MIN_MS) return { stop: "time budget" };
    deps.log("Talaan: " + failure + "; retrying once.");
    deps.sleep(5000);
  }
}
