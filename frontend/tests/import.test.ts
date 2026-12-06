// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../src/lib/http";
import {
  commitBody,
  commitImport,
  importErrorMessage,
  initialTick,
  MAX_BYTES,
  MAX_ROWS,
  parsePaste,
  previewBody,
  previewImport,
  rowIssues,
  validateRow,
} from "../src/lib/import";

const TODAY = "2026-06-15";
const NOW = Date.UTC(2026, 5, 15, 2, 0); // 10:00 in Manila
const HEADER = "company,job_name,status,mode_of_work,job_url,date_applied,remarks";
const GOOD = "Acme Test Co,Engineer,applied,remote,https://jobs.example.test/1,2026-06-10,Source: LinkedIn";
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
    expect(parsePaste("job_name,status\nEngineer,applied", NOW).error).toContain("company");
    expect(parsePaste("company,status\nAcme Test Co,applied", NOW).error).toContain("job_name");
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
    expect(r).toMatchObject({ status: "applied", mode_of_work: "remote", modeDefaulted: false, remarks: "Source: LinkedIn" });
  });

  it("lowercases and trims status and mode, no synonyms", () => {
    expect(one("A,B, Applied , REMOTE ,,2026-06-10,").errors).toEqual({});
    expect(one("A,B,under review,remote,,2026-06-10,").errors.status).toBeDefined();
    expect(one("A,B,,remote,,2026-06-10,").errors.status).toBeDefined();
  });

  it("defaults a missing mode to on_site and says so; an unrecognised mode is an error", () => {
    const missing = one("A,B,applied,,,2026-06-10,");
    expect(missing).toMatchObject({ mode_of_work: "on_site", modeDefaulted: true });
    expect(missing.errors).toEqual({});
    const bad = one("A,B,applied,WFH,,2026-06-10,");
    expect(bad.modeDefaulted).toBe(false);
    expect(bad.errors.mode_of_work).toBeDefined();
  });

  it("a mode column that is absent defaults every row", () => {
    const p = parsePaste("company,job_name,status\nA,B,saved", NOW);
    expect(p.rows[0]).toMatchObject({ mode_of_work: "on_site", modeDefaulted: true });
  });

  it("company and job_name: 1 to 200 characters after trimming, no NUL", () => {
    expect(one(" ,B,saved,remote,,,").errors.company).toBeDefined();
    expect(one("A,,saved,remote,,,").errors.job_name).toBeDefined();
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
    expect(one(`A,B,saved,remote,,,${"x".repeat(5001)}`).errors.remarks).toBeDefined();
  });

  it("a non-saved row needs a date; a saved row may have none", () => {
    expect(one("A,B,applied,remote,,,").errors.date_applied).toBeDefined();
    expect(one("A,B,saved,remote,,,").errors.date_applied).toBeUndefined();
  });

  it.each([
    ["2026-06-10", true],
    ["2026-6-10", false],
    ["10/06/2026", false],
    ["2026-02-30", false],
    ["2026-13-01", false],
    ["June 10", false],
  ])("date %s is strict YYYY-MM-DD and a real day: %s", (d, ok) => {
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
    const p = paste(`${secret},,${secret},${secret},${secret}://x,${secret},${"y".repeat(6000)}`);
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
    expect(parsePaste(`${plain}\nmore \`\`\``, NOW).rows).toHaveLength(3);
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
