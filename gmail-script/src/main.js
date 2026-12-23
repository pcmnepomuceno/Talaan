// Apps Script glue: the services behind runOnce, and the functions to run in the editor.
// Errors are not caught here, so a refused token reaches Apps Script's failure email.

// Throws only when there is no answer at all; an HTTP error is an answer.
function fetchTalaan(url, options) {
  var response = UrlFetchApp.fetch(url, Object.assign({ muteHttpExceptions: true }, options));
  return { status: response.getResponseCode(), body: response.getContentText() };
}

// body.data arrives as a base64url string or already decoded, as bytes.
function decodeBody(data, charset) {
  var bytes = typeof data === "string" ? Utilities.base64DecodeWebSafe(data) : data;
  var blob = Utilities.newBlob(bytes);
  try {
    return blob.getDataAsString(charset);
  } catch (e) {
    return blob.getDataAsString("UTF-8");
  }
}

function listLabels() {
  return Gmail.Users.Labels.list("me").labels || [];
}

// Everything that only reads. The dry run gets this and nothing more.
function readingDeps() {
  var properties = PropertiesService.getScriptProperties();
  var lock = LockService.getScriptLock();
  return {
    gmail: {
      listIds: function (query, pageToken) {
        var args = { q: query, maxResults: 100 };
        if (pageToken) args.pageToken = pageToken;
        var page = Gmail.Users.Messages.list("me", args);
        var ids = (page.messages || []).map(function (m) {
          return m.id;
        });
        return { ids: ids, nextPageToken: page.nextPageToken };
      },
      get: function (id) {
        return Gmail.Users.Messages.get("me", id, { format: "full" });
      },
    },
    props: {
      get: function (key) {
        return properties.getProperty(key);
      },
    },
    lock: {
      tryLock: function () {
        return lock.tryLock(0);
      },
      release: function () {
        lock.releaseLock();
      },
    },
    decode: decodeBody,
    sleep: function (ms) {
      Utilities.sleep(ms);
    },
    log: function (text) {
      console.log(text);
    },
    now: Date.now,
  };
}

function talaanRun() {
  var deps = readingDeps();
  var properties = PropertiesService.getScriptProperties();
  deps.gmail.labels = listLabels;
  deps.gmail.addLabels = function (threadId, ids) {
    Gmail.Users.Threads.modify({ addLabelIds: ids }, "me", threadId);
  };
  deps.props.set = function (key, value) {
    properties.setProperty(key, value);
  };
  deps.props.remove = function (key) {
    properties.deleteProperty(key);
  };
  deps.fetch = fetchTalaan;
  runOnce(deps);
}

function talaanDryRun() {
  runOnce(readingDeps(), { dryRun: true });
}

// A dry run over mail 30 to 60 days old, which the first real run does not reach.
function talaanDryRunOlder() {
  runOnce(readingDeps(), { older: true });
}

// By hand only, never called by the script: shows what the rules read in one message. What it
// logs is mail content.
function talaanShowText() {
  var deps = readingDeps();
  var id = (deps.props.get("DEBUG_MESSAGE_ID") || "").trim();
  if (!id) return deps.log("Add the script property DEBUG_MESSAGE_ID, then run this again.");
  try {
    var body = bodyPart(deps.gmail.get(id).payload, deps.decode);
  } catch (e) {
    return deps.log("Could not read message " + id + "."); // The error can quote the message.
  }
  var lines = body.text
    .split(/\r?\n/)
    .filter(function (line) {
      return line.trim();
    })
    .slice(0, 40);
  deps.log("Message " + id + ", part used: " + body.type);
  lines.forEach(deps.log);
  var inText = /\bhttps?:\/\//i.test(lines.join("\n"));
  var inHrefs = /<a\b[^<>]*?\shref\s*=\s*["']?\s*https?:/i.test(body.html);
  deps.log("Link in the shown text: " + (inText ? "yes" : "no"));
  deps.log("Link in the HTML part's hrefs: " + (inHrefs ? "yes" : "no"));
}

// Run once by hand, and again after changing the token or deleting a label.
function talaanSetup() {
  ScriptApp.requireAllScopes(ScriptApp.AuthMode.FULL);
  var token = PropertiesService.getScriptProperties().getProperty("TALAAN_TOKEN");
  if (!token) throw new Error("Add the script property TALAAN_TOKEN, then run talaanSetup again.");
  var answer = fetchTalaan(TALAAN_API + "/token/self", {
    headers: { Authorization: "Bearer " + token },
  });
  if (answer.status === 401 || answer.status === 403) throw refusedToken(answer.status);
  if (answer.status !== 200) {
    throw new Error("Talaan answered HTTP " + answer.status + ". Run talaanSetup again in a minute.");
  }
  var self = JSON.parse(answer.body);
  if (self.scopes.indexOf("suggestions:write") < 0) {
    throw new Error("This token cannot add suggestions. Create one that can.");
  }
  console.log("Token: " + self.name);

  var existing = listLabels().map(function (label) {
    return label.name;
  });
  // Only a label made here gets a color; one that is already there is the user's to style.
  LABEL_NAMES.forEach(function (name) {
    if (existing.indexOf(name) < 0) {
      Gmail.Users.Labels.create({ name: name, color: LABEL_COLORS[name] }, "me");
    }
  });
  var scheduled = ScriptApp.getProjectTriggers().some(function (trigger) {
    return trigger.getHandlerFunction() === "talaanRun";
  });
  if (!scheduled) ScriptApp.newTrigger("talaanRun").timeBased().everyHours(1).create();
  console.log(
    "Now open Triggers, edit the talaanRun trigger, and set Failure notifications to " +
      '"Notify me immediately".',
  );
}
