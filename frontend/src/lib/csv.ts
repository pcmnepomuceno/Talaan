// RFC 4180 CSV reader for the import: quotes, "" for a quote, commas and CR/LF inside quoted fields.
// It picks the delimiter itself: a Markdown pipe table (a line starting with "|" followed by a
// separator row like |---|:-:|; earlier prose lines are dropped, edge pipes and the separator row
// are removed, cells are trimmed), else tabs when the first non-blank line has one (Google Sheets),
// else commas. Pipe pastes never quote (Markdown has no quoting, so a quote is a literal); comma and tab
// pastes share the quote rule below, and tab pastes add the closing-quote check.
// No dependency. Returns rows of fields as written (ragged rows stay ragged); a leading BOM and
// blank lines are dropped. An unterminated quote runs to the end of the text and is reported in
// `unclosed`, so the caller can refuse the paste instead of importing a swallowed tail.
// A quote opens a quoted field only at the start of a field (after optional spaces or tabs, which
// are dropped); anywhere else, including after a closing quote, it is a literal character, so a
// stray quote (`27" monitor`) cannot swallow the commas and newlines that follow it.
// In a tab paste a quote opens a field only when its closing quote ends the cell (next is a tab, a line
// end or the end of the text), so `"Dream job" per recruiter` and a quote that never closes stay literal;
// Sheets always quotes a cell with a quote this way. Comma pastes keep the plain rule.
const SEP_CELL = /^\s*:?-+:?\s*$/;

// Cells of a trimmed "|" line without its edge pipes (detection only, quotes are not read).
const pipeCells = (line: string) => {
  const cells = line.trim().split("|");
  if (cells[0].trim() === "") cells.shift();
  if (cells.length && cells[cells.length - 1].trim() === "") cells.pop();
  return cells;
};

// Offset of the pipe header line when the next line is a separator row, else -1.
function findPipeHeader(src: string): number {
  const lines = src.split(/\r\n|\r|\n/);
  let offset = 0;
  const starts: number[] = [];
  for (const l of lines) {
    starts.push(offset);
    offset += l.length;
    if (src[offset] === "\r" && src[offset + 1] === "\n") offset++;
    offset++;
  }
  for (let i = 0; i + 1 < lines.length; i++) {
    if (!lines[i].trim().startsWith("|")) continue;
    const next = pipeCells(lines[i + 1]);
    if (lines[i + 1].trim().startsWith("|") && next.length && next.every((c) => SEP_CELL.test(c))) return starts[i];
  }
  return -1;
}

// Whether the quote at `i` is closed by a lone quote that ends the cell (`""` pairs are skipped).
// ponytail: an unclosed quote followed later by a cell ending in a quote just before a tab (like `27"`) still pairs
// with that quote and swallows the text between; the upgrade path is an unquoted re-read of the paste.
function closesCell(src: string, i: number): boolean {
  for (let j = i + 1; j < src.length; j++) {
    if (src[j] !== '"') continue;
    if (src[j + 1] === '"') j++;
    else return j + 1 === src.length || "\t\r\n".includes(src[j + 1]);
  }
  return false;
}

export function parseCsv(text: string): { rows: string[][]; unclosed: boolean } {
  let src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  let delim = ",";
  const head = findPipeHeader(src);
  const pipe = head >= 0;
  if (pipe) {
    src = src.slice(head);
    delim = "|";
  } else if ((src.split(/\r\n|\r|\n/).find((l) => l.trim() !== "") ?? "").includes("\t")) delim = "\t";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  let fresh = true; // nothing but spaces or tabs read in this field so far
  let started = false; // anything seen on this line, so "" and "\n" are told apart from a real row
  const endRow = () => {
    row.push(field);
    // A blank line is one empty field: skipped, not a row.
    if (started) rows.push(row);
    row = [];
    field = "";
    started = false;
    fresh = true;
  };
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (src[i + 1] === '"') {
        field += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !pipe && fresh && (delim !== "\t" || closesCell(src, i))) {
      field = "";
      quoted = true;
      fresh = false;
      started = true;
    } else if (c === delim) {
      row.push(field);
      field = "";
      fresh = true;
      started = true;
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      endRow();
    } else {
      field += c;
      if (c !== " " && c !== "\t") fresh = false;
      started = true;
    }
  }
  if (started) endRow();
  if (!pipe) return { rows, unclosed: quoted };
  const out = rows
    .map((r) => {
      const cells = r.map((c) => c.trim());
      if (cells[0] === "") cells.shift();
      if (cells.length && cells[cells.length - 1] === "") cells.pop();
      return cells;
    })
    .filter((cells) => !cells.every((c) => SEP_CELL.test(c)));
  return { rows: out, unclosed: quoted };
}
