import { describe, expect, it } from "vitest";
import { FIELDS } from "../src/lib/import";
import { dateOrder, guessColumns, guessStatus, normHeader, normMode, parseDate, type Target } from "../src/lib/import-map";

const ALIASES: Record<Exclude<Target, "ignore">, string[]> = {
  company: ["company", "Company Name", "employer", "organization", "organisation"],
  job_name: ["job name", "job_name", "Role", "job title", "title", "position", "job", "job position"],
  status: ["status", "application status", "stage", "current status"],
  date_applied: ["date applied", "Applied Date", "application date", "applied on", "date", "applied"],
  job_url: ["job url", "url", "link", "job link", "posting link", "application link", "posting url"],
  mode_of_work: ["mode of work", "work mode", "work setup", "setup", "arrangement", "mode", "work arrangement"],
  remarks: ["remarks", "notes", "note", "comments", "next steps", "Notes / Next Steps"],
  source: ["platform", "source", "Platform / Source", "site", "job board"],
};

describe("normHeader", () => {
  it("lowercases, collapses punctuation and trims", () => {
    expect(normHeader("  Platform / Source ")).toBe("platform source");
    expect(normHeader("job_name")).toBe("job name");
  });
});

describe("guessColumns", () => {
  for (const [target, names] of Object.entries(ALIASES))
    for (const name of names)
      it(`maps "${name}" to ${target}`, () => {
        expect(guessColumns([name])).toEqual([target]);
      });

  it("maps every canonical field name to itself", () => {
    for (const f of FIELDS) expect(guessColumns([f])).toEqual([f]);
  });

  it.each(["Latest Update Date", "Last updated", "updated"])("ignores %s", (h) => {
    expect(guessColumns([h])).toEqual(["ignore"]);
  });

  it.each(["Job #", "Company #", "Applied?", "#"])("ignores %s (a # or ? marks a counter or a question)", (h) => {
    expect(guessColumns([h])).toEqual(["ignore"]);
  });

  it("keeps the real name column when a counter sits beside it", () => {
    expect(guessColumns(["Job #", "Job Title"])).toEqual(["ignore", "job_name"]);
  });

  it("does not match on a substring", () => {
    expect(guessColumns(["Company HQ address"])).toEqual(["ignore"]);
  });

  it("gives a repeated single-valued field to the first column only", () => {
    expect(guessColumns(["Company", "Company"])).toEqual(["company", "ignore"]);
  });

  it("lets remarks and source repeat", () => {
    expect(guessColumns(["Notes", "Comments"])).toEqual(["remarks", "remarks"]);
    expect(guessColumns(["Platform", "Site"])).toEqual(["source", "source"]);
  });

  it("reads a realistic header", () => {
    expect(
      guessColumns(["Company", "Role", "Status", "Applied Date", "Latest Update Date", "Platform / Source", "Notes / Next Steps"]),
    ).toEqual(["company", "job_name", "status", "date_applied", "ignore", "source", "remarks"]);
  });
});

const STATUS_WORDS: Record<string, string[]> = {
  saved: ["saved", "wishlist", "bookmarked", "to apply"],
  applied: ["applied", "submitted", "sent", "pending", "under review", "in review", "viewed", "action required", "application submitted"],
  screening: ["screening", "exam", "assessment", "phone screen", "technical exam"],
  interviewing: ["interviewing"],
  rejected: ["rejected", "declined", "not selected", "unsuccessful"],
  withdrawn: ["withdrawn", "cancelled", "canceled", "offer declined", "offer withdrawn"],
  ghosted: ["ghosted", "no response"],
  accepted: ["accepted", "offer accepted", "hired"],
  offered: ["offered", "offer", "job offer", "offer received", "offer extended"],
};

describe("guessStatus", () => {
  for (const [status, words] of Object.entries(STATUS_WORDS))
    for (const w of words)
      it(`maps "${w}" to ${status}`, () => {
        expect(guessStatus(w)).toBe(status);
      });

  it("gives an interview prefix interviewing, even with an exam word", () => {
    expect(guessStatus("Interview / Exam")).toBe("interviewing");
    expect(guessStatus("Interview scheduled")).toBe("interviewing");
  });

  it("has no offer prefix, so a longer offer phrase stays unknown", () => {
    expect(guessStatus("Offer pending review")).toBeNull();
  });

  it.each(["1st interview", "final interview", "interview scheduled", "Interview / Exam"])("gives %s interviewing", (w) => {
    expect(guessStatus(w)).toBe("interviewing");
  });

  it("lets a rejection word win over interview, and an offer word block it", () => {
    expect(guessStatus("Rejected after interview")).toBe("rejected");
    expect(guessStatus("Offer after interview")).toBeNull();
  });

  it("runs the exact table before the interview rule", () => {
    expect(guessStatus("Offer declined")).toBe("withdrawn");
  });

  it.each([
    ["awaiting response", "applied"],
    ["Waiting for response", "applied"],
    ["Application viewed", "applied"],
    ["not moving forward", "rejected"],
    ["rejection", "rejected"],
  ])("maps %s to %s", (w, s) => {
    expect(guessStatus(w)).toBe(s);
  });

  it("ignores case and spacing", () => {
    expect(guessStatus("Under Review")).toBe("applied");
    expect(guessStatus("  OFFER  ")).toBe("offered");
  });

  it("gives null for blank and unknown words", () => {
    expect(guessStatus("")).toBeNull();
    expect(guessStatus("   ")).toBeNull();
    expect(guessStatus("blah")).toBeNull();
  });
});

describe("normMode", () => {
  const MODES = {
    on_site: ["on site", "onsite", "office", "in office", "in person", "On-site", "on_site"],
    remote: ["remote", "wfh", "WFH", "work from home"],
    hybrid: ["hybrid", "Hybrid"],
  };
  for (const [mode, words] of Object.entries(MODES))
    for (const w of words)
      it(`maps "${w}" to ${mode}`, () => {
        expect(normMode(w)).toBe(mode);
      });

  it("gives null for anything else", () => {
    expect(normMode("flexible")).toBeNull();
    expect(normMode("")).toBeNull();
  });
});

describe("parseDate", () => {
  it.each([
    ["2026-10-14", "2026-10-14"],
    ["2026/10/14", "2026-10-14"],
    [" 2026-10-14 ", "2026-10-14"],
    ["Oct 14, 2026", "2026-10-14"],
    ["October 14 2026", "2026-10-14"],
    ["14 Oct 2026", "2026-10-14"],
    ["14 October 2026", "2026-10-14"],
    ["Sept 3, 2026", "2026-09-03"],
    ["14/10/2026", "2026-10-14"],
    ["10/14/2026", "2026-10-14"],
    ["14-10-2026", "2026-10-14"],
    ["14.10.2026", "2026-10-14"],
    ["05/05/2026", "2026-05-05"],
    ["Oct 14th, 2026", "2026-10-14"],
    ["14th October 2026", "2026-10-14"],
    ["Oct 1st 2026", "2026-10-01"],
    ["2nd Oct 2026", "2026-10-02"],
    ["Oct 3rd, 2026", "2026-10-03"],
  ])("reads %s", (s, day) => {
    expect(parseDate(s)).toBe(day);
  });

  it("refuses an ambiguous day and month without an order", () => {
    expect(parseDate("03/04/2026")).toBeNull();
  });

  it("reads an ambiguous day and month in the given order", () => {
    expect(parseDate("03/04/2026", "dmy")).toBe("2026-04-03");
    expect(parseDate("03/04/2026", "mdy")).toBe("2026-03-04");
  });

  it("reads a one-digit month or day after a four-digit year", () => {
    expect(parseDate("2026-6-1")).toBe("2026-06-01");
    expect(parseDate("2026-06-1")).toBe("2026-06-01");
  });

  it.each(["Oct 14", "14/10/26", "6/10/26", "Jun 10", "2026-02-30", "31/02/2026", "garbage", ""])("gives null for %s", (s) => {
    expect(parseDate(s)).toBeNull();
  });
});

describe("dateOrder", () => {
  it("settles day/month from a day above 12", () => {
    expect(dateOrder(["14/10/2026", "03/04/2026"])).toEqual({ order: "dmy", conflict: false, ambiguous: 1 });
  });

  it("settles month/day from a second part above 12", () => {
    expect(dateOrder(["10/14/2026", "03/04/2026"])).toEqual({ order: "mdy", conflict: false, ambiguous: 1 });
  });

  it("reports a conflict when both kinds appear", () => {
    expect(dateOrder(["14/10/2026", "10/14/2026"])).toEqual({ order: null, conflict: true, ambiguous: 0 });
  });

  it("leaves the order open when nothing settles it", () => {
    expect(dateOrder(["03/04/2026", "2026-01-01"])).toEqual({ order: null, conflict: false, ambiguous: 1 });
  });

  it("ignores non-numeric values and equal parts", () => {
    expect(dateOrder(["Oct 14, 2026", "garbage", "05/05/2026"])).toEqual({ order: null, conflict: false, ambiguous: 0 });
  });
});
