# Brief: Applications list

- **Who and main task:** an active job seeker checking where things stand and what needs action.
- **Style:** keep the ledger tokens of docs/DESIGN.md (colors, IBM Plex Sans, stamps), calm minimal. Only the layout changes.
- **Change level:** same features, new layout.
- **References:** none given.

## Must show and do (from the current screen)
- Rows: job title, status stamp, company, work mode, monthly salary, date applied ("Not applied yet" for Saved without one); missing values are left out. Selecting a row opens the detail.
- Status filter: All, the nine statuses, "Needs follow-up". No counts in the options.
- "Needs follow-up" view: applications at Applied with no interview ahead and no activity for 7 days or more, quietest first; the date becomes "Applied 12 days ago" / "Last interview 9 days ago"; count line "4 applications need a follow-up"; no sort control; no urgency wording or warning colors.
- Sort: date applied, last updated, company, status, each with a direction; hidden in Needs follow-up.
- Load more (50 at a time). Add application (floating button on a phone, header button from 1280).
- Navigation: Applications, Interviews, Inbox (pending badge), Account. Bottom bar on a phone, 240px side bar from 1280.
- From 1280: two panes, list and detail.
- States: loading skeleton, slow-start note, load failed with Retry, refresh failed with old rows, load-more failed, empty (none yet, none with this status, nothing to follow up).

## Cannot be invented
No search, no per-status counts, no summary banners, no location (DESIGN.md section 2).

## Round 2 (2026-12-26)
- Same direction: LinkedIn-like feel, a LinkedIn-style view and a register view, follow-up as a tab.
- Change level: free. Components and look may break docs/DESIGN.md in mockups; the data and backend limits still hold.

# Brief: Application detail (2026-12-26)
- Experiment with the detail panel and phone sheet only; the approved list stays as is.
- Must show and do: job title, company, status (change it), monthly salary, work mode, date applied, website, job posting link, notes, interviews (date and time, mode, interviewer, outcome, notes; add, edit, delete, add to calendar), edit and delete the application.
- No status history exists, so no history of status changes may be drawn.

## Added requirements: filters, counts, month groups (2026-12-26)
Confirmed by the user earlier and left out of the approved design. Mocked in `mockups/round12/`; the rest of the approved design stays.
- Filters shared by Cards and Register: status, date applied range, work mode (On-site, Hybrid, Remote, Not set), has interview. The active filters are shown, with a one-tap "Clear all".
- Status counts on the stage rail and the phone sheet.
- Group by month when sorted by date applied.
- Widths: 1440px, 1024px, phone 390px. States: filters active, and no results.

This replaces "No per-status counts" under "Cannot be invented" above (DESIGN.md section 2 needs the same change).
