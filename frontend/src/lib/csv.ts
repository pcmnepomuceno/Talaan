// RFC 4180 CSV reader for the import: quotes, "" for a quote, commas and CR/LF inside quoted fields.
// No dependency. Returns rows of fields as written (ragged rows stay ragged); a leading BOM and
// blank lines are dropped. An unterminated quote runs to the end of the text and is reported in
// `unclosed`, so the caller can refuse the paste instead of importing a swallowed tail.
// A quote opens a quoted field only at the start of a field (after optional spaces or tabs, which
// are dropped); anywhere else, including after a closing quote, it is a literal character, so a
// stray quote (`27" monitor`) cannot swallow the commas and newlines that follow it.
export function parseCsv(text: string): { rows: string[][]; unclosed: boolean } {
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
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
    } else if (c === '"' && fresh) {
      field = "";
      quoted = true;
      fresh = false;
      started = true;
    } else if (c === ",") {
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
  return { rows, unclosed: quoted };
}
