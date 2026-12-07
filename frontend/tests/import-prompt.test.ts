import { expect, it } from "vitest";
import { IMPORT_HEADER, IMPORT_MODE_LIST, IMPORT_PROMPT, IMPORT_STATUS_LIST } from "../src/lib/import-prompt";
import { FIELDS } from "../src/lib/import";
import { STATUSES, WORK_MODES } from "../src/lib/types";

it("lists exactly the status values", () => {
  expect(IMPORT_STATUS_LIST.split(",")).toEqual([...STATUSES]);
});

it("lists exactly the work mode values", () => {
  expect(IMPORT_MODE_LIST.split(",")).toEqual(WORK_MODES.map((m) => m.value));
});

it("names the six columns", () => {
  for (const c of ["company", "job title", "status", "date applied", "link", "notes"]) expect(IMPORT_PROMPT).toContain(c);
});

it("asks for ISO dates", () => {
  expect(IMPORT_PROMPT).toContain("YYYY-MM-DD");
});

it("is short and does not embed the contract constants", () => {
  expect(IMPORT_PROMPT.split(/\s+/).length).toBeLessThan(70);
  expect(IMPORT_PROMPT).not.toContain(IMPORT_HEADER);
  expect(IMPORT_PROMPT).not.toContain(IMPORT_STATUS_LIST);
});

it("has a header of exactly the import fields, in order", () => {
  expect(IMPORT_HEADER.split(",")).toEqual([...FIELDS]);
});
