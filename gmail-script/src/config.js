// Settings. First in the source order, so they sit at the top of the paste file.
var TALAAN_API = "https://talaan-0rhm.onrender.com/api/v1";
var TIME_BUDGET_MS = 270000; // An Apps Script run is cut off at 6 minutes.
var POST_RESERVE_MS = 30000; // Reading stops this early, so what was read can be posted.
var BATCH = 20; // Items per POST (the server takes at most 50).
