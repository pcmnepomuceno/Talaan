# Design gate status

| Screen | Stage | Approval |
|---|---|---|
| Applications list (`/applications`) | 3: approved (mockups only run ends here) | approved 2026-12-26: `mockups/round12/f.html` |
| Application detail (panel and phone sheet) | 3: approved (mockups only run ends here) | approved 2026-12-26: `mockups/round11/f.html`; 1024px layout from `mockups/round12/f.html` |

## Saved from round 1 (`mockups/index.html`, on hold, not approved)
- A follow-up first, B register table, C stage groups. User: "so far, I like the layouts".
- Wanted: a LinkedIn-like job-search feel; two views the user picks (LinkedIn-style and register).
- Follow-up is a tab, not a top block: following up is the user's choice.

## Round 2 (`mockups/round2/`)
- Same direction, with much more freedom over components and look.

## Round 2 reactions (2026-12-26)
- F workspace first ("looks clean"), E journey cards second. D: too many statuses, Add button sits wrong.
- No round 2 option is good on a phone; the user prefers the old one unless given real mobile options.
- Accepted: search by company and job title (needs a backend change, not yet planned).
- docs/DESIGN.md may be changed to fit the approved design.

## Round 3 (`mockups/round3/`)
- F on desktop with E's stage track; three phone layouts.

## Round 3 reactions (2026-12-26)
- Phone: thumb bar chosen ("everything's just down there"), with the Talaan logo kept in a top bar.
- Desktop workspace: "I'm digging it. It looks clean." Job list rows need work: compact is good, but not pleasing to the eye.

## Round 4 reactions (2026-12-26)
- Row style 1, without the company initials: they take space and are not necessary.

## Approval: Applications list
- Mockup: `mockups/round4/f.html` (row style r=4). Date: 2026-12-26.
- User's words: "I like B, but the 4 days ago or 2 weeks ago shouldn't be in the center as well. It should be on the right. And after that, I approve it." (The change was made.)
- Not built yet. Before building: lock DESIGN.md (stage 4), and plan the search backend change.

## Application detail reactions (2026-12-26)
- Design 1 on desktop, design 2 on phones.
- Status bar should show the stage with more than blue (outlines or colors).
- Change status by swiping on phones; arrows, clicking the bar or the dropdown on desktop.
- Round 6 reactions: look 1 liked but not compact; color per stage liked, but steps must not change size; try arrows without stage names.
- Round 7 reactions: style 1; arrows more minimal, dropdown more noticeable, show that it is the status, Undo without the extra row.
- Round 8 reactions: design C works well, but all three look off-putting; the whole box changing color is too much. Wants low-key color, fades.
- Round 9 reactions: fading line (look 2); "Status" label above the dropdown, dropdown stretched; solid bold line for Rejected and other closed stages; decide how saving works.
- Round 10 reactions: option A, Cancel and Save. Desktop: move Edit and Delete to the upper right, in line with the title; compare symbols and buttons.
- Round 11: symbols for application Edit and Delete, and also on the next-interview box.
- Round 11: Add to calendar was too wide and loud; made it smaller.
- Round 11: next-interview box with fewer rows: symbols top right, Add to calendar on the right beside the details.
- Round 11: interview rows also use symbols on the right; added more interviews to check how they stack.
- Round 11: in interview rows, symbols go on top and the outcome stamp below.
- Round 11: interview symbols felt too big; made them smaller and the rows shorter.
- Round 11: interview outcome stamps all the same width.

## Approval: Application detail
- Mockup: `mockups/round11/f.html` (default URL, no parameters). Date: 2026-12-26.
- User's words: "It's approved."
- After approval the user asked for a consistency check ("the newest applied drop down near the cards and register toggle"). Changed in round 11: one 8px radius for controls; search, sort and view toggle match; equal-width stamps in Register; "Not applied yet" everywhere; full-width sort and view toggle in the phone sheet; no wrapping on the phone stage button; shorter phone search hint; no orphan tile; the detail follows the filtered list.

- Later the same day, on the user's note: salary, work mode and date applied now share one row in the desktop detail panel.

Session summary and the stage 4 plan: `docs/design/handoff-2026-12-26.md`.

## Round 12 (2026-12-26): missing requirements
- The user pointed out confirmed requirements missing from the approved design: shared filters, status counts, month groups.
- Mockup: `mockups/round12/f.html` (`?demo=active`, `?demo=none`, `&sheet=1` on phones); all states side by side in `mockups/round12/index.html`. Backend notes: `round12-backend.md`.
- Reaction: no extra filter row above the panes on desktop. Filters, active chips and "Clear all" moved into the left column under "Closed".
- Also touches the detail: at 1024px it now uses the desktop layout. The rest is as approved.
- A "Filters" heading was added above the filter buttons.
- **Approved.** User's words: "Round 12 is approved."

## Approval: Register detail panel (round 13, 2026-12-26)
- Mockup: `mockups/round13/f.html?view=register` (docked panel; `&p=over` is the rejected overlay). Desktop only (1024 and up); phones keep the bottom sheet.
- User's words: "Docked panel. Closing it or clicking another row drops an unsaved status change. Clicking outside doesn't close it."
- After approval the mockup was fixed to match: clicking another row kept the unsaved change, and now drops it.

## Approval: component preview (`/design`, stage 4, 2026-12-29)
- Page: `/design`, "Applications components (v3.0)", at commit 6ee735c. It shows the components of DESIGN.md 6.15 to 6.23.
- User's words: "I approve /design."
- Not on the live screens yet: that is stage 5.

## Not done yet
- Stage 5 code change: the active navigation highlight is still a pill in the code; it becomes 8px radius (DESIGN.md 6.7, 5.2).
- Follow-up view: it hides the filter controls and chips (checked at 1440, 1024 and 390), but shows no note, and the other status counts stay filtered with nothing to say why (for example "All 3" of 10). Decide before building: add a short note such as "Filters don't apply to Follow-up" while filters are set, or show unfiltered counts there.
- Done (DESIGN.md v3.0 on 2026-12-27, preview approved 2026-12-29). Stage 4: update `docs/DESIGN.md` (list filtering, search, surfaces and radius, progress line, inline status change, symbol Edit and Delete, phone top and thumb bars), then a component preview page for the user to check.
- Decide where the Cards/Register choice lives: the mockup has it in the header; Account was discussed earlier.
- Search by job title and company needs a backend change (plan first).
- DECISIONS.md entries for the decisions above.
- Not checked: keyboard use, swipe on a real phone, loading and error states of the final design.
- Stage 5 question: what the next-interview box heading says when the interview is today or tomorrow (the mockup only shows "In 5 days").
- Stage 5 question: whether `/applications/[id]` stays as its own page.
- Stage 5 code change: after a slow save the status control moves focus to its select even if the user has moved on, for example to the search field (`status-control.tsx`, `save()`). Take focus only when it is still on Save, on the select or on the page itself.
- Stage 5 code change (recorded 2026-12-29): the Applied chip in `list-filters.tsx` shows no year, so 2025-10-28 to 2026-10-28 reads "Oct 28 to Oct 28". Show the year when an end is not in the current year or the two ends differ in year, and update DESIGN.md 6.16.
- Stage 5 code change (recorded 2026-12-29): Escape in a search field with text relies on the browser to clear it (`dialog.tsx`, `list-header.tsx`). Firefox may not clear it, and then nothing happens. This is not confirmed in Firefox: check it there first, then clear the field in `SearchField`.
- Stage 5 code change (recorded 2026-12-29): in `status-control.tsx` a two-finger touch can be read as a swipe and draft another status. Track the `pointerId`, ignore other pointers, and clear it on `pointercancel`.
- Stage 5 code change (recorded 2026-12-29): in `list-filters.tsx` a filter opener left open when the view becomes Follow-up without a click (browser Back) is invisible but takes the first Escape. Close it when `followUp` turns on.
- Stage 5 code change (recorded 2026-12-29): in `stage-list.tsx` the stage sheet says "Show 0 applications" while counts load. Make `shown` optional and leave the number out until it is known.
- Done 2026-12-29 (PR #61: toasts show inside the open dialog, which includes the phone sheets because they use the same `Dialog`). Stage 5 condition (recorded 2026-12-29): do not ship the status control before the toast bug in the ROADMAP.md Backlog (toasts raised while a modal dialog is open are drawn behind it) is fixed.
- Not redesigned: login and signup, add and edit forms, Interviews, Inbox, Account, import, admin.

