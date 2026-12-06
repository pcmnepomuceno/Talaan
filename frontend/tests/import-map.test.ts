import { describe, expect, it } from "vitest";
import { FIELDS } from "../src/lib/import";
import { guessColumns, normHeader, type Target } from "../src/lib/import-map";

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
