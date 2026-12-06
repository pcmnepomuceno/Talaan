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

it("puts the header, both lists and the rules in the prompt", () => {
  expect(IMPORT_PROMPT).toContain(`\n${IMPORT_HEADER}\n`);
  expect(IMPORT_PROMPT).toContain(IMPORT_STATUS_LIST);
  expect(IMPORT_PROMPT).toContain(IMPORT_MODE_LIST);
  expect(IMPORT_PROMPT).toContain("YYYY-MM-DD");
  expect(IMPORT_PROMPT).toContain("Source: LinkedIn");
  expect(IMPORT_PROMPT).toMatch(/one row per job/i);
});

it("has a header of exactly the import fields, in order", () => {
  expect(IMPORT_HEADER.split(",")).toEqual([...FIELDS]);
});
