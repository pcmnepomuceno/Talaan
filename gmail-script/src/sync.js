// What is sent to Talaan, which labels a thread gets, and how far back a run reads.

var DAY_MS = 86400000;
var LABELS = { applied: "Talaan/Applied", interviewing: "Talaan/Interview", rejected: "Talaan/Rejected" };
var LABEL_NAMES = Object.values(LABELS).concat("Talaan/Review");
// Gmail rejects a label whose colors are not in its fixed palette (users.labels, LabelColor).
var LABEL_COLORS = {
  "Talaan/Applied": { backgroundColor: "#285bac", textColor: "#ffffff" }, // blue
  "Talaan/Interview": { backgroundColor: "#0b804b", textColor: "#ffffff" }, // green
  "Talaan/Rejected": { backgroundColor: "#cc3a21", textColor: "#ffffff" }, // red
  "Talaan/Review": { backgroundColor: "#ffad47", textColor: "#000000" }, // orange
};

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
  // A status with no label of its own (screening) gets only the review label.
  return [LABELS[match.proposedStatus]].concat(match.review ? "Talaan/Review" : []).filter(Boolean);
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
// complete, and resumeBefore when the time budget or Gmail's rate limit stopped it. lastComplete is when the chain of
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

function refusedToken(code) {
  return new Error(
    "Talaan refused the token (" + code + "). Create a new token and update TALAAN_TOKEN.",
  );
}

// POSTs one batch: {results}, or {stop: reason}. A timeout or 5xx is retried once; that is safe
// because the server dedupes on source_key. A refused token throws, so Apps Script emails the
// user. Nothing the server or the exception says is logged.
function postBatch(deps, items, token, deadline) {
  var request = {
    method: "post",
    contentType: "application/json",
    headers: { Authorization: "Bearer " + token },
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
      throw refusedToken(code);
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

var RATE_LIMIT = /rate.?limit|quota|too many (?:concurrent )?requests|too many times|\b429\b/i;

// Gmail errors worth waiting for.
var SERVER_ERROR = /backend error|server error|internal error|service (?:is )?(?:currently )?unavailable|\b5\d\d\b/i;
var BACKOFF_MS = [1000, 2000, 4000];
// Between full reads: Gmail allows 6,000 quota units a minute and one costs 60, so stay under 90.
var READ_GAP_MS = 700;

function errorText(error) {
  return String((error && error.message) || error);
}

// What the log says about an unreadable message. Only the Gmail get call's own message is quoted:
// any later error can carry mail text.
function failureReason(error, fetched, token) {
  if (fetched) {
    return error && error.mimeType ? "decode_error (" + error.mimeType + ")" : "other";
  }
  var text = errorText(error);
  var kind = RATE_LIMIT.test(text) ? "rate_limit" : SERVER_ERROR.test(text) ? "server_error"
    : /not.?found|\b404\b/i.test(text) ? "not_found" : "other";
  return kind + " (" + text.split(token).join("[token]").replace(/\s+/g, " ").slice(0, 100) + ")";
}

// A sender for the dry run log.
function logDomain(from) {
  return usableDomain(senderDomain(from)) || "unknown";
}

function topCounts(counts, most) {
  return Object.keys(counts)
    .sort(function (a, b) {
      return counts[b] - counts[a] || a.localeCompare(b);
    })
    .slice(0, most)
    .map(function (key) {
      return key + " " + counts[key];
    })
    .join(", ");
}

function readMessage(raw, decode) {
  var part = bodyPart(raw.payload, decode);
  return {
    id: raw.id,
    threadId: raw.threadId,
    from: headerValue(raw.payload, "From"),
    subject: headerValue(raw.payload, "Subject"),
    body: part.text,
    html: part.type === "text/plain" ? part.html : "", // Else the body already is the HTML's text.
    date: Number(raw.internalDate),
  };
}

function labelIdsByName(deps) {
  var ids = {};
  deps.gmail.labels().forEach(function (label) {
    ids[label.name] = label.id;
  });
  LABEL_NAMES.forEach(function (name) {
    if (!ids[name]) deps.log("Label " + name + " is missing; run talaanSetup to recreate it.");
  });
  return ids;
}

function addOne(counts, key) {
  counts[key] = (counts[key] || 0) + 1;
}

var ANSWERED = ["created", "duplicate", "already_tracked"];

// Labels the threads Talaan now holds. Returns a stop reason, or null.
function applyResults(deps, batch, results, labelIds, summary) {
  var fields = [];
  var refused = 0;
  var full = false;
  results.forEach(function (result, i) {
    addOne(summary.results, result.status);
    if (result.status === "inbox_full") full = true;
    if (result.status === "rejected") {
      refused++;
      (result.errors || []).forEach(function (e) {
        var field = String(e.field || "item");
        if (fields.indexOf(field) < 0) fields.push(field);
      });
    }
    if (ANSWERED.indexOf(result.status) < 0) return;
    var ids = batch[i].labels
      .map(function (name) {
        return labelIds[name];
      })
      .filter(Boolean);
    if (!ids.length) return;
    try {
      deps.gmail.addLabels(batch[i].threadId, ids);
    } catch (e) {
      deps.log("Could not label thread " + batch[i].threadId + ".");
    }
  });
  if (refused) deps.log("Rejected items: " + refused + "; fields: " + fields.join(", ") + ".");
  return full ? "inbox full" : null;
}

var WINDOW_PROPS = {
  lastComplete: "TALAAN_LAST_COMPLETE",
  resumeBefore: "TALAAN_RESUME_BEFORE",
  chainStarted: "TALAAN_CHAIN_STARTED",
};

function readWindow(props) {
  var stored = {};
  Object.keys(WINDOW_PROPS).forEach(function (key) {
    var value = props.get(WINDOW_PROPS[key]);
    if (value) stored[key] = value;
  });
  return stored;
}

function writeWindow(props, next) {
  Object.keys(WINDOW_PROPS).forEach(function (key) {
    if (next[key]) props.set(WINDOW_PROPS[key], next[key]);
    else props.remove(WINDOW_PROPS[key]);
  });
}

// The lock keeps runs from overlapping, dry runs included. options.older looks at mail 30 to 60
// days old, and is always a dry run.
function runOnce(deps, options) {
  if (!deps.lock.tryLock()) {
    deps.log("Another run is in progress; skipping.");
    return;
  }
  try {
    var older = Boolean(options && options.older);
    syncMail(deps, older || Boolean(options && options.dryRun), older);
  } finally {
    deps.lock.release();
  }
}

// One pass over the search window, newest first. Logs counts and ids, never mail text.
// A dry run only reads: no POST, no label calls, no property writes.
function syncMail(deps, dryRun, older) {
  var token = deps.props.get("TALAAN_TOKEN");
  if (!token) {
    deps.log("TALAAN_TOKEN is not set; nothing to do.");
    return;
  }
  var labelIds = dryRun ? {} : labelIdsByName(deps);
  var startedAt = deps.now();
  var deadline = startedAt + TIME_BUDGET_MS;
  var readUntil = deadline - POST_RESERVE_MS;
  var stored = readWindow(deps.props);
  var plan = planWindow(stored, startedAt);
  var query = older ? buildQuery(60, "", 30) : buildQuery(plan.days, plan.before);
  var summary = { read: 0, results: {}, skipped: {}, stopped: null };
  var pending = [];
  var stop = null;
  var late = false; // No more reading, but what was read can still be posted.
  var failing = false; // The same, because too many reads are failing, or Gmail keeps refusing.
  var halted = null; // The stop reason when Gmail keeps refusing.
  var oldest = null; // The oldest message read, for the resume cursor.
  var format = "none"; // How body.data arrived: the type only, for the summary.
  var lastRead = null;
  var otherSenders = {}; // Dry run: not_job mail by sender domain.

  // Sleeps only if reading time is left afterwards; otherwise the run is late.
  function pause(ms) {
    if (deps.now() + ms >= readUntil) late = true;
    else deps.sleep(ms);
    return !late;
  }

  function decode(data, charset) {
    format = typeof data === "string" ? "string" : "bytes";
    return deps.decode(data, charset);
  }

  function send() {
    if (dryRun) {
      pending.forEach(function (p) {
        deps.log("Would post " + JSON.stringify(p.item) + "; labels: " + p.labels.join(", "));
        addOne(summary.results, "would_post");
      });
      pending = [];
      return null;
    }
    var items = pending.map(function (p) {
      return p.item;
    });
    var answer = postBatch(deps, items, token, deadline);
    if (answer.stop) return answer.stop;
    var batch = pending;
    pending = [];
    return applyResults(deps, batch, answer.results, labelIds, summary);
  }

  function reached(date) {
    if (oldest === null || date < oldest) oldest = date;
  }

  // More than a quarter of the reads failing is an outage, not a few bad messages. Under 8 reads
  // the share says too little.
  function outage() {
    var failed = summary.skipped.read_error || 0;
    var tried = failed + summary.read;
    return tried >= 8 && failed * 4 > tried;
  }

  // Reading, decoding and classifying all count as the read: tried twice, then skipped. A rate
  // limit or server error from Gmail is instead retried after each backoff; if the time runs out
  // first, the message is left for the next run. If a rate limit outlasts them all, the run halts.
  // A server error is skipped once, since it can belong to that one message; a second one halts. The
  // skip has its own count, so the run can still complete: it is not a sign of an outage.
  function take(id, waited, retried) {
    var gap = lastRead === null ? 0 : lastRead + READ_GAP_MS - deps.now();
    if (gap > 0 && !pause(gap)) return;
    lastRead = deps.now();
    var raw = null;
    var fetched = false;
    try {
      raw = deps.gmail.get(id);
      fetched = true;
      var msg = readMessage(raw, decode);
      var match = classify(msg);
      var entry = match && !match.skip && {
        item: toItem(msg, match),
        threadId: msg.threadId,
        labels: labelsFor(match),
        date: msg.date,
      };
    } catch (e) {
      var text = fetched ? "" : errorText(e);
      var limited = RATE_LIMIT.test(text);
      var temporary = limited || SERVER_ERROR.test(text);
      if (temporary && waited < BACKOFF_MS.length) {
        if (pause(BACKOFF_MS[waited])) take(id, waited + 1, retried);
        return;
      }
      if (!temporary && !retried) return take(id, waited, true);
      deps.log("Could not read message " + id + ": " + failureReason(e, fetched, token));
      if (temporary && !limited && !summary.skipped.server_error) return addOne(summary.skipped, "server_error");
      if (temporary) {
        halted = limited ? "Gmail rate limit" : "Gmail server error";
        return;
      }
      // Fetched but not decoded: its date is known, so the cursor goes before it.
      if (raw && raw.internalDate) reached(Number(raw.internalDate) - 1000);
      return addOne(summary.skipped, "read_error");
    }
    summary.read++;
    reached(msg.date);
    if (dryRun && match && match.skip) {
      deps.log("Skipped " + id + ": " + match.skip + "; from_domain " + logDomain(msg.from) + "; rule " + match.ruleId);
    }
    if (dryRun && !match) addOne(otherSenders, logDomain(msg.from));
    if (!entry) return addOne(summary.skipped, match ? match.skip : "not_job");
    pending.push(entry);
  }

  var pageToken;
  do {
    var page = deps.gmail.listIds(query, pageToken);
    for (var i = 0; i < page.ids.length && !stop && !late; i++) {
      if (deps.now() >= readUntil) {
        late = true;
        break;
      }
      take(page.ids[i], 0);
      if (pending.length === BATCH) stop = send();
      if (halted || outage()) {
        failing = true;
        break;
      }
    }
    pageToken = page.nextPageToken;
  } while (pageToken && !stop && !late && !failing);
  if (!stop && pending.length) stop = send();
  if (!stop && late) stop = "time budget";
  // A run that could read none of what it tried is never complete, however few there were.
  var blind = !summary.read && summary.skipped.read_error;
  if (outage() || blind) stop = "too many unreadable messages"; // Writes no property.
  if (halted && !stop) stop = halted; // A failed POST or an outage keeps its own reason.

  // Resume from the newest item still unposted, else from the oldest message read (which also
  // moves past mail that matched nothing). The 1 re-reads that second; the server dedupes.
  var from = pending.length
    ? Math.max.apply(null, pending.map(function (p) { return p.date; }))
    : oldest;
  var unreadable = summary.skipped.read_error || 0;
  // A quota refills, so a run it stopped is resumed. A server error writes nothing.
  var resumable = stop === "time budget" || stop === "Gmail rate limit";
  var next = advanceWindow(stored, {
    startedAt: startedAt,
    complete: !stop,
    resumeBefore: resumable && from !== null ? Math.floor(from / 1000) + 1 : "",
  });
  // The first backfill reached the end but missed a message: start the 30 days again.
  if (!stop && unreadable && !stored.lastComplete) next = {};
  if (!dryRun && next !== stored) writeWindow(deps.props, next);

  if (stop) deps.log("Stopping: " + stop + ".");
  summary.stopped = stop;
  var others = topCounts(otherSenders, 10);
  if (others) deps.log("not_job by from_domain: " + others);
  var counts = "read " + summary.read + ", unreadable " + unreadable + ", body format " + format;
  deps.log("Summary: " + counts + ". " + JSON.stringify(summary));
}
