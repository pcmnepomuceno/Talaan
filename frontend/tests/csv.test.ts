import { expect, it } from "vitest";
import { parseCsv } from "../src/lib/csv";

it("splits plain rows and fields", () => {
  expect(parseCsv("a,b,c\n1,2,3").rows).toEqual([["a", "b", "c"], ["1", "2", "3"]]);
});

it("reads quoted fields, a comma and a newline inside them", () => {
  expect(parseCsv('a,"b,c","d\ne"\n').rows).toEqual([["a", "b,c", "d\ne"]]);
});

it("reads an escaped quote", () => {
  expect(parseCsv('"say ""hi""",x').rows).toEqual([['say "hi"', "x"]]);
});

it("accepts CRLF and LF line endings, also inside quotes", () => {
  expect(parseCsv('a,b\r\n"c\r\nd",e\r\n').rows).toEqual([["a", "b"], ["c\r\nd", "e"]]);
});

it("strips a BOM", () => {
  expect(parseCsv("﻿a,b\n1,2").rows).toEqual([["a", "b"], ["1", "2"]]);
});

it("ignores a trailing newline and blank lines at the end", () => {
  expect(parseCsv("a,b\n1,2\n\n\r\n").rows).toEqual([["a", "b"], ["1", "2"]]);
});

it("keeps ragged rows as they are", () => {
  expect(parseCsv("a,b,c\n1\n1,2,3,4").rows).toEqual([["a", "b", "c"], ["1"], ["1", "2", "3", "4"]]);
});

it("keeps empty fields", () => {
  expect(parseCsv("a,,c\n,,").rows).toEqual([["a", "", "c"], ["", "", ""]]);
});

it("gives no rows for empty or blank input", () => {
  expect(parseCsv("").rows).toEqual([]);
  expect(parseCsv("\n\r\n").rows).toEqual([]);
});

it("reports an unterminated quote and keeps what was read", () => {
  const r = parseCsv('a,"b\nc');
  expect(r.unclosed).toBe(true);
  expect(r.rows).toEqual([["a", "b\nc"]]);
  expect(parseCsv('a,"b"\n').unclosed).toBe(false);
});

it("treats a stray quote inside a field as a literal", () => {
  const r = parseCsv('a,Needs 27" monitor');
  expect(r.rows).toEqual([["a", 'Needs 27" monitor']]);
  expect(r.unclosed).toBe(false);
});

it("does not merge rows around stray quotes", () => {
  const r = parseCsv('a,Needs 27" monitor\nb,plain\nc,Has 32" screen');
  expect(r.rows).toEqual([["a", 'Needs 27" monitor'], ["b", "plain"], ["c", 'Has 32" screen']]);
  expect(r.unclosed).toBe(false);
});

it("opens a quoted field after leading spaces and drops them", () => {
  expect(parseCsv('a, "b,c"').rows).toEqual([["a", "b,c"]]);
});

it("keeps the leading space of an unquoted field after a quoted one", () => {
  expect(parseCsv('Acme, "Software Engineer, II", applied').rows).toEqual([
    ["Acme", "Software Engineer, II", " applied"],
  ]);
});

it("reads a quoted field with an escaped quote, comma and newline between plain fields", () => {
  expect(parseCsv('x,"say ""hi"", ok\nnext",y').rows).toEqual([["x", 'say "hi", ok\nnext', "y"]]);
});

it("treats a quote after a closing quote as a literal", () => {
  const r = parseCsv('"abc" "def",x');
  expect(r.rows).toEqual([['abc "def"', "x"]]);
  expect(r.unclosed).toBe(false);
});

it("splits a tab-separated row into fields", () => {
  expect(parseCsv("a\tb\n1\t2").rows).toEqual([["a", "b"], ["1", "2"]]);
});

it("reads a quoted newline inside a tab-separated cell", () => {
  expect(parseCsv('a\tb\n"x\ny"\t2').rows).toEqual([["a", "b"], ["x\ny", "2"]]);
});

it("reads a Markdown pipe table, trimmed, without edge pipes or the separator row", () => {
  expect(parseCsv("| a | b |\n|---|:-:|\n| 1 | 2 |").rows).toEqual([["a", "b"], ["1", "2"]]);
});

it("drops prose lines before a pipe table", () => {
  expect(parseCsv("Here is your table:\n\n| a | b |\n|---|---|\n| 1 | 2 |").rows).toEqual([["a", "b"], ["1", "2"]]);
});

it("keeps a CSV whose note line starts with a pipe as CSV", () => {
  expect(parseCsv("company,notes\nAcme,ok\n| not a table,x").rows).toEqual([
    ["company", "notes"],
    ["Acme", "ok"],
    ["| not a table", "x"],
  ]);
});

it("keeps a comma table when a quoted header cell contains a pipe", () => {
  expect(parseCsv('a,"b|c"\n1,2').rows).toEqual([["a", "b|c"], ["1", "2"]]);
});

it("reads a TSV with CRLF line endings without carriage returns in cells", () => {
  const { rows } = parseCsv("a\tb\r\n1\t2\r\n");
  expect(rows).toEqual([["a", "b"], ["1", "2"]]);
  expect(rows.flat().some((c) => c.includes("\r"))).toBe(false);
});

it("keeps an empty trailing cell in a TSV row", () => {
  expect(parseCsv("a\tb\t\n1\t2\t3").rows[0]).toEqual(["a", "b", ""]);
});

it("reads a quote in a pipe table as a literal, without merging rows", () => {
  const r = parseCsv('| Company | Role |\n|---|---|\n| Acme | "Dream job |\n| Beta | 27" monitor |');
  expect(r.rows).toEqual([
    ["Company", "Role"],
    ["Acme", '"Dream job'],
    ["Beta", '27" monitor'],
  ]);
  expect(r.unclosed).toBe(false);
});

it("keeps the quotes of a pipe cell that starts with a quoted word", () => {
  expect(parseCsv('| Company | Role |\n|---|---|\n| Acme | "Senior" Engineer |').rows[1]).toEqual(["Acme", '"Senior" Engineer']);
});

it("keeps an empty last cell in a pipe row", () => {
  expect(parseCsv("| h1 | h2 |\n|---|---|\n| a | |").rows[1]).toEqual(["a", ""]);
});

it("reads a tab cell that only starts with a quote literally", () => {
  const r = parseCsv('Acme\t"Dream job" per recruiter\tx');
  expect(r.rows).toEqual([["Acme", '"Dream job" per recruiter', "x"]]);
  expect(r.unclosed).toBe(false);
});

it("does not fail a tab paste on a quote that never closes", () => {
  const r = parseCsv('Acme\t"Waiting on HR\tx\nBeta\tok\ty');
  expect(r.rows).toEqual([["Acme", '"Waiting on HR', "x"], ["Beta", "ok", "y"]]);
  expect(r.unclosed).toBe(false);
});

it("reads a Sheets quoted multi-line tab cell with doubled quotes", () => {
  const r = parseCsv('a\t"line 1\nsays ""hi"""\tb');
  expect(r.rows).toEqual([["a", 'line 1\nsays "hi"', "b"]]);
  expect(r.unclosed).toBe(false);
});

it("keeps the comma-mode quote rule for a cell that only starts with a quote", () => {
  const r = parseCsv('x,"Dream job" per recruiter');
  expect(r.rows).toEqual([["x", "Dream job per recruiter"]]);
  expect(r.unclosed).toBe(false);
});
