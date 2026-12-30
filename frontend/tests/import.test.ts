// @vitest-environment jsdom
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/lib/http";
import { guessColumns, type Target } from "../src/lib/import-map";
import {
  buildRows,
  commitBody,
  commitImport,
  importErrorMessage,
  initialTick,
  MAX_BYTES,
  MAX_ROWS,
  clip,
  previewBody,
  previewImport,
  readPaste,
  rowIssues,
  statusWords,
  validateRow,
  type ImportRow,
  type StatusChoice,
} from "../src/lib/import";
import { asCsv, asPipe, asTsv, asTsvNoHeading, DATA_ROWS, importSheet } from "./fixtures/import-sheet";

const TODAY = "2026-06-15";
const NOW = Date.UTC(2026, 5, 15, 2, 0); // 10:00 in Manila
const HEADER = "company,job_name,status,mode_of_work,job_url,date_applied,remarks";
const GOOD = "Acme Test Co,Engineer,applied,remote,https://jobs.example.test/1,2026-06-10,Source: LinkedIn";
// What the screen does on Next, in one call: read, guess the columns, accept every status guess, build the rows.
function parsePaste(text: string, now: number = Date.now()) {
  const fail = (error: string) => ({ rows: [] as ImportRow[], unknownColumns: [] as string[], error, skipped: 0 });
  const read = readPaste(text);
  if ("error" in read) return fail(read.error);
  const { head, body } = read;
  const mapping = guessColumns(head);
  const choices: Record<string, StatusChoice> = {};
  for (const w of statusWords(head, body, mapping)) if (w.guess) choices[w.key] = { status: w.guess, keepWord: false };
  const built = buildRows(head, body, mapping, choices, {}, now);
  if ("error" in built) return fail(built.error);
  const unknownColumns = head.flatMap((h, i) => (mapping[i] === "ignore" && h.trim() ? [clip(h.trim().toLowerCase())] : []));
  return { rows: built.rows, unknownColumns, error: null as string | null, skipped: built.skipped };
}
const paste = (...lines: string[]) => parsePaste([HEADER, ...lines].join("\n"), NOW);
const one = (line: string) => paste(line).rows[0];

function reply(status: number, body: unknown, headers: Record<string, string> = {}) {
  return vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response(JSON.stringify(body), { status, headers }));
}
afterEach(() => vi.restoreAllMocks());

describe("header mapping", () => {
  it("maps columns by trimmed, case-insensitive name in any order", () => {
    const p = parsePaste(" Job_Name , COMPANY ,Status\nEngineer,Acme Test Co,applied", NOW);
    expect(p.error).toBeNull();
    expect(p.rows[0]).toMatchObject({ company: "Acme Test Co", job_name: "Engineer", status: "applied" });
  });

  it("lists unknown columns in a note and ignores their cells", () => {
    const p = parsePaste(`${HEADER},salary\n${GOOD},999`, NOW);
    expect(p.unknownColumns).toEqual(["salary"]);
    expect(p.rows[0].errors).toEqual({});
  });

  it("is a paste-level error when company or job_name is missing, naming the column", () => {
    expect(parsePaste("job_name,status\nEngineer,applied", NOW).error).toBe("Map a column to company and one to job name.");
    expect(parsePaste("company,status\nAcme Test Co,applied", NOW).error).toBe("Map a column to company and one to job name.");
  });

  it("is an error for empty input and for a header with no rows", () => {
    expect(parsePaste("", NOW).error).not.toBeNull();
    expect(parsePaste(HEADER, NOW).error).not.toBeNull();
  });
});

describe("rows", () => {
  it("accepts a full valid row", () => {
    const r = one(GOOD);
    expect(r.errors).toEqual({});
    expect(r).toMatchObject({ status: "applied", mode_of_work: "remote", remarks: "Source: LinkedIn" });
  });

  it("reads a status in common spellings; an unknown word and a blank one are a per-row fix", () => {
    expect(one("A,B, Applied , REMOTE ,,2026-06-10,").errors).toEqual({});
    expect(one("A,B,under review,remote,,2026-06-10,").status).toBe("applied");
    expect(one("A,B,blah,remote,,2026-06-10,").errors.status).toBeDefined();
    expect(one("A,B,,remote,,2026-06-10,").errors.status).toBeDefined();
  });

  it("a blank mode cell is Not set, with no error; an unrecognised mode is an error", () => {
    const missing = one("A,B,applied,,,2026-06-10,");
    expect(missing.mode_of_work).toBe("");
    expect(missing.errors).toEqual({});
    const bad = one("A,B,applied,flexible,,2026-06-10,");
    expect(bad.mode_of_work).toBe("flexible");
    expect(bad.errors.mode_of_work).toBeDefined();
  });

  it("a mode column that is absent leaves every row Not set", () => {
    const p = parsePaste("company,job_name,status\nA,B,saved", NOW);
    expect(p.rows[0].mode_of_work).toBe("");
    expect(p.rows[0].errors.mode_of_work).toBeUndefined();
  });

  it("company and job_name: 1 to 200 characters after trimming, no NUL", () => {
    expect(validateRow({ ...one(GOOD), company: " " }, TODAY).company).toBeDefined();
    expect(validateRow({ ...one(GOOD), job_name: "" }, TODAY).job_name).toBeDefined();
    expect(paste(" ,B,saved,remote,,,", "A,,saved,remote,,,")).toMatchObject({ rows: [], error: "No row has both a company and a job name." });
    expect(one(`${"x".repeat(200)},B,saved,remote,,,`).errors.company).toBeUndefined();
    expect(one(`${"x".repeat(201)},B,saved,remote,,,`).errors.company).toBeDefined();
    expect(one("a\u0000b,B,saved,remote,,,").errors.company).toBeDefined();
  });

  it("job_url: empty is fine, http(s) only", () => {
    expect(one("A,B,saved,remote,,,").errors.job_url).toBeUndefined();
    expect(one("A,B,saved,remote,http://jobs.example.test/x,,").errors.job_url).toBeUndefined();
    for (const bad of ["javascript:alert(1)", "ftp://jobs.example.test", "jobs.example.test/x", "https://u:p@jobs.example.test/", "https://jobs .example.test/"]) {
      expect(one(`A,B,saved,remote,"${bad}",,`).errors.job_url, bad).toBeDefined();
    }
  });

  it("remarks: up to 5000 characters", () => {
    expect(one(`A,B,saved,remote,,,${"x".repeat(5000)}`).errors.remarks).toBeUndefined();
    expect(one(`A,B,saved,remote,,,${"x".repeat(5001)}`).errors.remarks).toBeUndefined(); // buildRows cuts it instead
  });

  it("a non-saved row needs a date; a saved row may have none", () => {
    expect(one("A,B,applied,remote,,,").errors.date_applied).toBeDefined();
    expect(one("A,B,saved,remote,,,").errors.date_applied).toBeUndefined();
  });

  it.each([
    ["2026-06-10", true],
    ["2026-6-10", true],
    ["2026-6-1", true],
    ["10/06/2026", false],
    ["2026-02-30", false],
    ["2026-13-01", false],
    ["June 10", false],
  ])("date %s reads as a real YYYY-MM-DD day: %s", (d, ok) => {
    expect(one(`A,B,applied,remote,,${d},`).errors.date_applied === undefined).toBe(ok);
  });

  it.each([
    ["1999-12-31", false],
    ["2000-01-01", true],
    ["2026-06-16", true], // tomorrow in Manila
    ["2026-06-17", false],
  ])("date window edge %s: %s", (d, ok) => {
    expect(one(`A,B,applied,remote,,${d},`).errors.date_applied === undefined).toBe(ok);
  });

  it("the window follows the Manila day, not the device's", () => {
    // 17:00 UTC on the 15th is already the 16th in Manila, so the 17th is tomorrow.
    const now = Date.UTC(2026, 5, 15, 17, 0);
    const p = parsePaste(`${HEADER}\nA,B,applied,remote,,2026-06-17,`, now);
    expect(p.rows[0].errors.date_applied).toBeUndefined();
  });

  it("a saved row with a bad date is still an error", () => {
    expect(one("A,B,saved,remote,,31/12/2026,").errors.date_applied).toBeDefined();
  });

  it.each(["saved", "applied"])("a pasted date that is not YYYY-MM-DD is blanked and kept as text (%s)", (status) => {
    const r = one(`A,B,${status},remote,,10/06/2026,`);
    expect(r.date_applied).toBe("");
    expect(r.pastedDate).toBe("10/06/2026");
    expect(r.errors.date_applied).toBeDefined();
    expect(validateRow({ ...r, date_applied: "2026-06-10" }, TODAY).date_applied).toBeUndefined();
  });

  it("a valid or empty pasted date has no pastedDate", () => {
    expect(one("A,B,applied,remote,,2026-06-10,").pastedDate).toBeNull();
    expect(one("A,B,saved,remote,,,").pastedDate).toBeNull();
    expect(one("A,B,applied,remote,,1999-12-31,").date_applied).toBe("1999-12-31");
  });

  it("validateRow re-checks after an edit", () => {
    const r = one("A,B,under review,remote,,,");
    expect(validateRow({ ...r, status: "saved" }, TODAY)).toEqual({});
    expect(validateRow({ ...r, status: "applied", date_applied: "2026-06-10" }, TODAY)).toEqual({});
  });

  it("messages never echo a cell value", () => {
    const secret = "ZqxSentinel";
    const p = paste(`${secret},${secret},${secret},${secret},${secret}://x,${secret},${"y".repeat(6000)}`);
    const text = JSON.stringify([p.rows[0].errors, rowIssues(p.rows[0], 3), p.error, p.unknownColumns]);
    expect(text).not.toContain(secret);
  });
});

describe("caps", () => {
  it("accepts 200 rows and refuses 201", () => {
    const rows = (n: number) => Array.from({ length: n }, (_, i) => `Co,Job ${i},saved,remote,,,`);
    expect(paste(...rows(MAX_ROWS)).error).toBeNull();
    expect(paste(...rows(MAX_ROWS + 1)).error).not.toBeNull();
  });

  it("refuses a paste over 256 KiB, counted in bytes", () => {
    expect(parsePaste("é".repeat(MAX_BYTES / 2 + 1), NOW).error).toContain("too large");
  });

  it("refuses a JSON body over 256 KiB before sending", async () => {
    const f = vi.spyOn(globalThis, "fetch");
    const rows = Array.from({ length: 100 }, () => ({ ...one(GOOD), remarks: "é".repeat(2500) }));
    await expect(commitImport(commitBody(rows, rows.map(() => true)))).rejects.toThrow(/too much to send/i);
    expect(f).not.toHaveBeenCalled();
  });
});

describe("limits at the edge", () => {
  const item = (remarks: string) => ({ ...commitBody(paste(GOOD).rows, [true]).items[0], remarks });
  const size = (remarks: string) => new TextEncoder().encode(JSON.stringify({ items: [item(remarks)] })).length;

  it("accepts a JSON body of exactly 262144 bytes and refuses 262145", async () => {
    const f = reply(200, { results: [], created: 0 });
    const pad = MAX_BYTES - size("");
    expect(size("x".repeat(pad))).toBe(MAX_BYTES);
    await commitImport({ items: [item("x".repeat(pad))] });
    expect(f).toHaveBeenCalledTimes(1);
    await expect(commitImport({ items: [item("x".repeat(pad + 1))] })).rejects.toThrow(/too much to send/i);
    expect(f).toHaveBeenCalledTimes(1);
  });

  it("refuses a lone surrogate in a name", () => {
    const r = { ...one(GOOD), company: "a\ud800b" };
    expect(validateRow(r, TODAY).company).toBeDefined();
  });

  it("refuses a paste with an unclosed quote, with a fixed message", () => {
    const p = parsePaste(`${HEADER}\nA,"B,saved,remote,,,`, NOW);
    expect(p.error).toBe("A quoted field is never closed.");
    expect(p.rows).toEqual([]);
  });

  it("cuts an unknown column name by code points, never inside an emoji", () => {
    const p = parsePaste(`${HEADER},${"x".repeat(39)}😀tail\n${GOOD},1`, NOW);
    expect(p.unknownColumns).toEqual([`${"x".repeat(39)}😀...`]);
  });

  it("strips the Value error prefix from a server error merged by the preview", async () => {
    reply(200, { results: [{ index: 0, tracked: false, repeat_of: null, errors: [{ field: "company", reason: "Value error, Required." }] }] });
    const out = await previewImport([{ ...one(GOOD), errors: {} }]);
    expect(out[0].errors.company).toBe("Required.");
  });
});

describe("ticks", () => {
  it("starts unticked for an error, a tracked match or a repeat", () => {
    const ok = one(GOOD);
    expect(initialTick(ok)).toBe(true);
    expect(initialTick({ ...ok, tracked: true })).toBe(false);
    expect(initialTick({ ...ok, repeatOf: 0 })).toBe(false);
    expect(initialTick(one("A,B,applied,remote,,,"))).toBe(false);
  });
});

describe("might be the same", () => {
  const near = { id: 9, company: "Acme Corp", job_name: "Backend Engineer" };

  it("previewImport copies near onto the row", async () => {
    reply(200, { results: [{ index: 0, tracked: false, repeat_of: null, near, errors: [] }] });
    const [out] = await previewImport([one(GOOD)]);
    expect(out.near).toEqual(near);
  });

  it("a near row starts unticked, and ticking it sends allow_duplicate false", () => {
    const row = { ...one(GOOD), near };
    expect(initialTick(row)).toBe(false);
    expect(commitBody([row], [true]).items[0].allow_duplicate).toBe(false);
  });
});

describe("requests", () => {
  it("the preview body has company, job_name and job_url only", () => {
    const rows = paste(GOOD, "A,B,saved,remote,,,").rows;
    expect(previewBody(rows)).toEqual({
      items: [
        { company: "Acme Test Co", job_name: "Engineer", job_url: "https://jobs.example.test/1" },
        { company: "A", job_name: "B", job_url: null },
      ],
    });
  });

  it("previewImport posts it and applies tracked and repeat_of", async () => {
    const rows = paste(GOOD, GOOD).rows;
    const f = reply(200, {
      results: [
        { index: 0, tracked: true, repeat_of: null, errors: [] },
        { index: 1, tracked: false, repeat_of: 0, errors: [] },
      ],
    });
    const out = await previewImport(rows);
    expect(f.mock.calls[0][0]).toBe("/api/v1/import/preview");
    expect(f.mock.calls[0][1]?.method).toBe("POST");
    expect(out.map((r) => [r.tracked, r.repeatOf])).toEqual([[true, null], [false, 0]]);
  });

  it("previewImport keeps a server error on remarks in serverErrors", async () => {
    reply(200, { results: [{ index: 0, tracked: false, repeat_of: null, errors: [{ field: "remarks", reason: "Value error, Bad." }] }] });
    const out = await previewImport([{ ...one(GOOD), errors: {} }]);
    expect(out[0].serverErrors.remarks).toBe("Bad.");
  });

  it("the commit body has the ticked rows, allow_duplicate for tracked and repeated, and the row map", () => {
    const rows = paste(GOOD, "A,B,saved,,,,", "C,D,applied,hybrid,,2026-06-01,").rows;
    rows[2] = { ...rows[2], tracked: true };
    const { items, rowOf } = commitBody(rows, [true, false, true]);
    expect(rowOf).toEqual([0, 2]);
    expect(items[0]).toEqual({
      company: "Acme Test Co",
      job_name: "Engineer",
      status: "applied",
      mode_of_work: "remote",
      job_url: "https://jobs.example.test/1",
      date_applied: "2026-06-10",
      remarks: "Source: LinkedIn",
      allow_duplicate: false,
    });
    expect(items[1]).toMatchObject({ job_url: null, remarks: null, allow_duplicate: true });
  });

  it("a Not set mode is sent as null, a chosen one as its value", () => {
    const { items } = commitBody(paste("A,B,saved,,,,", "C,D,saved,hybrid,,,").rows, [true, true]);
    expect(items.map((i) => i.mode_of_work)).toEqual([null, "hybrid"]);
  });

  it("a saved row with no date sends null", () => {
    const { items } = commitBody(paste("A,B,saved,remote,,,").rows, [true]);
    expect(items[0].date_applied).toBeNull();
  });

  it("commitImport posts and returns the answer", async () => {
    const f = reply(200, { results: [{ index: 0, status: "created", id: 5 }], created: 1 });
    const out = await commitImport(commitBody(paste(GOOD).rows, [true]));
    expect(f.mock.calls[0][0]).toBe("/api/v1/import");
    expect(out.created).toBe(1);
  });
});

describe("errors", () => {
  const fail = async (status: number, body: unknown, headers = {}) => {
    reply(status, body, headers);
    const rows = paste(GOOD, GOOD, GOOD).rows;
    return commitImport(commitBody(rows, [false, true, true])).catch((e) => e as ApiError);
  };

  it.each([
    [429, "hibernate-rate-limited"],
    [503, "hibernate-pending-wake"],
  ])("a %i from a sleeping server says asleep, try again, in both phases", async (status, routing) => {
    const e = await fail(status, "asleep", { "x-render-routing": routing });
    for (const phase of ["commit", "preview"] as const) {
      expect(importErrorMessage(e, [0], phase).message).toBe("The server went to sleep. Try again in about a minute.");
    }
  });

  it("maps a 422 loc back to the row and field, through the row map", async () => {
    const e = await fail(422, {
      detail: [
        { loc: ["body", "items", 1, "status"], msg: "Value error, Input should be a valid status", type: "value_error", input: null },
        { loc: ["body", "items", 0], msg: "Input should be an object", type: "x", input: null },
        { loc: ["body", "items"], msg: "At least 1 item.", type: "x", input: null },
      ],
    });
    const issues = importErrorMessage(e, [1, 2]).issues;
    expect(issues).toEqual([
      { row: 2, field: "status", reason: "Input should be a valid status" },
      { row: 1, field: null, reason: "Input should be an object" },
    ]);
  });

  it("a too-large preview says to split the paste, a too-large commit to untick rows", async () => {
    const big = await fail(413, { detail: "Request body is too large." });
    const tooMuch = new Error("Too much to send at once. Untick some rows.");
    for (const e of [big, tooMuch]) {
      const m = importErrorMessage(e, [0], "preview").message;
      expect(m).toMatch(/split the paste/i);
      expect(m).not.toMatch(/untick/i);
    }
    expect(importErrorMessage(big, [0], "commit").message).toMatch(/untick/i);
    expect(importErrorMessage(big, [0]).message).toMatch(/untick/i);
  });

  it("a commit with no answer says to check Applications; a preview keeps its own text", () => {
    const lost = new ApiError(0, "Network error");
    expect(importErrorMessage(lost, [0], "commit").message).toMatch(/check Applications/);
    expect(importErrorMessage(lost, [0]).message).toMatch(/check Applications/);
    expect(importErrorMessage(lost, [0], "preview").message).toMatch(/isn.t responding/); // unchanged: a preview writes nothing
    expect(importErrorMessage(new TypeError("x"), [0], "commit").message).toMatch(/check Applications/);
  });

  it.each([502, 503, 504])("a commit answered %i may have gone through, so it says to check Applications", (status) => {
    const gateway = new ApiError(status, "Bad gateway");
    expect(importErrorMessage(gateway, [0], "commit").message).toMatch(/check Applications before trying again/);
    expect(importErrorMessage(gateway, [0]).message).toMatch(/check Applications before trying again/);
    expect(importErrorMessage(gateway, [0], "preview").message).not.toMatch(/check Applications/); // a preview writes nothing
  });

  it("a 500 on commit was rolled back, so it does not say to check Applications", () => {
    const e = new ApiError(500, "Server error");
    expect(importErrorMessage(e, [0], "commit").message).not.toMatch(/check Applications/);
    expect(importErrorMessage(e, [0], "preview").message).not.toMatch(/check Applications/);
  });

  it("413, 409, 429 and 422 get their own messages", async () => {
    expect(importErrorMessage(await fail(413, { detail: "Request body is too large." }), [0]).message).toMatch(/too much to send/i);
    const nine = "You can have at most 2000 applications. Import fewer rows.";
    expect(importErrorMessage(await fail(409, { detail: nine }), [0]).message).toBe(nine);
    expect(importErrorMessage(await fail(429, { detail: "x" }, { "Retry-After": "120" }), [0]).message).toContain("2 minutes");
    const row = { loc: ["body", "items", 0, "company"], msg: "x", type: "x", input: null };
    expect(importErrorMessage(await fail(422, { detail: [row] }), [0]).message).toMatch(/needs fix/i);
    // No row to point at (the whole body is wrong): the generic message.
    for (const loc of [["body"], ["body", "items"]]) {
      const m = importErrorMessage(await fail(422, { detail: [{ loc, msg: "x", type: "x", input: null }] }), [0]);
      expect(m.message).toBe("Something went wrong. Try again.");
      expect(m.issues).toEqual([]);
    }
  });
});

describe("code fences", () => {
  const plain = [HEADER, GOOD, "Beta Test Co,Designer,saved,hybrid,,,"].join("\n");
  const want = parsePaste(plain, NOW);
  const same = (text: string) => {
    const p = parsePaste(text, NOW);
    expect(p.error).toBeNull();
    expect(p.rows).toEqual(want.rows);
  };

  it("reads the plain paste", () => {
    expect(want.error).toBeNull();
    expect(want.rows).toHaveLength(2);
  });

  it("strips a fence with and without a language tag", () => {
    same(`\`\`\`\n${plain}\n\`\`\``);
    same(`\`\`\`csv\n${plain}\n\`\`\``);
    same(`\`\`\`Text-1_x\n${plain}\n\`\`\``);
  });

  it("strips fences with CRLF line endings and blank lines around them", () => {
    same(`\`\`\`csv\r\n${plain.replaceAll("\n", "\r\n")}\r\n\`\`\`\r\n`);
    same(`\n\n  \`\`\`csv  \n\n${plain}\n\n \`\`\` \n\n`);
  });

  it("strips an unclosed leading fence", () => {
    same(`\`\`\`csv\n${plain}`);
  });

  it("leaves an unfenced paste unchanged", () => {
    same(plain);
  });

  it("leaves a fence inside a cell alone", () => {
    const cell = `${HEADER}\nAcme Test Co,Engineer,saved,remote,,,"use \`\`\`code\`\`\` here"\nBeta Test Co,Designer,saved,remote,,,"a\n\`\`\`\nb"`;
    for (const text of [cell, `\`\`\`\n${cell}\n\`\`\``]) {
      const p = parsePaste(text, NOW);
      expect(p.error).toBeNull();
      expect(p.rows.map((r) => r.remarks)).toEqual(["use ```code``` here", "a\n```\nb"]);
    }
  });

  it("leaves a fence that is not alone on its line", () => {
    expect(parsePaste(`\`\`\`csv extra\n${plain}`, NOW).error).not.toBeNull();
    // The stray line is read as a row (no company or job name, so it is skipped), not stripped as a fence.
    const p = parsePaste(`${plain}\nmore \`\`\``, NOW);
    expect([p.rows.length, p.skipped]).toEqual([2, 1]);
  });
});

describe("cell count", () => {
  it("flags a stray comma: too many cells starts unticked", () => {
    const r = one("A,B,applied,remote,,2026-06-10,Referred by Ana, follow up");
    expect(r.cellCount).toEqual({ got: 8, want: 7 });
    expect(initialTick(r)).toBe(false);
  });

  it("flags too few cells but keeps the tick", () => {
    const r = one("A,B,saved,remote,,");
    expect(r.cellCount).toEqual({ got: 6, want: 7 });
    expect(initialTick(r)).toBe(true);
  });

  it("has no flag when the count matches", () => {
    expect(one(GOOD).cellCount).toBeNull();
  });
});

// --- Phase 4: readPaste, statusWords, buildRows -------------------------------------------------

const SHEET_NOW = Date.UTC(2026, 11, 6, 2, 0); // 2026-12-06 10:00 in Manila

type Built = Extract<ReturnType<typeof buildRows>, { rows: unknown }>;

// readPaste -> guessColumns -> statusWords (every guess accepted, a blank word set to `blank`) -> buildRows.
function pipeline(text: string, blank: StatusChoice["status"] = "applied", defaults = {}) {
  const read = readPaste(text);
  if ("error" in read) throw new Error(read.error);
  const mapping = guessColumns(read.head);
  const words = statusWords(read.head, read.body, mapping);
  const choices = Object.fromEntries(words.map((w) => [w.key, { status: w.guess ?? blank, keepWord: false }]));
  const built = buildRows(read.head, read.body, mapping, choices, defaults, SHEET_NOW);
  if ("error" in built) throw new Error(built.error);
  return { words, ...built } as { words: typeof words } & Built;
}

// A pipe table cannot hold a newline, so the fixture turns it into a space: compare remarks with whitespace collapsed.
const flat = (rows: Built["rows"]) => rows.map((r) => ({ ...r, remarks: r.remarks.replace(/\s+/g, " ") }));

describe("blank rows", () => {
  const good = Array.from({ length: 10 }, (_, i) => `Co ${i + 1}\tDev\tapplied`);

  it("are neither kept nor counted", () => {
    const p = pipeline(["company\tjob_name\tstatus", ...good, ...Array(40).fill("\t\t")].join("\n"));
    expect([p.rows.length, p.skipped]).toEqual([10, 0]);
  });

  it("do not hide a row that has only a note", () => {
    const p = pipeline("company,job_name,status,notes\nAcme Test Co,Dev,applied,\n,,,Call back on Monday");
    expect([p.rows.length, p.skipped]).toEqual([1, 1]);
  });
});

describe("a repeated header row", () => {
  it("is skipped and counted, and its words are not status words", () => {
    const hdr = "| Company | Role | Status |\n|---|---|---|\n";
    const r = pipeline(`${hdr}| Acme Test Co | Eng | Applied |\n\n${hdr}| Beta Test Co | Dev | Applied |`);
    expect(r.rows.map((x) => x.company)).toEqual(["Acme Test Co", "Beta Test Co"]);
    expect(r.skipped).toBe(1);
    expect(r.words.map((w) => w.key)).not.toContain("status");
  });
});

describe("readPaste", () => {
  it("returns the header and the body", () => {
    expect(readPaste("a,b\n1,2")).toEqual({ head: ["a", "b"], body: [["1", "2"]] });
  });

  it.each(["", "a,b", "```\n```"])("asks for a header and a row: %j", (t) => {
    expect(readPaste(t)).toEqual({ error: "Paste a table with a header line and at least one row." });
  });

  it("reads a tab paste whose cell starts with a quote that never closes", () => {
    expect(readPaste('Company\tNote\nAcme\t"Waiting on HR\nBeta\tok')).toEqual({
      head: ["Company", "Note"],
      body: [["Acme", '"Waiting on HR'], ["Beta", "ok"]],
    });
  });

  it("refuses an unclosed quote and a paste over 256 KiB", () => {
    expect(readPaste('a,b\n"1,2')).toEqual({ error: "A quoted field is never closed." });
    expect(readPaste("é".repeat(MAX_BYTES / 2 + 1))).toMatchObject({ error: expect.stringContaining("too large") });
  });
});

describe("a sheet pasted as TSV, a pipe table or CSV", () => {
  const sheet = importSheet();
  let tsv: ReturnType<typeof pipeline>;
  beforeAll(() => {
    tsv = pipeline(asTsv(sheet));
  });

  it("gives the same rows in all three formats", () => {
    const pipe = pipeline(asPipe(sheet));
    const csv = pipeline(asCsv(sheet));
    expect(flat(pipe.rows)).toEqual(flat(tsv.rows));
    expect(flat(csv.rows)).toEqual(flat(tsv.rows));
    expect([pipe.skipped, csv.skipped]).toEqual([tsv.skipped, tsv.skipped]);
  });

  it("has six status words and a guess for each but the blank one", () => {
    expect(tsv.words.map((w) => [w.label, w.guess, w.count])).toEqual([
      ["Submitted", "applied", 15],
      ["Under Review", "applied", 15],
      ["Rejected", "rejected", 15],
      ["Action Required", "applied", 15],
      ["Interview / Exam", "interviewing", 15],
      ["(blank)", null, 15],
    ]);
  });

  it("keeps the 90 applications and skips the heading, the title, the count rows and the empty rows", () => {
    expect(tsv.rows).toHaveLength(DATA_ROWS);
    expect(tsv.skipped).toBe(9); // heading, title, Status/Count, 6 count rows (the 3 empty rows are not counted)
    expect(tsv.rows.every((r) => r.errors.status === undefined)).toBe(true);
    expect(tsv.rows.every((r) => Object.keys(r.errors).length === 0)).toBe(true);
    expect(tsv.rows.every((r) => !r.company.startsWith("#") && r.company !== "Status" && r.company !== "Total")).toBe(true);
  });

  it("reads the cells", () => {
    expect(tsv.rows[0]).toMatchObject({ company: "Northwind Test 01", status: "applied", date_applied: "2026-01-01", mode_of_work: "" });
  });
});

describe("a summary block with no heading row", () => {
  const text = asTsvNoHeading(importSheet());
  const northwind = Array.from({ length: DATA_ROWS }, (_, i) => `Northwind Test ${String(i + 1).padStart(2, "0")}`);

  it("keeps the count rows but none of them can be ticked (blank read as applied)", () => {
    const { rows, skipped } = pipeline(text, "applied");
    expect(skipped).toBe(0); // blank rows are not counted
    expect(rows.filter(initialTick).map((r) => r.company)).toEqual(northwind);
    const counts = rows.filter((r) => !r.company.startsWith("Northwind"));
    expect(counts).toHaveLength(7);
    expect(counts.every((r) => !initialTick(r))).toBe(true);
  });

  it("still blocks the numeric count rows when blank is read as saved", () => {
    const { rows } = pipeline(text, "saved");
    const counts = rows.filter((r) => !r.company.startsWith("Northwind"));
    expect(counts.filter((r) => r.job_name !== "Count").every((r) => r.errors.job_name === "Looks like a count, not a job name.")).toBe(true);
    expect(counts.filter((r) => r.job_name !== "Count").some(initialTick)).toBe(false);
    expect(rows.filter(initialTick).map((r) => r.company)).toEqual(northwind);
  });
});

describe("no kept rows", () => {
  it("is an error when no row has both a company and a job name", () => {
    expect(buildRows(["Company", "Role"], [["Acme", ""], ["", "Dev"]], ["company", "job_name"], {}, {}, SHEET_NOW)).toEqual({
      error: "No row has both a company and a job name.",
    });
  });
});

describe("heading cut", () => {
  const head = ["Company", "Role"];
  const M: Target[] = ["company", "job_name"];
  const build = (body: string[][]) => {
    const b = buildRows(head, body, M, {}, {}, SHEET_NOW);
    if ("error" in b) throw new Error(b.error);
    return b;
  };

  it("does not end the table at a lone cell that only starts with #", () => {
    const b = build([["Acme", "Dev"], ["#1 Staffing"], ["Beta", "QA"]]);
    expect(b.rows.map((r) => r.company)).toEqual(["Acme", "Beta"]);
    expect(b.skipped).toBe(1);
  });

  it("does not end the table at a lone cell that starts with a single #", () => {
    const b = build([["Acme", "Dev"], ["# of rounds: 3"], ["Beta", "QA"]]);
    expect(b.rows.map((r) => r.company)).toEqual(["Acme", "Beta"]);
    expect(b.skipped).toBe(1);
  });

  it("does not end the table at ## without a space", () => {
    const b = build([["Acme", "Dev"], ["##Notes"], ["Beta", "QA"]]);
    expect(b.rows.map((r) => r.company)).toEqual(["Acme", "Beta"]);
    expect(b.skipped).toBe(1);
  });

  it("ends the table at a Markdown heading", () => {
    const b = build([["Acme", "Dev"], ["## Sheet name: Summary"], ["Beta", "QA"]]);
    expect(b.rows.map((r) => r.company)).toEqual(["Acme"]);
    expect(b.skipped).toBe(2);
  });

  it("ends the table at a heading row padded with placeholder cells", () => {
    const b = build([["Acme", "Dev"], ["## Summary", "-"], ["Applied", "12"], ["Rejected", "3"]]);
    expect(b.rows.map((r) => r.company)).toEqual(["Acme"]);
    expect(b.skipped).toBe(3);
  });
});

describe("bare rows", () => {
  const head = ["Company", "Role", "Status", "Date", "Link", "Mode", "Notes", "Platform"];
  const M: Target[] = ["company", "job_name", "status", "date_applied", "job_url", "mode_of_work", "remarks", "ignore"];
  const bare = (row: string[]) => {
    const b = buildRows(head, [row], M, {}, {}, SHEET_NOW);
    if ("error" in b) throw new Error(b.error);
    return b.rows[0];
  };

  it("marks a row with only company and job name, counting short rows and spaces as empty", () => {
    expect(bare(["Acme", "Dev", "", "", "", "", "", ""]).bare).toBe(true);
    expect(bare(["Acme", "Dev"]).bare).toBe(true);
    expect(bare(["Acme", "Dev", " ", "", "", "", "", ""]).bare).toBe(true);
  });

  it("marks a row whose only extra content sits in an ignored column", () => {
    expect(bare(["Acme", "Dev", "", "", "", "", "", "LinkedIn"]).bare).toBe(true);
  });

  it("does not mark a row with a filled mapped cell", () => {
    expect(bare(["Acme", "Dev", "saved", "", "", "", "", ""]).bare).toBe(false);
    expect(bare(["Acme", "Dev", "", "", "", "", "note", ""]).bare).toBe(false);
  });

  it("starts unticked even with no errors", () => {
    const r = bare(["Acme", "Dev"]);
    expect(initialTick({ ...r, errors: {}, cellCount: null })).toBe(false);
    expect(initialTick({ ...r, errors: {}, cellCount: null, bare: false })).toBe(true);
  });
});

describe("a paste that maps only company and job name", () => {
  it("arrives fully ticked", () => {
    const head2 = ["Company", "Role"];
    const body2 = [["Acme", "Dev"], ["Beta", "QA"], ["Gamma", "PM"]];
    const mapping: Target[] = ["company", "job_name"];
    const choices = Object.fromEntries(statusWords(head2, body2, mapping).map((w) => [w.key, { status: "applied" as const, keepWord: false }]));
    const b = buildRows(head2, body2, mapping, choices, { date: "2026-12-01" }, SHEET_NOW);
    if ("error" in b) throw new Error(b.error);
    expect(b.rows.map((r) => r.bare)).toEqual([false, false, false]);
    expect(b.rows.map(initialTick)).toEqual([true, true, true]);
  });
});

describe("buildRows", () => {
  const head = ["Company", "Role", "Status", "Date", "Link", "Mode", "Notes", "Platform"];
  const run = (body: string[][], mapping: Target[], choices: Record<string, StatusChoice> = {}, defaults = {}, h = head) => {
    const b = buildRows(h, body, mapping, choices, defaults, SHEET_NOW);
    if ("error" in b) throw new Error(b.error);
    return b;
  };
  const M: Target[] = ["company", "job_name", "status", "date_applied", "job_url", "mode_of_work", "remarks", "source"];
  const applied = { "under review": { status: "applied", keepWord: false } } as const;

  it("needs company and job name mapped", () => {
    const msg = "Map a column to company and one to job name.";
    expect(buildRows(head, [["a"]], ["company", ...M.slice(1).map(() => "ignore" as const)], {}, {}, SHEET_NOW)).toEqual({ error: msg });
    expect(buildRows(head, [["a"]], M.map((m) => (m === "company" ? "ignore" : m)), {}, {}, SHEET_NOW)).toEqual({ error: msg });
  });

  it("joins remarks, then Source, then the kept status word", () => {
    const row = ["A", "B", "Under Review", "2026-10-01", "", "", "First note", "LinkedIn"];
    expect(run([row], M, { "under review": { status: "applied", keepWord: true } }).rows[0].remarks).toBe("First note. Source: LinkedIn. Status: Under Review");
    expect(run([row], M, applied).rows[0].remarks).toBe("First note. Source: LinkedIn");
  });

  it("takes several remarks columns in column order, skipping empty ones", () => {
    const h = ["Company", "Role", "Notes", "Comments", "Next steps", "Source"];
    const m: Target[] = ["company", "job_name", "remarks", "remarks", "remarks", "source"];
    expect(run([["A", "B", "one", "", "three", ""]], m, {}, {}, h).rows[0].remarks).toBe("one. three");
  });

  it("joins with a space only after a . ! or ?", () => {
    const h = ["Company", "Role", "Notes", "Comments", "Source"];
    const m: Target[] = ["company", "job_name", "remarks", "remarks", "source"];
    const remarks = (a: string, b: string) => run([["A", "B", a, b, "Jobstreet"]], m, {}, {}, h).rows[0].remarks;
    expect(remarks("Done.", "Next")).toBe("Done. Next. Source: Jobstreet");
    expect(remarks("Done!", "Next?")).toBe("Done! Next? Source: Jobstreet");
    expect(remarks("Done", "Next")).toBe("Done. Next. Source: Jobstreet");
  });

  it("uses the choice for the status and an empty one for a word with no choice", () => {
    const rows = run([["A", "B", "Under Review", "2026-10-01", "", "", "", ""], ["C", "D", "Mystery", "2026-10-01", "", "", "", ""]], M, applied).rows;
    expect(rows.map((r) => r.status)).toEqual(["applied", ""]);
    expect(rows[1].errors.status).toBe("Choose a status.");
  });

  describe("mode", () => {
    const line = (mode: string) => ["A", "B", "Under Review", "2026-10-01", "", mode, "", ""];
    it("fills an absent column from the default", () => {
      const m = M.map((t) => (t === "mode_of_work" ? "ignore" : t));
      const rows = run([line("x"), line("y")], m, applied, { mode: "remote" }).rows;
      expect(rows.map((r) => r.mode_of_work)).toEqual(["remote", "remote"]);
      expect(run([line("x")], m, applied, { mode: "" }).rows[0].mode_of_work).toBe("");
    });
    it("leaves a blank cell in a present column Not set", () => {
      expect(run([line("")], M, applied).rows[0]).toMatchObject({ mode_of_work: "", errors: {} });
    });
    it("reads a word, and leaves an unknown one a per-row error", () => {
      const rows = run([line("On-site"), line("flexible")], M, applied).rows;
      expect(rows[0]).toMatchObject({ mode_of_work: "on_site", errors: {} });
      expect(rows[1].errors.mode_of_work).toBe("Choose a mode.");
    });
  });

  describe("date", () => {
    const line = (date: string) => ["A", "B", "Under Review", date, "", "", "", ""];
    it("fills an absent column from the default", () => {
      const m = M.map((t) => (t === "date_applied" ? "ignore" : t));
      const rows = run([line(""), line("")], m, applied, { date: "2026-05-01" }).rows;
      expect(rows.map((r) => [r.date_applied, r.errors.date_applied])).toEqual([["2026-05-01", undefined], ["2026-05-01", undefined]]);
    });
    it("reads a column in the given order", () => {
      const rows = run([line("14/10/2026"), line("03/04/2026")], M, applied, { dateOrder: "dmy" }).rows;
      expect(rows.map((r) => r.date_applied)).toEqual(["2026-10-14", "2026-04-03"]);
    });
    it("keeps the pasted text of an ambiguous date when there is no order", () => {
      const r = run([line("03/04/2026")], M, applied).rows[0];
      expect(r).toMatchObject({ date_applied: "", pastedDate: "03/04/2026" });
      expect(r.errors.date_applied).toBe("Pick a date: the pasted one could not be read.");
    });
  });

  it("counts a kept row's extra cells", () => {
    const r = run([["A", "B", "Under Review", "2026-10-01", "", "", "", "", "extra"]], M, applied).rows[0];
    expect(r.cellCount).toEqual({ got: 9, want: 8 });
  });

  it("flags a job name that is only digits, and nothing with a letter or a symbol", () => {
    for (const n of ["64", " 90 "]) expect(validateRow({ ...one(GOOD), job_name: n }, TODAY).job_name).toBe("Looks like a count, not a job name.");
    for (const n of ["2D Artist", "3 Shape Studio", "100% Remote Support", "12.5%", "1,000"]) expect(validateRow({ ...one(GOOD), job_name: n }, TODAY).job_name).toBeUndefined();
    expect(validateRow({ ...one(GOOD), job_name: "Web 3" }, TODAY).job_name).toBeUndefined();
  });

  it("refuses 201 kept rows and accepts 200 kept rows plus 5 junk rows", () => {
    const row = (i: number) => [`Co ${i}`, `Job ${i}`, "Under Review", "2026-10-01", "", "", "", ""];
    const junk = ["", "", "", "", "", "", "Call back on Monday", ""];
    expect(buildRows(head, Array.from({ length: 201 }, (_, i) => row(i)), M, applied, {}, SHEET_NOW)).toEqual({ error: "Too many rows: import at most 200 at a time." });
    const ok = run([...Array.from({ length: 200 }, (_, i) => row(i)), junk, junk, junk, junk, junk], M, applied);
    expect(ok.rows).toHaveLength(200);
    expect(ok.skipped).toBe(5);
  });
});

describe("what a dropped row leaves behind", () => {
  const SECRET = "ZZQ-SECRET";
  const text = [
    "Company,Role,Status,Date,Notes",
    `Acme Test Co,Engineer,Submitted,2026-10-01,fine`,
    `${SECRET},,Submitted,2026-10-01,${SECRET}`, // junk: no job name
    `,${SECRET},Submitted,${SECRET},`, // junk: no company
    `${SECRET},${SECRET} 12,Submitted,${SECRET},${SECRET}`, // kept, bad date
    `${SECRET},123 456,Submitted,2026-10-01,${SECRET}`, // a count
    `## ${SECRET},,,,`, // heading: cuts the table
    `After ${SECRET},Role ${SECRET},Submitted,2026-10-01,`,
  ].join("\n");

  it("shows no cell value in any message and writes nothing to the console", () => {
    const spies = (["log", "warn", "error", "info", "debug"] as const).map((k) => vi.spyOn(console, k).mockImplementation(() => {}));
    const read = readPaste(text);
    expect("error" in read).toBe(false);
    const p = parsePaste(text, SHEET_NOW);
    const msgs = [p.error, p.unknownColumns, p.rows.flatMap((r, i) => [r.errors, rowIssues(r, i)])];
    expect(p.rows).toHaveLength(3);
    expect(p.skipped).toBe(4);
    expect(JSON.stringify(msgs)).not.toContain(SECRET);
    expect(JSON.stringify(readPaste(`${text}\n"${SECRET}`))).not.toContain(SECRET);
    expect(JSON.stringify(buildRows(["a"], [["x"]], ["ignore"], {}, {}, SHEET_NOW))).not.toContain(SECRET);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
  });
});

describe("placeholder cells", () => {
  const head = ["Company", "Role", "Status", "Date", "Link", "Mode", "Notes", "Platform"];
  const M: Target[] = ["company", "job_name", "status", "date_applied", "job_url", "mode_of_work", "remarks", "source"];
  const applied = { "under review": { status: "applied", keepWord: false } } as const;
  // company, job, status, date, link, mode, notes, platform
  const line = (over: Partial<Record<number, string>> = {}) => {
    const base = ["A", "B", "Under Review", "2026-10-01", "", "remote", "", ""];
    return base.map((v, i) => over[i] ?? v);
  };
  const run = (body: string[][]) => {
    const b = buildRows(head, body, M, applied, {}, SHEET_NOW);
    if ("error" in b) throw new Error(b.error);
    return b;
  };

  it("reads a dash in the link column as empty", () => {
    const r = run([line({ 4: "-" })]).rows[0];
    expect(r.job_url).toBe("");
    expect(r.errors).toEqual({});
    expect(initialTick(r)).toBe(true);
  });

  it("reads a dash in the mode column as blank: Not set, not a bad mode", () => {
    const r = run([line({ 5: "-" })]).rows[0];
    expect(r.mode_of_work).toBe("");
    expect(r.errors.mode_of_work).toBeUndefined();
  });

  it("reads a dash in a notes column as empty", () => {
    expect(run([line({ 6: "-" })]).rows[0].remarks).toBe("");
  });

  it("reads a dash in the date column as empty, not as a date that could not be read", () => {
    const r = run([line({ 3: "-" })]).rows[0];
    expect(r.pastedDate).toBeNull();
    expect(r.errors.date_applied).toBe("Required unless the status is saved.");
  });

  it("reads N/A in the link column as empty", () => {
    expect(run([line({ 4: "N/A" })]).rows[0].job_url).toBe("");
    expect(run([line({ 4: " n/a " })]).rows[0].job_url).toBe("");
  });

  it("keeps real values that contain a dash or start with a digit", () => {
    const rows = run([line({ 1: "Dev-Ops" }), line({ 1: "2D Artist" })]).rows;
    expect(rows.map((r) => r.job_name)).toEqual(["Dev-Ops", "2D Artist"]);
  });

  it("puts a dash status in the blank word", () => {
    const w = statusWords(head, [line({ 2: "-" })], M);
    expect(w.map((x) => [x.key, x.count])).toEqual([["", 1]]);
  });

  it("puts N/A, a dash and an empty status in one blank word", () => {
    const w = statusWords(head, [line({ 2: "-" }), line({ 2: "N/A" }), line({ 2: "" })], M);
    expect(w.map((x) => [x.key, x.count])).toEqual([["", 3]]);
    expect(w.some((x) => x.key === "n a")).toBe(false);
  });

  it("skips a row whose company or job name is N/A or a dash", () => {
    const b = run([line(), line({ 0: "N/A" }), line({ 0: "-" }), line({ 1: "n/a" }), line({ 1: "—" })]);
    expect(b.rows).toHaveLength(1);
    expect(b.skipped).toBe(4);
  });
});

describe("joined remarks cut", () => {
  const h = ["Company", "Role", "Notes", "Comments", "Next steps", "Status"];
  const m: Target[] = ["company", "job_name", "remarks", "remarks", "remarks", "status"];
  const keep = { "under review": { status: "applied", keepWord: true } } as const;
  const build = (...notes: string[]) => {
    const b = buildRows(h, [["A", "B", ...notes, "Under Review"]], m, keep, {}, SHEET_NOW);
    if ("error" in b) throw new Error(b.error);
    return b.rows[0];
  };

  it("cuts a join over 5,000 characters to 5,000 and says so", () => {
    const r = build("a".repeat(2000), "b".repeat(2000), "c".repeat(2000));
    expect(Array.from(r.remarks).length).toBe(5000);
    expect(r.errors.remarks).toBeUndefined();
    expect(r.remarksClipped).toBe(true);
  });

  it("never splits a surrogate pair at the cut", () => {
    const r = build("a".repeat(2000), "b".repeat(2000), "x".repeat(995) + "😀😀");
    expect(Array.from(r.remarks).at(-1)).toBe("😀");
    expect(r.remarks.length).toBe(5001);
    expect(r.errors.remarks).toBeUndefined();
  });

  it("leaves a join within 5,000 alone", () => {
    const r = build("one", "two", "three");
    expect(r.remarks).toBe("one. two. three. Status: Under Review");
    expect(r.remarksClipped).toBe(false);
  });
});
