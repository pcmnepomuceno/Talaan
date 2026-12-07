// A synthetic job-tracker sheet for the import tests: 90 applications, then a "Summary" block like the one a
// Sheets export adds, then empty rows. Deterministic, fake companies only.
export const DATA_ROWS = 90;

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const ROLES = ["Backend Engineer", "Frontend Engineer", "Data Analyst", "QA Engineer", "Support Engineer", "DevOps Engineer", "Product Designer", "Web Developer"];
const STATUSES = ["Submitted", "Under Review", "Rejected", "Action Required", "Interview / Exam", ""];
const PLATFORMS = ["Jobstreet", "LinkedIn", "Direct"];

// Sheets writes "Oct 14, 2026".
function day(offset: number): string {
  const d = new Date(Date.UTC(2026, 0, 1 + offset));
  return `${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}, 2026`;
}

function note(i: number): string {
  if (i === 7) return "Left a message.\nCall back on Monday"; // a newline in a cell
  if (i % 10 === 3) return "Recruiter called, wants a portfolio"; // a comma
  if (i % 4 === 0) return "";
  return i % 2 ? "Follow up in two weeks" : "Referred by a friend.";
}

export function importSheet(): { head: string[]; rows: string[][] } {
  const head = ["Company", "Role", "Status", "Applied Date", "Latest Update Date", "Platform / Source", "Notes / Next Steps"];
  const rows: string[][] = [];
  for (let i = 0; i < DATA_ROWS; i++) {
    const applied = Math.floor(i * 3.7); // Jan 1 .. Nov 26
    rows.push([
      `Northwind Test ${String(i + 1).padStart(2, "0")}`,
      `${ROLES[i % ROLES.length]} ${i + 1}`,
      STATUSES[i % STATUSES.length],
      day(applied),
      day(applied + 5),
      PLATFORMS[i % PLATFORMS.length],
      note(i),
    ]);
  }
  rows.push(
    ["## Sheet name: Summary"],
    ["Application summary"],
    ["Status", "Count"],
    ["Submitted", "64"],
    ["Rejected", "7"],
    ["Under Review", "9"],
    ["Action Required", "5"],
    ["Interview / Exam", "5"],
    ["Total", "90"],
    ...[0, 1, 2].map(() => head.map(() => "")),
  );
  return { head, rows };
}

type Sheet = { head: string[]; rows: string[][] };
const all = (s: Sheet) => [s.head, ...s.rows];
const quoted = (c: string) => `"${c.replaceAll('"', '""')}"`;

export const asTsv = (s: Sheet) => all(s).map((r) => r.map((c) => (/["\n\t]/.test(c) ? quoted(c) : c)).join("\t")).join("\n");

export const asCsv = (s: Sheet) => all(s).map((r) => r.map((c) => (/[",\n]/.test(c) ? quoted(c) : c)).join(",")).join("\n");

// A Markdown table cannot hold a newline, so it becomes a space here. The tests compare remarks with
// whitespace collapsed, for all three formats.
export const asPipe = (s: Sheet) =>
  [s.head, s.head.map(() => "---"), ...s.rows].map((r) => `| ${r.map((c) => c.replace(/\s*\n\s*/g, " ")).join(" | ")} |`).join("\n");

/** The TSV without the heading row and the title row: the count rows follow the data directly. */
export const asTsvNoHeading = (s: Sheet) => asTsv({ head: s.head, rows: s.rows.filter((_, i) => i !== DATA_ROWS && i !== DATA_ROWS + 1) });
