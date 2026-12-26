# Round 12: what needs backend work

The list loads 50 at a time, so the browser cannot filter or count. Today `GET /applications` takes `follow_up`, `days`, `status`, `sort`, `order`, `limit`, `offset`.

| In the mockup | Backend change |
|---|---|
| Status filter | None: `status` exists. |
| Search (job or company) | New `q` parameter, matching job title or company, case ignored. |
| Date applied range | New `date_from` and `date_to`, inclusive. Rows without a date are excluded when either is set. |
| Work mode, several at once, with "Not set" | New repeatable `work_mode` parameter; "Not set" matches a null `mode_of_work`. |
| Has interview | New `has_interview`: at least one interview, past or future (EXISTS on interviews). |
| Status counts | New. Counts per status for the caller under the same filters **except** `status`, plus their sum. Either a `counts` field on the list response or `GET /applications/counts`. |
| Follow-up count | None: `follow_up=true` already returns `total`. |
| "Show N applications" (phone sheet) | None: the list response's `total`, with the new filters. |
| Group by month | None: the server already sorts by date applied with undated rows last, so the browser adds a header where the month changes, including across "Load more". |
| Clear all, active filter chips, view toggle | None. |

- Counts must be refetched after a status change, create, delete or import.
- Every new parameter stays scoped to the caller, with tests in the same commit.
- No new index is expected at personal-tracker size.

## Choices made in the mockup, to confirm
- Counts follow the date, work mode, interview and search filters, so each number is what a tap would show.
- Filters and counts do not apply to the Follow-up view, which has its own fixed rules; its filter controls are hidden.
- Status is chosen on the stage rail (desktop) or sheet (phone), one at a time; work mode allows several.
- "Clear all" also clears the status and the search.
- At 1024px: the 88px side rail from DESIGN.md section 7, then the three-pane layout. The approved design had not covered this width.
