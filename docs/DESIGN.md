# Talaan Design System v3.0 (Design.md)

This file is the single source of truth for Talaan's look. Screens must use these exact token values. Do not substitute a Material 3 palette or any color not listed here. Do not copy the layout, content or branding of any other product.

**v3.0 (2026-12-27)** makes the approved Applications design the standard: the list (`docs/design/mockups/round12/f.html`), the detail panel and phone sheet (`round11/f.html`), the 1024px layout (`round12/f.html`) and the docked Register panel (`round13/f.html?view=register`). The new page and card colors and the new radii apply to every screen. The Applications layouts, the 768 to 1023px bottom navigation on every screen, and the components marked "planned" in docs/FRONTEND.md are built in stage 5: until then the live Applications screens keep their current layout, and the rules of v3.0 that describe them are the target, not the live screens.

## 1. Brand & Tone
- **Product**: Talaan, a job application tracker for Filipino job seekers. "Talaan" means a register or list.
- **Concept**: a ledger. The product feels like a well-kept register: a soft off-white page, ruled lines, ink-blue, and one small orange stamp color. Rows sit in a ruled sheet instead of a stack of separate cards.
- **Purpose**: a calm, organized space for tracking applications, interviews and notes in the Philippines.
- **Tone**: calm, trustworthy, utilitarian, low-stress. Plain, neutral wording. No cheerleading copy, no exclamation marks, no motivational lines, no filler words such as "quiet", "seamless" or "effortless".
- **Structural color**: the top app bar is a solid ink-blue band on every screen and the sign in screen opens with a larger ink-blue band. The page is the soft off-white or deep navy of `color-bg-page`. This is the color structure; do not add other colored blocks.
- **Accent rule**: the orange stamp color is small and rare. It appears only in the logo's margin line, the Interviewing status, and nothing else.
- **Aesthetic principles**:
  - Zero gamification: no streaks, confetti, badges, scores or urgency prompts. The one exception is the Inbox pending-count badge (6.7, 2026-12-04): a flat rectangle, not a pill, that counts suggestions waiting for a decision. It is work to do, not a reward. The thumb bar's filter count (6.23) is the second, for the same reason.
  - No gradients, glow, glass, illustrations, mascots, accent stripes or decorative bars.
  - One typeface, three weights. Sentence case everywhere. No all-caps labels, no monospace labels, no eyebrow labels, no pill shapes, no status dots.
  - Hairline rules and 1px borders for structure. Shadows only on floating elements and, on the Applications screen, the soft panel shadow of 5.3.
  - Clear hierarchy, generous breathing room, outlined icons only.
- **Platform**: mobile first (390px wide), then tablet and desktop layouts built from the same components. Light and dark mode are both first-class.

### 1.1 Logo
The mark is a "T" made of ruled lines: a horizontal top rule is the crossbar, a vertical margin line is the stem, and three ruled lines sit to the right of the stem (the last one shorter). Geometry on a 64 x 64 grid: crossbar x 6 to 58, y 10 to 15; margin line x 19 to 24, y 10 to 56; ruled lines at y 27, 37 and 47 from x 31 to 55 (the last to x 45), stroke 3.5, round caps. Colors: on paper, crossbar and lines are `color-primary` and the margin line is `color-stamp`. On the ink-blue app bar, crossbar and lines are `color-bar-text` and the margin line is `color-bar-stamp`. At 16 to 32px use a simplified mark with two ruled lines and stroke 5. The wordmark "Talaan" is set in the typeface at 600 weight next to the mark.

---

## 2. Data and Scope Rules (what screens may show)
Screens may only show data that exists in the product. Never invent fields.

- **Application fields**: company, job title, status, date applied (optional while status is Saved), monthly gross salary in PHP, work mode (Not set, On-site, Hybrid, Remote; optional), company website URL, job posting URL, notes.
- **Interview fields**: date and time (shown in PHT), mode (On-site, Online, Async), interviewer (optional), outcome (always present: Pending, Good or Bad; a new interview starts as Pending), notes.
- **Account fields**: account name, email, password, invite code (sign up only).
- **Not in v1, do not design**: notification bell, "total" or "active interviews" summary banners, location or city, industry, interview "stage x of y", meeting links, draft state, profile photos, social login.
- **Navigation**: exactly four destinations, `Applications`, `Interviews`, `Inbox` and `Account` (v2.4; `Interviews` is the agenda of 8.8; `Inbox`, the suggestions inbox, added 2026-12-04).
- **Filtering, search and counts** (v3.0, replaces v2.6): the Applications list can be searched (job title or company, case ignored, done by the server), filtered by stage (one at a time, including the view "Follow-up", 6.4), by date applied (a range), by work mode (several at once, with "Not set") and by "Has interview". Each stage shows the number of applications it would list under the other filters and the search (6.4). The Follow-up count line (6.5d), the stage counts and the Inbox pending-count badge (6.7) are the counts in the app. "Total" and "active interviews" banners stay banned. The Interviews agenda has no status, search or counts (8.8).

---

## 3. Color Tokens

Components refer to token names. Never hard-code a hex value in a component.

### 3.1 Core Tokens

| Token | Light | Dark | Usage |
|---|---|---|---|
| `color-primary` | `#1F3A6E` | `#A9C0F5` | Primary buttons, active nav, links, active filter tab, focus ring |
| `color-primary-pressed` | `#142A52` | `#C9D8FA` | Pressed state of primary elements |
| `color-primary-tint` | `#E3E9F5` | `#1B2B4F` | Selected row fill, active nav pill, ghost button pressed fill |
| `color-bg-page` | `#F2F0EB` | `#0C1220` | Screen background (v3.0; was `#F7F3EA` / `#0E1626`) |
| `color-surface-card` | `#FFFFFF` | `#151E33` | Ledger sheet, Applications panels, inputs, bottom sheets, dialogs, nav bars (v3.0; was `#FFFDF8` / `#152038`) |
| `color-surface-subtle` | `#EFE9DB` | `#1C2A47` | Segmented control track, skeleton highlight, disabled fills |
| `color-border-subtle` | `#DDD5C3` | `#28365A` | Sheet borders, row rules, dividers, nav bar borders |
| `color-border-input` | `#857F72` | `#6B7EA6` | Input, select and segmented-control outlines |
| `color-border-strong` | `#5F5A50` | `#9AAAD0` | Input hover border, secondary button hover border |
| `color-text-primary` | `#1A2236` | `#EEF2FA` | Headings, titles, values |
| `color-text-secondary` | `#454D60` | `#C6D0E6` | Company names, unselected tabs, text on `color-surface-subtle` |
| `color-text-muted` | `#5F6677` | `#96A3C0` | Helper text, dates, placeholders (only on page or card surfaces) |
| `color-text-inverse` | `#F7F3EA` | `#0E1626` | Text on solid primary and destructive buttons |
| `color-focus-ring` | `#1F3A6E` | `#A9C0F5` | 2px focus ring with 2px offset on every focusable element |
| `color-bar-bg` | `#1F3A6E` | `#172A52` | Top app bar and the sign in band |
| `color-bar-text` | `#F7F3EA` | `#EEF2FA` | Text and icons on the app bar |
| `color-bar-stamp` | `#F97316` | `#FB923C` | The logo's margin line on the app bar only |
| `color-stamp` | `#C2410C` | `#FB923C` | The logo's margin line on paper only |

### 3.2 Status Tokens
Rule: a status is always a text label inside a flat rectangular stamp, never by color alone. Labels are sentence case ("Interviewing", not "INTERVIEWING").

| Status | Light text | Light bg | Light border | Dark text | Dark bg | Dark border |
|---|---|---|---|---|---|---|
| Saved | `#454D60` | `#EFE9DB` | `#DDD5C3` | `#C6D0E6` | `#1C2A47` | `#34456B` |
| Applied | `#1F3A6E` | `#E3E9F5` | `#B7C5E3` | `#A9C0F5` | `#1B2B4F` | `#34508F` |
| Screening | `#0E5F73` | `#E1F0F4` | `#A8D3DE` | `#7DD3E8` | `#0F2F3A` | `#1F6477` |
| Interviewing | `#9A3412` | `#FFEDD5` | `#FDBA74` | `#FDBA74` | `#3A1D0C` | `#9A4A18` |
| Offered | `#166534` | `#E6F4EA` | `#A7D7B4` | `#86EFAC` | `#0F2E1B` | `#1F6B3A` |
| Accepted | `#14532D` | `#CFEBD7` | `#7FC495` | `#6EE7A0` | `#0A3D22` | `#1E7A44` |
| Rejected | `#991B1B` | `#FBE6E4` | `#F0B0AB` | `#FCA5A5` | `#3B1214` | `#8F2A2E` |
| Withdrawn | `#57534E` | `#EDEAE4` | `#D6D0C4` | `#C9C2B4` | `#26231F` | `#4A453D` |
| Ghosted | `#854D0E` | `#F8EBCB` | `#E3C57E` | `#FCD34D` | `#35280A` | `#8A6A12` |

Interview outcome stamps reuse these colors: Pending uses Saved, Good uses Offered, Bad uses Rejected. The labels are exactly "Pending", "Good" and "Bad".

Invite stamps (v2.8, the admin screen) also reuse these colors: Unused uses Applied, Used uses Offered, Expired uses Withdrawn. The labels are exactly "Unused", "Used" and "Expired".

All text and background pairs above were checked at 4.5:1 or better.

v3.0 page and card colors, calculated: text is at least 5.05:1 on the page (the lowest is `color-text-muted`) and input borders are at least 3.49:1 against the page, in both themes. The browser extension's popup copies these two colors and the radii of 5.2; the extension's published version changes only when the owner releases it.

### 3.3 Feedback Tokens

| Token | Light | Dark | Usage |
|---|---|---|---|
| `color-error-text` | `#B91C1C` | `#FCA5A5` | Inline validation text, error banner text |
| `color-error-bg` | `#FBE6E4` | `#3B1214` | Error banner fill, error input fill |
| `color-error-border` | `#F0B0AB` | `#8F2A2E` | Error input and banner border |
| `color-destructive` | `#B91C1C` | `#F87171` | Destructive button fill |
| `color-destructive-pressed` | `#991B1B` | `#FCA5A5` | Destructive button pressed |
| `color-success-text` | `#166534` | `#86EFAC` | Success toast text |
| `color-success-bg` | `#E6F4EA` | `#0F2E1B` | Success toast fill |
| `color-success-border` | `#A7D7B4` | `#1F6B3A` | Success toast border |
| `color-overlay` | `rgba(14, 22, 38, 0.60)` | `rgba(0, 0, 0, 0.60)` | Scrim behind sheets and dialogs |

Neutral hints (for example "Enter the amount before tax") use `color-text-muted`, never an error color.

---

## 4. Typography

- **Typeface**: `"IBM Plex Sans", -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif`. One family, weights 400, 500 and 600 only.
- **Numbers**: tabular figures (`font-feature-settings: "tnum" 1`) for salary, dates and times.
- **Case**: sentence case everywhere. No uppercase transforms.
- **Minimum size**: `14px` everywhere, including stamps, dates and helper text.

| Level | Size / line height | Weight | Tracking | Usage |
|---|---|---|---|---|
| Page Title | 24 / 32 | 600 | -0.01em | Auth titles, desktop pane titles |
| Bar Title | 18 / 24 | 600 | 0 | Text in the app bar |
| Section Title | 18 / 26 | 600 | 0 | Block titles, dialog titles |
| Body | 16 / 24 | 400 | 0 | Form values, notes |
| Body Medium | 16 / 24 | 500 | 0 | Button labels, input values, segment options |
| Row Title | 16 / 22 | 600 | 0 | Job title in rows |
| Caption | 14 / 20 | 400 | 0 | Helper text, dates, company in rows |
| Caption Bold | 14 / 20 | 600 | 0 | Field labels, salary in rows |
| Stamp | 14 / 18 | 500 | 0.01em | Status stamps, filter tabs |
| Next interview | 20 / 28 | 600 | 0 | The date and time in the next-interview box (6.19). The only use (v3.0) |

---

## 5. Spacing, Shape and Elevation

### 5.1 Spacing (8px grid)
`space-1` 4, `space-2` 8, `space-3` 12, `space-4` 16 (screen gutter, row padding), `space-5` 20, `space-6` 24 (section gap), `space-8` 32, `space-12` 48. The Applications mockups also use 6, 10 and 14 inside rows, rails and the detail; the values in 6.15 to 6.23 are those as drawn.

### 5.2 Radius
`radius-xs` 2 (status stamps, the status line segments, skeleton bars, import chips), `radius-inner` 4 (v3.0: parts nested inside a control, such as the segments of a segmented control), `radius-sm` 8 (v3.0, was 4: controls, that is buttons, inputs, selects, the segmented control, filter buttons, chips, banners, toasts), `radius-sheet` 12 (v3.0: panels, the ledger sheet, the month grid, the top corners of bottom sheets, dialog corners and the next-interview box), `radius-fab` 16 (floating add button). No fully rounded pill shapes anywhere. The radii apply to every screen.

### 5.3 Elevation and borders (one rule)
- The ledger sheet, inputs, selects, stamps, banners and nav bars use a 1px border and no shadow. Screens that were not redesigned (sign in and sign up, the add and edit forms, Interviews, Inbox, Account, import, admin, reset, request, privacy) keep their 1px borders.
- Three things have a floating shadow: the floating add button, bottom sheets and dialogs, and toasts. Shadow token: `0 4px 12px rgba(14, 22, 38, 0.14)`.
- Panel shadow (v3.0, Applications only): the panels of the Applications screen (the stage rail, the cards or register panel, the detail panel and the docked Register panel, 6.15 to 6.23) have bg `color-surface-card`, radius `radius-sheet`, no border, and the soft shadow `0 1px 2px rgba(14, 22, 38, 0.06), 0 6px 20px rgba(14, 22, 38, 0.07)` in both themes. No other element gets it.
- Never combine a border and a shadow on the same element. One exception: toasts keep their 1px border (tinted fills need it against the page) and also carry the shadow.
- Minimum touch target: 44 x 44px.

---

## 6. Components
All values below are token names. Every component must work in light and dark mode through tokens alone.

### 6.1 Buttons
Height 48px, radius `radius-sm`, label Body Medium. Focus: 2px `color-focus-ring` with 2px offset. Hover uses the Pressed colors.

| Variant | Default | Pressed | Disabled |
|---|---|---|---|
| Primary | bg `color-primary`, text `color-text-inverse` | bg `color-primary-pressed` | bg `color-surface-subtle`, text `color-text-muted` |
| Secondary | bg `color-surface-card`, text `color-text-primary`, 1px `color-border-input` | bg `color-surface-subtle` | text `color-text-muted`, border `color-border-subtle` |
| Ghost | no fill, text `color-primary` | bg `color-primary-tint` | text `color-text-muted` |
| Destructive | bg `color-destructive`, text `color-text-inverse` | bg `color-destructive-pressed` | bg `color-error-bg`, text `color-error-border` |

### 6.2 Text field and select
Height 48, padding 12 x 16, radius `radius-sm`, text 16px, bg `color-surface-card`.

| State | Border | Other |
|---|---|---|
| Default | 1px `color-border-input` | Placeholder `color-text-muted` |
| Hover | 1px `color-border-strong` | |
| Focus | 2px `color-primary` | Helper stays `color-text-muted` |
| Disabled | 1px `color-border-subtle` | bg `color-surface-subtle`, text `color-text-muted` |
| Error | 1.5px `color-error-text` | bg `color-error-bg`, message below in `color-error-text` with a leading icon |

Input, select and textarea borders always use `color-border-input` (3:1 against the surface), never `color-border-subtle`. Every form uses `noValidate` and shows its own inline errors; there are no native browser validation popups. Field label: Caption Bold, above the field. Required fields show "Required" in `color-text-muted` at the right of the label row. A prefix such as the peso sign and a suffix such as "/ month" sit inside the field on one line and never wrap.

### 6.3 Segmented control (Work mode: Not set, On-site, Hybrid, Remote)
Track height 44, bg `color-surface-subtle`, 1px `color-border-subtle`, radius `radius-sm` (8), padding 4. Selected segment: bg `color-primary`, text `color-text-inverse`, radius `radius-inner` (4, v3.0; was 2). Unselected: no fill, text `color-text-secondary`. Each segment has a 44px-tall hit area around the 36px visible segment, with 4px horizontal padding inside the label on the compact control only (full-width segments have none, so four labels fit at 320). Segments are equal width when the control is full width, and sized to their labels when it is compact (the theme toggle).

### 6.4 Status stamp and stage choice
- **Status stamp**: height 28, padding 4 x 10, radius `radius-xs`, Stamp type, sentence case label, uses the status tokens (text, bg, 1px border). It is a flat rectangle, never a pill, and has no dot or icon. Interview outcome stamps use the same component.
- **Stage choice and sort** (v3.0, replace the Status select of v2.3 and the "Sort by" select with its direction button): the stage is chosen on the stage rail or the stage sheet (6.15) and the sort in one select (6.17). The view "Follow-up" (renamed from "Needs follow-up") is not a status: it lists applications at Applied that have no interview ahead and no activity for 7 days or more, quietest first, and it is kept in `?status=follow_up` like a status. The sort is hidden in the Follow-up view.

### 6.5 Ledger sheet and application row
The **ledger sheet** is one container (bg `color-surface-card`, 1px `color-border-subtle`, radius `radius-sheet`, no shadow) holding rows separated by 1px `color-border-subtle` rules. Rows are not separate cards. It is used by every screen except the Applications screen: the Interviews agenda and day list, the admin invites, the Account sheet and the detail of 8.3 until stage 5. On the Applications screen the list is a panel (5.3) and its rows are the card row and the register row of 6.18.

The three-line application row of v2.9 (job title and stamp; company; work mode and salary left, date applied right) is replaced in v3.0 by the card row of 6.18; work mode and salary move to the register columns and the detail. On desktop the selected row has bg `color-primary-tint` (no accent stripe).

### 6.5d Follow-up count line (v2.6, changed in v3.0)
Shown only in the "Follow-up" view of the Cards view, once the list has loaded and has rows: one Caption line in `color-text-secondary` at the top of the list panel (padding 12 16 0), for example `4 applications need a follow-up` or `1 application needs a follow-up`. The number is the server's total, not the rows loaded so far, and it stays while Load more appends rows. Since v3.0 the search applies to this view, so the line and the "Follow-up" count on the stage rail both follow the search and match the list. The date, work mode and interview filters do not apply to it (6.16). It does not explain the rule (the empty state does, once). The same sentence is announced once, politely, through the screen's existing status region when page 1 of the view first loads (Load more announces only "N more applications loaded").
This view uses no red or any error, warning or danger token, no urgency wording ("overdue", "urgent", "late", "behind"), no exclamation marks, no badges, no streaks and no new tokens.

### 6.5b Detail links (v3.0, replaces the ruled key-details rows of v2.9)
The key details of an application are the three fact tiles of the desktop panel and the ruled rows of the phone sheet (6.20): monthly gross salary, work mode and date applied. A fact whose value is missing (no salary, work mode "Not set", no date) is omitted, never shown as a zero or a dash.

Below the tiles are up to two Secondary buttons, "Open job posting" and "Company website". "Open job posting" (v2.9, label changed in v3.0 from the link "Open posting") opens the saved URL in a new tab (`target="_blank"`, `rel="noopener noreferrer"`), and its accessible name is "Open job posting, <Company>" so several links on a page stay distinguishable. It is shown only for an http(s) address and omitted when `job_url` is missing. "Company website" follows the same rules for the website. Neither is shown on list rows.

### 6.6 Interview entries
Interviews on the detail are rows in date order, past ones below the next-interview box (6.19) and separated by 1px `color-border-subtle` rules. Each row (v3.0, as drawn in round 11):
1. Line 1: date and time in PHT (Body at weight 600, for example `Oct 24, 2026, 2:00 PM PHT`) and, at the right, the symbols Edit (pencil) and Delete (bin).
2. Line 2: on the left the mode (On-site, Online, Async), a `·` and the interviewer name only when present (Caption, `color-text-secondary`), then the notes (Caption, `color-text-muted`) under them; on the right the outcome stamp (Pending, Good or Bad, always shown), 24 high and 80 wide for every outcome so the stamps line up.
3. A row whose interview is still ahead also shows the text action "Add to calendar" below it.

**Symbols** (Edit and Delete, on the application, on the next-interview box and on every interview row): outline pencil and bin icons, with a 44 x 44 hit area. Application symbols draw at 24px; the symbols on interview rows and on the next-interview box draw at 18px inside the same 44px area, which no longer sets the row height. Edit is neutral (`color-text-secondary`, hover bg `color-surface-subtle`). Delete uses `color-error-text` on the application symbols and on the next-interview box only; Delete on an interview row is neutral like Edit. Each has an accessible name and a `title`: "Edit application", "Delete application", "Edit interview, Oct 24, 2026, 2:00 PM PHT" and "Delete interview, Oct 24, 2026, 2:00 PM PHT" (on the next-interview box "Edit interview" and "Delete interview"). They replace the text actions "Edit" and "Delete" of v2.9. Delete still opens the confirmation of 8.6.

The icons for the interview mode of v2.9 (`apartment`, `videocam`, `schedule`, `person`) are not drawn in v3.0: the mode is its word. No "Upcoming" labels on these rows (the agenda's Upcoming tab of 8.8 is a tab, not a row label), no interview titles, no stage names. The word "Next" appears only in the heading of the next-interview box (6.19).

**Add to calendar (v2.4).** A row whose interview is still ahead (date and time at or after now) shows one more text action, "Add to calendar" (44px target; accessible name includes the company and the date, for example "Add to calendar, Pinagsama Tech, Oct 24, 2026, 2:00 PM PHT"). On the next-interview box it is a small Primary button (6.19). It downloads a one-time `.ics` file built in the browser (one event, start in UTC, end one hour later, no notes) and shows the success toast "Calendar file created." (not "downloaded": the page cannot know a file was saved; iOS Safari opens a preview instead). Past interviews have no such action. Under the interview section, when any row has the action, one more text action "How to add this to your calendar" opens the dialog of 6.8c.

### 6.5c Day group header (v2.4)
The agenda (8.8) groups interviews by Philippine calendar day. Each group is a section with a heading (h2, Body Medium 16 / 500, `color-text-secondary`, for example `Tuesday, Nov 10, 2026`) 8px above its own ledger sheet (6.5), with 24px between groups. No fill, no rule, no uppercase, no counts. A row whose date cannot be read goes in a last group headed "Date unavailable". The group day is the PHT day, so 11:30 PM PHT and 12:30 AM PHT the next day are two groups.

### 6.7 Navigation
- **Top app bar**: height 56, padding 0 16, bg `color-bar-bg`, text and icons `color-bar-text`, no border. Main screens show the logo mark and the wordmark "Talaan", together one link to `/applications` (stage reset to All) with the accessible name "Talaan, go to applications", a 44px-tall hit area and the global focus ring. The logo and wordmark in the 240px side navigation are the same link. The ink band on the login screen is not a link. Inner screens show a back arrow, the screen title (Bar Title) and, where needed, text buttons "Edit" and "Delete" on the right (the live application detail until stage 5; the v3.0 detail uses the symbols of 6.6). No bell, no avatar, no user icon, no kebab menu, and no decorative page title such as "Ledger". Titles are sentence case. On the Applications screen on phones (v3.0) the bar is 48 high and stays at the top when the page scrolls (round 3: the thumb bar of 6.23 below it, the Talaan logo kept in the top bar).
- **Bottom navigation (under 1024, v3.0; was under 768)**: height 64, bg `color-surface-card`, top border 1px `color-border-subtle`, four items: `Applications`, `Interviews`, `Inbox`, `Account`. Admin (8.9) is not a navigation item: it is reached only by the Account link (8.7). Active: icon and label `color-primary` on a `color-primary-tint` highlight with radius `radius-sm` (8, 5.2). Inactive: `color-text-secondary`.
- **Inbox badge** (2026-12-04; one of two badge-like counts in the app, the other is the thumb bar's filter count, 6.23): the number of pending suggestions, Caption Bold with tabular numbers, in a flat rectangle (`radius-xs`, height 20, min width 20), `color-primary` with `color-text-inverse` text (on the 240px ink side nav, `color-bar-text` with `color-bar-bg` text). Hidden while the count is 0 or unknown; above 99 it reads `99+`. Under 1280 it sits on the icon's top-right corner; from 1280 it follows the label. The link's accessible name carries the number (`Inbox, 5 to review`); the badge itself is hidden from assistive technology.
- **Floating add button** (v3.0: on the Applications screen the thumb bar's Add button, 6.23, replaces it once built; it stays on the live screen until then): 56 x 56, `radius-fab`, bg `color-primary`, outline plus icon (`color-text-inverse`), shadow token, 16px from the right edge and 16px above the bottom nav. Accessible label "Add application". The list has bottom padding of at least 88px so the button never covers a row.

### 6.8 Bottom sheet and dialog
Scrim `color-overlay`. Mobile sheet radius `radius-sheet` on the top corners; desktop dialog radius `radius-sheet`, centered, max width 440. bg `color-surface-card`, padding 24 20 32, shadow token. Contents: icon badge (40px square, radius `radius-sm`, bg `color-error-bg`), title (Section Title), message (Caption, `color-text-muted`), then full-width buttons: Destructive (48) above Secondary "Cancel" (48). Focus is trapped inside; Escape closes.

### 6.8b Inline status control (v3.0, replaces the status change dialog of v2.9)
The status is changed in the detail itself, with no dialog and no "Change status" button. The control is specified in 6.21. The rules of the dialog that still hold:
- Nothing is sent until Save. Choosing the current status again, or pressing Cancel, sends nothing and shows no toast.
- While the request runs the control and Save are disabled, and a second activation sends nothing.
- Success: the detail shows the new status and any date the server filled in at once, and the toast "Status updated." appears. The request sends the status only, never a date.
- Failure: the unsaved choice stays, with an error toast. A 404 shows "Application not found."

### 6.8c Calendar import dialog (v2.4)
The standard dialog of 6.8 (bottom sheet on mobile, centered dialog from 768, scrolls inside when long), opened by "How to add this to your calendar" (agenda header, and once under the interview section on the detail). No icon badge. Title "How to add this to your calendar" (Section Title) takes initial focus, so a long body opens at the top. Body (Body, `color-text-primary`): first one line saying the file is a one-time copy (if an interview changes in Talaan, download a new file and delete the old event in the calendar first), then one block per calendar app: a Body Medium heading (h3) and a short ordered list of steps in plain words (Google Calendar, Apple Calendar on a Mac, Outlook on the web, Outlook for Windows (classic)). Only steps checked against the vendor's help page are listed. One Secondary "Close" (48) at the bottom. Focus is trapped; Escape and Close return focus to the trigger. No emoji, no exclamation marks.

### 6.9 Toast
Height 48, padding 12 x 16, radius `radius-sm`, shadow token. Success: `color-success-bg` / `color-success-border` / `color-success-text`. Error: `color-error-bg` / `color-error-border` / `color-error-text`. Success toasts auto-dismiss after 4 seconds, and the timer pauses while the toast is hovered with a mouse or focused (a touch tap does not pause it); errors stay until dismissed. Every toast has a 44px "Dismiss" button. Toasts appear bottom center, 16px from the edge plus the safe area, above the bottom navigation on mobile. Caps are per kind: at most 3 successes and 3 errors are visible, and a fourth drops the oldest toast of its own kind. Success toasts are announced politely and errors assertively. **Inside a dialog.** A modal dialog makes the rest of the page inert, so while one is open the toasts show inside it, in a second pair of live regions (alert and status) that exists from the moment the dialog opens, before any message, and go back to the page when it closes. With two dialogs open the newest gets them. Every error goes there, including one already on the page when the dialog opens; a success already on the page stays on the page, with its timer running, because moving it would restart the 4 seconds and then shift the dialog's buttons when it vanished. A success raised after the dialog opened shows in the dialog. The stack sits at the end of the dialog's content, in the flow and `position: sticky; bottom: 0`, 16px below the last control and the full width of the dialog's content box; the strip around the toasts lets taps through. It is in view when a long dialog scrolls, and never covers Cancel or the confirm button on a phone (where the dialog is a bottom sheet) once the dialog is scrolled to its end. The dialog grows by the toast's height, so its buttons move down. When a toast arrives after the dialog opened, the dialog scrolls to its end; while toasts show it also keeps `scroll-padding-bottom` equal to the toast stack's height plus its own bottom padding, so moving focus to a control scrolls it clear of the toasts. A toast already showing when the dialog opens does not scroll it, so a long dialog still opens at its title. An error identical to one showing replaces it (a new element, so it is announced again) instead of stacking, on the page and in a dialog; successes still stack. Same look and Dismiss as on the page. Dismissing a toast with the keyboard or the mouse moves focus to the next toast's Dismiss button, else to the last control focused before focus entered the toasts, else, only when there was no such control and in a dialog (focus was on `<body>`, as after a failed delete), to the dialog's title. If that control is disabled or gone at that moment, focus can fall to `<body>` (ROADMAP backlog).

### 6.10 Banner (inline)
Radius `radius-sm`, padding 16, 1px border. Error banner uses the three error tokens, a leading outline icon, a one-line title (Body 16 at weight 600) and one line of text.

### 6.11 Empty state
Centered, padding 48 24, 48px outline icon (Material Symbol "description") in `color-text-muted`, title Section Title, one plain sentence in Caption `color-text-muted` (no exclamation marks), one standard 48px primary Button. Example: "No applications yet. Add the first job you applied to." with a button "Add application".

**Follow-up empty state (v2.6)**: title "Nothing to follow up on right now.", one plain Caption sentence "Applications at Applied with no activity for 7 days or more, and no interview ahead, show here.", and a secondary 48px button "Show all" (back to All, like the status empty state). No exclamation mark, no praise.

### 6.12 Loading skeleton
Rows keep their ledger sheet and rules; each row shows three bars. Base `color-border-subtle`, highlight `color-surface-subtle`. Gentle opacity pulse 0.6 to 1.0 over 1.8s. Radius `radius-xs` (2, v3.0; was 4, so the bars do not turn into pills at radius 8).

**Slow start note (v2.3).** The free-tier API can take a minute to wake. When a login or sign-up request, or the first list or detail load, is still pending after 3 seconds, one Caption line in `color-text-muted` appears: "Starting up. This can take up to a minute the first time." It sits in a polite live region (present from the start, so the text is announced when it appears) and is removed when the request settles, whether it succeeds or fails. Nothing is shown before 3 seconds.

### 6.13 Month grid (v2.5)
The month view of the Interviews screen (8.8). Existing tokens only: no dots, no counts as badges, no pills, no new colors.
- **Month header**: h2 with the month and year (`November 2026`, Section Title) at the left; at the right the icon buttons "Previous month" and "Next month" (chevrons, 44 x 44, accessible names exactly those) and the text action "Today" (`TextAction`, 44px). At 1900-01 and 2200-12 the matching button is `aria-disabled` (not `disabled`, so a focused button keeps focus) in `color-text-muted`.
- **Grid**: one sheet in the style of 6.5 (bg `color-surface-card`, 1px `color-border-subtle`, radius `radius-sheet`, no shadow) holding a header row of seven weekday names (Caption, `color-text-secondary`; `Sun Mon Tue Wed Thu Fri Sat`, Sunday first, each with its full name for assistive tech) and 4, 5 or 6 week rows. Cells are separated by 1px `color-border-subtle` rules. Every cell is one button, at least 44px tall and as wide as its column (about 53px at 390). It shows the day number (Body, tabular numbers: weight 400 for a day without interviews, 600 for a day with interviews and for the selected day). Days of the neighbouring months are shown with `color-text-muted` numbers (`color-text-secondary` on a tinted day, because muted text is only for page and card surfaces) and stay interactive; choosing one moves the view to its month.
- **Day with interviews**: a 600-weight number (a day without interviews is 400) and the fill `color-primary-tint`. The weight is the cue that does not depend on color: the tint alone is only 1.20:1 against the cell in light and 1.16:1 in dark, far under 3:1, so it only reinforces. There is no dot and no count.
- **Today** (the Philippine day): a 1px `color-primary` border inside the cell. A border, not an outline, so it never competes with the focus ring.
- **Selected day**: fill `color-primary` with `color-text-inverse` text (the pair of the selected segment in 6.3). It also carries `aria-selected`, and the heading under the grid names the date, so selection is never color alone. The selected day's number is 600 whether or not it has interviews (from 1280 the entries and the button name still tell them apart).
- **Focus**: the global 2px `color-focus-ring` with 2px offset, drawn inside the sheet for the cells (negative offset) so a neighbour does not clip it.
- **Entries from 1280**: a cell with interviews also shows up to two entries in time order, each as two lines (Caption): the time (`2:00 PM`, tabular numbers, never cut) and below it the company, which has the full cell width and is truncated with an ellipsis. Then `+N more` (Caption, `color-text-secondary`) when more than two. Cells are at least 144px tall from 1280 (two entries and `+N more` fit; a one-line `time · company` format left only 3 to 5 letters of the company in about 117px). At 1280x800 the selected-day heading starts about 190px below the fold, one short scroll. Under 1280 a cell shows only the number and the tint. The entries are `aria-hidden`; the button name carries the count.
- **Selected day list**: under the grid an h3 with the full date (`Tuesday, Nov 10, 2026`, Body Medium, `color-text-secondary`, like 6.5c) and the same rows as the agenda (8.8) in one ledger sheet, oldest first, with "Add to calendar" on rows that are still ahead. A day with none shows "No interviews on this day." (Caption, `color-text-muted`). A month with none needs no state of its own: the grid is the state.
- **States**: while the first request runs the grid is shown without markers (`aria-busy`), the list area holds the loading skeleton (6.12) and the slow-start note (6.12) appears on the first load only; on failure with nothing cached the grid stays and the error banner "Couldn't load interviews." with Retry (6.10) sits under it; when cached data is shown and the refresh fails the banner reads "Couldn't refresh the interviews. Showing the last loaded rows."; when the server cut the month at 200 rows a banner says "Showing the first 200 interviews. Some are not shown." (the error banner style, because rows are missing from the view). The grid is never removed while loading, so the focused day keeps focus.
- **Keyboard** (the date-grid pattern): one tab stop, on the selected day (or on the day the arrows last moved to while focus is inside the grid). Arrow keys move one day or one week; Home and End go to the start and end of the week; PageUp and PageDown change the month and keep the day of the month (clamped to the shorter month); Enter and Space select the focused day. Moving past the visible grid changes the month. Focus stays on the day it lands on and never drops to the page.

### 6.14 Invite ledger and new-code row (v2.8)
The admin screen (8.9). Existing tokens and components only: `LedgerSheet` (6.5), `StatusStamp` (6.4), `TextAction`, Secondary `Button` and the dialog of 6.8.
- **Invite row**: one ledger row (padding 16). Line 1: the note in Row Title (long text and emoji wrap, typed line breaks kept; "No note" in `color-text-muted` when empty) with the invite stamp (3.2) at the right. Line 2 (Caption, `color-text-muted`): `Created Nov 21, 2026 · Expires Dec 5, 2026`, or `Expired` with the date for an expired invite. Line 3, used invites only (Caption, `color-text-muted`): `Used on Nov 22, 2026 by Ana Cruz`, or `by (deleted)` when the account no longer exists. Dates are Philippine days (9). A row never shows a code, a hash or an email.
- **Revoke**: unused invites only. A `TextAction` "Revoke" (danger tone, 44px tall) below the lines. Its accessible name is "Revoke invite, <note>" or "Revoke invite <id>" when there is no note, so a list of identical "Revoke" buttons is still distinguishable.
- **Revoke dialog**: the dialog of 6.8. Title "Revoke this invite?", message "The code for <note, or invite <id>> will stop working. This cannot be undone.", Destructive "Revoke invite" above Secondary "Cancel". While the request runs both buttons and Escape are disabled.
- **New code row**: after a successful create, a section with h2 "New code, shown once" holds a one-row ledger sheet. The code is in Row Title text, not monospace, on one line, and selects with a single tap (`select-all`). Under it the Caption line "This code cannot be shown again." in `color-text-muted`, then a Secondary "Copy code" button. Copy success shows the toast "Code copied."; when the clipboard is missing or refuses, the error toast "Couldn't copy the code. Select it and copy it yourself." and the code stays on screen. Focus moves to "Copy code" when the row appears.
- **Announcement**: a polite live region that is always mounted says "Code created. It is shown once, below the form." The code is never inside a live region, so it is read aloud only when the user moves to it.
- **Lifetime**: the code exists only in the screen's state. It disappears when the next create starts, on reload and on navigation. It is never in storage, the URL or a cache.

### 6.15 Stage rail and stage sheet (v3.0)
The stage is chosen on the rail (1024 and up) or in the stage sheet (under 1024). Exactly one stage is chosen at a time. Existing tokens only.
- **Rail**: a panel (5.3) in the first pane, 200 wide (180 from 1024 to 1279), padding 10 (8 from 1024 to 1279). At the top a Primary "Add application" button, full width, 10 above the stages. Then the group "Stage" (`role="group"`): All, Saved, Applied, Screening, Interviewing, Offered and Follow-up, then a native disclosure "Closed" (summary 44 high, weight 600, `color-text-secondary`, a 1px `color-border-subtle` rule above it and 6 of space, a triangle that points right when closed and down when open) holding Accepted, Rejected, Withdrawn and Ghosted. "Closed" opens by itself when one of its stages is chosen. The filters (6.16) follow under the stages.
- **Stage button**: at least 44 high, padding 0 12, radius `radius-sm`, the label at the left and the count at the right (Caption weight 500, `color-text-muted`, tabular numbers). Chosen: bg `color-primary-tint`, text and count `color-primary`, label weight 600, `aria-pressed="true"`. The "Closed" summary shows the sum of its four counts.
- **Counts**: a stage's count is the number of applications it lists under the date, work mode and interview filters and the search, ignoring the stage itself, so each number is what a tap would show; "All" is the sum of the stages. "Follow-up" is the count of its own list, which follows the search only (6.5d). The counts are refetched after a status change, create, delete or import.
- **Stage sheet** (phones and 768 to 1023): a native modal dialog, a bottom sheet (6.8) opened by the stage button of the thumb bar (6.23), at most 560 wide and 85% of the screen high, padding 16 16 24, radius `radius-sheet` on the top corners, scrolling inside when long. Its heading "Show" (h2) takes initial focus; "Clear all" (6.16) sits at the right of the heading while any chip exists (a stage, search or filter chip). Below it the stages in a two-column grid with no folding (All, Saved, Applied, Screening, Interviewing, Offered, Follow-up, then the four closed stages), each button at least 44 high with a 1px `color-border-subtle` border, radius `radius-sm`, label and count as on the rail. Then the filters of 6.16, the sort and the view toggle of 6.17 at full width, and a sticky footer with a Primary full-width button "Show N applications" ("Show 1 application"), which closes the sheet; N is the number of applications the list would show.

### 6.16 Filters, chips and the Follow-up note (v3.0)
- **Filters**: under the stages on the rail, after a 1px `color-border-subtle` rule, the heading "Filters" (Caption Bold, `color-text-secondary`) and three full-width buttons 6 apart: "Date applied", "Work mode" and "Has interview". Each is at least 44 high, padding 0 12, 1px `color-border-input`, radius `radius-sm`, Body Medium. "Date applied" and "Work mode" end in a chevron and open inline under their button; "Has interview" is a toggle with `aria-pressed` that shows a check mark when on. A set filter has bg `color-primary-tint`, text and border `color-primary`.
  - **Date applied**: two native date inputs, From and To (44 high, radius `radius-sm`, label Caption `color-text-secondary`), stacked on the rail and side by side in the sheet. The range is inclusive, and when either end is set an application with no date applied is left out.
  - **Work mode**: four checkboxes, On-site, Hybrid, Remote and Not set (rows at least 44 high, a 20px box in `color-primary`). Several can be on at once; "Not set" matches an application with no work mode.
  - **Has interview**: at least one interview, past or ahead.
  - One of the two openers is open at a time. Escape closes it and returns focus to its button, and a click anywhere else closes it without moving focus. In the sheet, Date applied and Work mode are always open under their own headings (h3), followed by the Has interview toggle.
- **Chips**: one chip per filter that is set, in a group named "Active filters", below the filters on the rail and above the list on phones: "Status: Applied" (not for All), "Search: <text>", "Applied: Sep 1 to Oct 28" ("From Sep 1" or "Until Oct 28" with one end), "Work mode: Remote, Hybrid" and "Has interview". A chip is at least 44 high, padding 0 12, radius `radius-sm`, bg `color-primary-tint`, text `color-primary`, Caption Bold, with a "×" at its right; it is one button that removes that filter, named "Remove filter, <the chip's text>". After the chips a text action "Clear all" (44px) clears the stage (back to All), the search and every filter in one step. There are no chips in the Follow-up view.
- **Follow-up note**: in the Follow-up view the three filters and the chips are hidden. While a date, work mode or interview filter is set, one Caption line in `color-text-secondary` takes their place, "Filters don't apply to Follow-up." ("Follow-up" never breaks across two lines). The search still applies to Follow-up; "filters" here means date applied, work mode and has interview. The same note is shown in the sheet.
- **No match**: when the filters or the search leave nothing, the list panel shows the empty state of 6.11 with the title "No applications match these filters." and a Secondary "Clear all". With only a stage chosen the title is "No applications with this status." and the button "Show all".

### 6.17 Search, sort and view toggle (v3.0)
- **Header (1024 and up)**: above the panes one row (it wraps when narrow): h1 "Applications" (Page Title) at the left, then the search field, the sort select and the view toggle at the right. On phones the search field is in the thumb bar (6.23) and the sort and the toggle are in the stage sheet (6.15).
- **Search**: `type="search"`, 48 high, 300 wide (260 from 1024 to 1279), padding 0 14, radius `radius-sm`, 1px `color-border-input`, text 16 weight 500, accessible name "Search by job or company", placeholder "Search job or company" ("Search" in the thumb bar). The server matches the job title or the company, case ignored (built in stage 5).
- **Sort**: one native select, accessible name "Sort by", 48 high, at least 190 wide, same border and radius as the search, with exactly eight choices in this order: Newest applied, Oldest applied, Recently updated, Least recently updated, Company A to Z, Company Z to A, Status order, Status reversed. Default Newest applied. "Status order" is the order of the nine statuses in 3.2. It replaces the "Sort by" select and its direction button, and it is hidden in the Follow-up view.
- **View toggle**: a group named "View" with two buttons, "Cards" and "Register" (`aria-pressed`). Outer height 48, padding 1, bg `color-surface-card`, 1px `color-border-input`, radius `radius-sm`; each button at least 44 high, padding 0 14, Body Medium, radius `radius-inner`; the chosen one has bg `color-primary-tint` and text `color-primary`, with no shadow. The choice is remembered in the browser's `localStorage` as a display preference only (the rule against storing user data in web storage is unchanged). It sits in the header on desktop and in the sheet on phones, where its buttons share the full width.

### 6.18 Card row, register and month headings (v3.0)
Both views are one panel (5.3) holding rows separated by 1px `color-border-subtle` rules.
- **Card row** (the Cards view; the layout approved in round 12 with the age on the right): one button for the whole row, at least 64 high, padding 10 14, a 12 gap. At the left the job title (Row Title weight, at most two lines, then an ellipsis) and the company under it (Caption, `color-text-secondary`, one line, ellipsis). At the right, aligned to the right with a 2 gap, the status stamp (6.4, here 104 wide and 24 high, label centered, padding 0 8, so the stamps line up) and under it the age in Caption `color-text-muted`: "N days ago" under 14 days, "N weeks ago" from 14 days, "on Aug 30, 2026" from 60 days, and "Not applied yet" when there is no date applied. In the Follow-up view the idle text replaces the age, in the same Caption, `color-text-muted`, tabular numbers, no color change. The idle text is `Applied 12 days ago` or `Last interview 9 days ago` (`Applied 1 day ago` for one day); the card row leaves out the leading "Applied" (`12 days ago`, `Last interview 9 days ago`), and the Register shows it in full. No company initials and no other text. The chosen row (desktop, Cards view) has bg `color-primary-tint` and `aria-current`; focus draws inside the row (offset -2).
- **Register** (the Register view; from 1024 a table-like panel): a heading row (hidden from assistive technology, 44 high, Caption Bold `color-text-secondary`, 1px rule under it) with Job and company, Status, Work mode, Monthly salary (right aligned) and Date applied (right aligned). Rows are buttons at least 56 high, padding 8 16, in a grid: from 1280 the columns are flexible, 120, 80, 150 and 132 wide with a 16 gap; from 1024 to 1279 flexible, 104, 84, 124 and 132 wide with an 8 gap. Cells: the job title (weight 600) over the company (Caption), each on one line with an ellipsis; the stamp (104 x 24, centered); the work mode (Caption, empty when Not set); the salary (Caption Bold, `₱85,000 / month`); the date (Caption, `color-text-muted`, `Oct 14, 2026`, or "Not applied yet"; in Follow-up the idle text). Hover bg `color-surface-subtle`; the chosen row bg `color-primary-tint` with `aria-current`. Under 1024 the Register is the same two columns as the card row (job and company, stamp at the right), and in Follow-up the idle text sits under the company.
- **Month headings**: while the sort is Newest applied or Oldest applied (and not in Follow-up) the rows are grouped by the month of the date applied: an h3 such as "October 2026" (Caption Bold, `color-text-secondary`, padding 12 14 4; 12 16 4 in the Register) before each group, with a 1px rule above it when it follows rows. Applications with no date applied come last, under "Not applied yet", in both directions. With any other sort there are no headings. A heading is added where the month changes, including after Load more.

### 6.19 Next-interview box (v3.0)
At the top of the desktop detail (6.20), shown only when an interview is ahead (the earliest one at or after now). bg `color-primary-tint`, radius `radius-sheet`, padding 10 16 16, 4 between lines, no border and no shadow.
1. A 24 high line: at the left the Caption Bold text "Next interview · In 5 days"; at the right the symbols Edit and Delete (6.6, 18px drawing in 44px areas).
2. The date and time in PHT in the Next interview level of section 4 (20 / 28, 600).
3. A line with, at the left, the mode and the interviewer (Caption) and the notes under them, and at the right a small Primary button "Add to calendar" (44 high, padding 0 14, text 14).
With no interview ahead the box is not drawn. The interviews section then lists the past ones, with "No past interviews." (Caption, `color-text-muted`) when the box is shown but there are none, and "No interviews yet." when there are none at all.

### 6.20 Application detail: desktop panel and phone sheet (v3.0)
- **Desktop panel** (1024 and up): a panel (5.3) in the last pane, sticky 24 from the top, padding 24 (16 from 1024 to 1279), blocks 14 apart. In order: the header (h1 job title in Page Title, the company under it in Body, and at the right the symbols Edit and Delete of the application, 6.6, 24px drawing in 44px areas); the inline status control (6.21); the next-interview box (6.19); the **fact tiles**; the links of 6.5b; the notes (h3 "Notes" and the text, only when there are notes); the interviews section (h3 "Interviews", the text action "Add interview" at the right, then the interview rows of 6.6). There is no company initials tile.
- **Fact tiles**: salary, work mode and date applied share one row. Each tile has a 1px `color-border-subtle` border, radius `radius-sm`, padding 8 10, a Caption label ("Monthly gross", "Work mode", "Applied", `color-text-secondary`) over the value at weight 600 (`₱85,000`, without "/ month", tabular numbers), and does not wrap its text. A missing fact has no tile. In the docked Register panel (6.22) the tiles may wrap onto more rows.
- **Cards view**: the panel always shows one application, by default the first row of the list. When the shown application leaves the filtered list (for example after a stage or filter change), the panel shows the first row of the list instead; with an empty list the panel is not drawn.
- **Phone sheet** (under 1024): tapping a row opens the detail as a modal bottom sheet (6.8: at most 560 wide, 85% of the screen high, padding 16 16 24, radius `radius-sheet` on the top corners, scrolls inside), with a full-width Secondary "Close" at the bottom. Escape and Close drop an unsaved status change. In order: h1 job title and the company; a summary line (Body weight 600, salary and work mode separated by `·`, a missing part omitted); the inline status control (6.21, with swipe); the **detail tabs**; and the content of the chosen tab.
- **Detail tabs**: a group named "Section" with three buttons, Overview, Interviews and Notes (`aria-pressed`), sharing the full width, each at least 48 high, weight 500 and `color-text-secondary`, with a 3px transparent line under it; the chosen tab has `color-primary` text, weight 600 and a 3px `color-primary` line, and the whole group has a 1px `color-border-subtle` rule under it.
  - **Overview**: ruled rows (the key details of v2.9, label in Caption `color-text-secondary` at the left, value at weight 600 at the right, 1px rules, padding 10 0) for salary, work mode and date applied, a missing one omitted; the links of 6.5b; then, under a 1px rule, a Secondary "Edit application" and a "Delete" button in the `color-error-text` color, replacing the symbols of the desktop panel.
  - **Interviews**: the heading with "Add interview" and the interview rows of 6.6 (the next interview is a row with "Add to calendar", with no box), or "No interviews yet.".
  - **Notes**: the notes text, or "No notes yet." in `color-text-muted`, and a Secondary "Edit notes".

### 6.21 Inline status control (v3.0)
Replaces the status change dialog (6.8b). It sits in the detail panel and in the phone sheet, with no border, fill or box around it.
- **Label and actions**: the label "Status" (Caption weight 500, `color-text-secondary`, tied to the select) at the left of a 32 high line. At the right, only while a change is waiting, "Cancel" (underlined text, 14, weight 600, 44px target) and "Save" (Primary, at least 44 high and 56 wide, radius `radius-sm`, 14, weight 600). They sit in a polite status region.
- **Choosing**: a row with the status select (44 high, bg `color-surface-card`, 1px `color-border-input`, radius `radius-sm`, text 16, a vertical divider and a chevron on the right, the name of the status) taking the free width, then two 44 x 44 arrow buttons with no border, radius `radius-sm`, in `color-text-secondary` (hover bg `color-surface-card`): "Back to <stage>" and "Forward to <stage>" (their `title` is the stage). The select lists the nine statuses in 3.2 order; the arrows step along the line Saved, Applied, Screening, Interviewing, Offered, Accepted. An arrow stops at the end of the line and is disabled (opacity 0.3, no hover) there: Saved has no Back arrow and Accepted has no Forward arrow, but Accepted keeps its Back arrow enabled (to Offered). Only Rejected, Withdrawn and Ghosted disable both arrows. On phones a touch swipe of 50px or more across the control (not on the arrows or the actions) does the same: right moves forward, left moves back, vertical scrolling stays free, the ends stop it.
- **After Save**: focus goes to the status select.
- **Nothing is sent until Save.** Choosing, an arrow or a swipe changes only the shown status and the line; Cancel restores the saved status. Closing the sheet or the docked panel, or choosing another row, drops an unsaved change (the status control does not save on its own).
- **Progress line**: under the row, `aria-hidden`: six segments (Saved to Accepted), 5 high, 3 apart, radius `radius-xs` (2). Segments up to the current stage are filled with the stage's color (the text color of 3.2; Rejected uses `color-destructive`), the rest are `color-border-subtle`. The filled segments fade in: from the first, opacity 0.25, 0.4, 0.55, 0.7 and 0.85, and the current stage's segment is always 1. For Rejected, Withdrawn and Ghosted the line is one solid bar, 6 high, radius `radius-xs` (2), in the stage's color. The name of the status is always in the select, so color never carries the meaning alone.
- Server rules: 6.8b.

### 6.22 Docked Register panel (v3.0)
Approved 2026-12-26 (`round13/f.html?view=register`): "Docked panel. Closing it or clicking another row drops an unsaved status change. Clicking outside doesn't close it." The overlay version (`&p=over`) was rejected. Desktop only (1024 and up); on phones the Register rows open the bottom sheet of 6.20.
- **Closed**: in the Register view nothing is open until a row is picked; the register fills the space beside the rail.
- **Open**: choosing a row docks a panel (5.3, with the detail of 6.20 inside) on the right of the register, which narrows. Grid columns: from 1280 the rail 200, the register flexible, the panel 380; from 1024 to 1279 the rail 180, the register flexible, the panel 340; 12 between panes. The panel is sticky 24 from the top, at most the screen height minus 48, scrolls inside, padding 16 24 24. At its top, at the right, a Secondary "Close" button (at least 44 x 44, padding 0 14). The chosen row has bg `color-primary-tint` and `aria-current`.
- **Columns drop as the register narrows**, by the width of the register itself (not the screen): at 760px and under, Work mode goes; at 640 and under, Monthly salary goes too; at 460 and under, Date applied goes too, leaving Job and company and Status. In the Follow-up view the idle text then sits under the company name, so it is never hidden. These drops apply only while the panel is open. Whenever columns drop, the grid is Job and company (flexible), Status 104, Work mode 84 (while shown), Monthly salary 124 and Date applied 132 as they remain, at every screen width (the 16 or 8 gap stays), instead of the wider widths of 6.18.
- **Closing**: the Close button and Escape close the panel. Escape does nothing while an opener of 6.16 or a dialog is open. Escape in a search field that has text only clears the field and leaves the panel open. Clicking outside the panel does not close it. Closing and clicking another row both drop an unsaved status change (6.21). Closing returns focus to the row that was open.
- **Focus**: the first time a row is chosen, focus moves to the panel's h1; choosing another row while it is open keeps focus on that row, and the panel shows that application. Switching to Cards closes the panel. A width under 1024 only hides it, and it returns when the window widens again.
- The panel's accessible name is "Application detail".

### 6.23 Thumb bar (v3.0)
The Applications screen on phones (under 1024). Fixed above the bottom navigation (64 from the bottom), full width, padding 8 10, 8 between items, bg `color-surface-card`, 1px `color-border-subtle` rule on top. Three items, each at least 48 high:
1. The stage button (Secondary, label the chosen stage, for example "All" or "Interviewing"): opens the stage sheet (6.15). When other filters are set (not in Follow-up) a flat rectangle at its right shows how many (radius `radius-xs`, at least 20 x 20, Caption, `color-text-inverse` on `color-primary`, named "N more filters").
2. The search field of 6.17 with the placeholder "Search", taking the free width.
3. A Primary button with the plus icon, named "Add application".
It replaces the floating add button. The list leaves 160px of padding at the bottom so the bar never covers a row, and a toast sits above the bar. The page gutter on this screen is 10.

---

## 7. Layout and Responsive Behavior

| Breakpoint | Width | Layout |
|---|---|---|
| Phone | under 768 | Single column, 16px gutter, bottom navigation. The Applications screen has the thumb bar (6.23), a 10px gutter, and opens the detail as a bottom sheet |
| Phone layout, wide | 768 to 1023 | The phone layout (v3.0; was the tablet layout): single column centered, max content width 640, bottom navigation on every screen (the 88px rail no longer shows here), the thumb bar and sheets on Applications |
| Narrow desktop | 1024 to 1279 | Left side navigation rail (88px, icons with labels beneath). The Applications screen is three panes: the stage rail (180), the list (300) and the detail (the rest). The Register view has the rail and the register, and the docked panel (340) on the right when a row is picked |
| Desktop | 1280 and up | Left side navigation (240px) with `Applications`, `Interviews`, `Inbox` and `Account`. The Applications screen is three panes: the stage rail (200), the list (360) and the detail (the rest). The Register view has the rail and the register, and the docked panel (380) on the right when a row is picked. Selecting a row fills the detail pane; there is no separate detail page |

- The Interviews agenda (8.8) is one centered column, max content width 640, at every width, with no detail pane. The Month view (6.13) keeps 640 under 1280 and widens to 960 from 1280 so each cell can carry two text lines; the screen header above it follows the same width. A row opens the application: from 1024 that is the three-pane Applications screen on that application, with `Applications` active in the navigation.
- The add and edit forms (application and interview) are full-screen routes inside the app shell at every width, not dialogs (corrected in v2.3; v2.2 described a centered dialog that was never built).
- Content max width on any screen is 1120, except the Applications screen from 1024 (v3.0), whose panes fill the width beside the navigation (page padding 24, and 20 on the left and right from 1024 to 1279).
- On the Applications screen from 1024 the primary "Add application" button is at the top of the stage rail (6.15), not in a list header; under 1024 it is the thumb bar's Add button (6.23).
- From 1024 there is no top bar (v3.0; was from 1280). The side navigation (240px from 1280, the 88px rail from 1024 to 1279) is solid `color-bar-bg` with the logo mark and wordmark at the top and four items (the active one on a `color-primary-tint` background: `Applications`, `Interviews`, `Inbox`, `Account`). The Applications header is the row of 6.17 above the panes; the detail panel's header shows the symbols Edit and Delete (6.6, 6.20). The selected row has a `color-primary-tint` fill with no accent stripe.

---

## 8. Screens (reference list)
1. **Sign up / Log in**: an ink-blue band at the top (`color-bar-bg`, about 200px tall) with the logo mark, the wordmark "Talaan" and one plain line, "Track every application in one place." Below it on paper, a two-option segmented control (Log in, Create account). Sign up fields: Invite code, Account name, Email, Password (with show/hide; helper under it (v2.7, reworded 2026-11-26 for admin-made reset links): "Talaan sends no email. If you forget your password, ask the person who invited you for a reset link."), plus the plain line "Access is by invitation for now." Log in fields: Email, Password.
   - Failed login message (one banner above the fields, not tied to a field): "Invalid email or password."
   - Failed sign up messages (amended in F4; the API tells the user which field to fix): invite code field "Invalid or expired invite code."; email field "Email already exists."; any password or format rule from the API on its own field. Too many attempts: banner "Too many attempts. Try again in about N minutes." Server or network trouble: banner "Talaan isn't responding right now. Try again in a moment."
   - Invite code field: hint "Paste the code you were given; dashes are optional", no spellcheck, capital letters on mobile keyboards.
   - Notices under the segmented control: "Your session expired. Log in again.", "Your account has been deleted." and, after a password reset (`/login?reset=1`, item 10), "Password changed. Log in with your new password." One shows at a time (deleted before reset before expired); sending the form or switching the segment clears it.
2. **Applications list** (v3.0, replaces the v2.9 list; built in stage 5): from 1024 a header row (h1 "Applications", search, sort, Cards and Register toggle, 6.17) above three panes: the stage rail with its filters and chips (6.15, 6.16), the list panel (6.18) and the detail panel (6.20). The Register view has two panes and the docked panel (6.22). Under 1024 a 48px top bar with the logo, the list (cards or register rows), the thumb bar (6.23) and, from the stage button, the stage sheet (6.15); a row opens the detail sheet (6.20). Rows load 50 at a time per stage and filter; a secondary "Load more" button below the list panel appends the next 50 and disappears when every row is shown. The empty state (6.11) says "No applications yet." (no application at all), "No applications with this status." (a stage is chosen and has no rows) or "No applications match these filters." (6.16); the loading skeleton (6.12), the slow-start note and the error banner "Couldn't load applications." with Retry are kept. The "Follow-up" view (renamed from "Needs follow-up", v2.6) has the idle text on its rows (6.18), the count line (6.5d), the note of 6.16 and its own empty state (6.11); it pages 50 at a time like any other stage.
3. **Application detail** (v3.0; built in stage 5): from 1024 the right pane of the Applications screen, a panel (6.20) with the header and the symbols Edit and Delete, the inline status control (6.21), the next-interview box (6.19), the fact tiles, the links (6.5b), Notes, and the interviews with "Add interview" in their header (the empty state "No interviews yet." carries the same text action); under 1024 the bottom sheet with tabs (6.20). Delete opens the confirmation sheet (6). There is no "Change status" button and no status dialog. Until stage 5 the live screen keeps the v2.9 full page with a back arrow in the app bar, a "Change status" button and Edit and Delete as text buttons.
4. **Add / edit application form** (amended in F5): one shared form. Fields in order: Job title (required), Company (required), Status (select of all nine statuses, default Saved on create), Date applied (the browser's native date input; helper "Leave blank to use today's date." for every status except Saved, where it reads "Leave blank if you haven't applied."), Work mode (optional segmented control of Not set, On-site, Hybrid, Remote, with **Not set selected on create**; edit pre-selects the stored value, Not set for none), Monthly gross salary (PHP) with `₱` prefix, `/ month` suffix, `inputmode="numeric"`, digits only and helper "Enter the amount before tax", Company website, Job posting URL (v2.9; `type="url"`, placeholder "https://", helper "Paste the link to the job posting."), Notes. The contact email is not in the form. Buttons: Primary "Save application" (shows "Saving…" at the same width while the request runs) and a separate Secondary "Cancel".
   - Rules mirror the API: Job title and Company are trimmed, 1 to 200 characters; website is an http(s) address up to 2000 characters; the job posting URL follows the same rule, up to 2000 characters, with a plain http(s) address only (no username or password, no spaces or control characters); empty is allowed and means none; its two messages are exactly "Enter a full address starting with http:// or https://" and "Job posting URL must be 2,000 characters or fewer."; notes up to 5000; salary a whole number from 0 to 2,147,483,647 (empty sends nothing; a pasted "85,000" is accepted, "-5" and "1.5" are rejected). Lengths count code points, so emoji count once; the inputs' own `maxLength` is twice the limit as a typing cap only.
   - The form is deliberately stricter than the API about URLs: it rejects every JavaScript `\s` character (U+FEFF included) and any host `new URL` refuses (such as `|`, `^` or `%20`), which the API would accept. Such a value can still be sent to the API directly.
   - Duplicate note (v2.9): below the Job posting URL field, in the same wrapper, an always-mounted polite status region (`role="status"`, `aria-live="polite"`). When the app already has a saved application for the same posting, it shows a Caption line in `color-text-muted` (never an error colour): "You already saved this posting: " then a Primary link "<Job title>, <Company>" to that application, then a period. The link opens in a new tab so a filled-in form is never lost. The server decides what counts as the same posting (see docs/API.md, Job posting URL). The check runs on blur and 500 ms after the last keystroke, only when the value differs from the stored one and is a valid address, so opening an edit form and changing other fields asks nothing. It never blocks saving, is announced once per match, disappears as soon as the user types again, ignores the application being edited, and fails silently (no banner, no toast) on any error.
   - Messages: "Enter a job title.", "Enter a company name.", "Enter a whole number, 0 or more.", "Enter an amount up to 2,147,483,647.", "Enter a full address starting with http:// or https://", "Enter a complete date.", "Job title must be 200 characters or fewer." (same for Company), "Website must be 2,000 characters or fewer.", "Notes must be 5,000 characters or fewer." Errors sit under the field with `aria-invalid` and `aria-describedby`; a failed submit focuses the first invalid field (the work mode is never invalid in the form). The detail screen leaves the Work mode row out when it is Not set. Errors the API reports for a field land on that field; any other failure is a banner above the form ("Talaan isn't responding right now. Try again in a moment." for network, 5xx; the usual "Too many attempts..." for 429). Typed values are never cleared by a failed save.
   - Success: toast "Application saved.", then the app goes to the application's detail (replacing the form in history, keeping the list's `?status=`). Edit sends only the changed fields; with no changes there is no request and no toast.
   - Leaving: Cancel and the app-bar back arrow ask "Discard changes?" (Destructive "Discard" above Secondary "Keep editing", which has initial focus) only when the form has unsaved changes. A dirty form also asks the browser to confirm reload and tab close. Not intercepted (a known limit): the browser Back button and the side or bottom navigation links.
   - Unknown or other-user ids on the edit page show the same "Application not found." view as the detail.
5. **Add / edit interview form** (F6; a full-screen route at every width, not a dialog: `/applications/[id]/interviews/new` and `.../[interviewId]/edit`, inside the app shell; title "Add interview" or "Edit interview"): fields in this order: Date and time (Required; native `datetime-local`; label "Date and time (Philippine time)"; always read and shown as PHT whatever the browser zone is, no zone selector), Mode (segmented: On-site, Online, Async; Required, nothing preselected, error "Choose an interview mode."), Interviewer (Optional, up to 200 characters), Outcome (select: Pending, Good, Bad; default Pending), Notes (Optional, up to 5000). Messages: "Enter the date and time.", "Enter a complete date and time." (a half-typed value), "Enter a valid date and time.", "Enter a year between 1900 and 2200.". Past times are valid. Buttons: Primary "Save interview" (shows "Saving…" in the same width) and Secondary "Cancel". Same behaviors as item 4: inline errors, first invalid field focused, typed values kept on a failed save, "Discard changes?" only when dirty, beforeunload only while dirty, edit sends only changed fields (none = no request, no toast), success toast "Interview saved." then back to the application (replacing the form in history, keeping `?status=`). Saving an interview never changes the application's status. A 404 on save shows "Interview not found." (or "Application not found." when adding) with a link back. No application summary card, no round number.
6. **Delete confirmation**: a bottom sheet (mobile) or dialog (desktop) over the dimmed detail screen: 40px square icon badge with a trash outline icon on `color-error-bg`, title "Delete this application?", message "[Company], [Job title], and its interviews will be removed. This cannot be undone.", then Destructive "Delete application" above Secondary "Cancel". The interview delete uses the same dialog: title "Delete this interview?", message "The [Mode] interview on [date and time PHT] will be removed. This cannot be undone.", Destructive "Delete interview" above Secondary "Cancel". A 404 counts as already deleted; a failure keeps the dialog open with an error toast.
7. **Account**: app bar, then a sheet with two read-only rows (Account name, Email), the theme toggle, a secondary "Log out" button, and a "Delete account" section (short warning plus a Destructive "Delete account" button) below a hairline. Delete opens one dialog in two steps. Step 1, title "Delete your account?": the line "This permanently deletes:" and a plain list (your account, all applications, all interviews, all sign-in sessions), then "This cannot be undone."; Destructive "Continue" above Secondary "Cancel". Step 2, title "Type your email to confirm": a line naming the account email, a field for the typed email (compared trimmed, ignoring case), a Password field, Destructive "Delete my account permanently" (disabled until the email matches and the password is not empty) above Secondary "Cancel". Focus moves to the step title when the step changes. While the request runs both buttons and Escape are disabled. A wrong password shows "Incorrect password." on the password field and the dialog stays open. For an admin only (`is_admin` from `/me`), a Secondary "Admin" button-link to `/admin` sits in its own section above "Log out"; other users see nothing in its place.

8. **Interviews agenda** (v2.4; `/interviews`; the label of the third navigation destination, icon Material `event`, filled when active): the main-screen app bar, then h1 "Interviews" (Section Title) with the text action "How to add this to your calendar" (6.8c) at its right, then a segmented control (6.3, hidden label "View", options Agenda and Month; full width under 768, at most 320 from 768) kept in `?view=month` (Agenda is the default), then, in the Agenda view, a second segmented control (hidden label "Show", options Upcoming and Past, same widths) kept in `?when=past` (Upcoming is the default). Below it the interviews of all the user's applications grouped by Philippine day (6.5c), one ledger sheet per group. Upcoming lists the interviews at or after now, oldest first; Past the earlier ones, newest first. Each row is one link to that application's detail (the whole row, min 44px, padding 16): line 1 date and time in PHT (Row Title) with the outcome stamp at the right; line 2 job title (Body Medium); line 3 company (Caption, `color-text-secondary`); line 4 mode with its icon and the interviewer when present (Caption). Notes are not shown. On Upcoming rows "Add to calendar" (6.6) sits under the link, outside it. Interviews load 50 at a time with a secondary "Load more" button; "N more interviews loaded" is announced politely and focus moves to the first new row.
   - States: skeleton rows (6.12) with "Loading interviews" announced; the slow-start note (6.12) on the first load only; an error banner "Couldn't load interviews." with Retry (when cached rows are shown: "Couldn't refresh the interviews. Showing the last loaded rows."); empty "No upcoming interviews." or "No past interviews." with the line "Interviews are added from an application." and one Secondary "Go to applications" (no primary button, because an interview is added from an application).
   - The agenda has no status, no search and no counts. The Month view is the grid of 6.13 in `?view=month&month=YYYY-MM` with the selected day in `&day=YYYY-MM-DD`; a missing or invalid `month` becomes the current Philippine month and an invalid `day`, or one outside the visible grid, today when today is in the month and the 1st otherwise. Every change of view, month or day replaces the history entry, so Back leaves the screen instead of stepping through months. A month change is announced politely (`November 2026`). The Month view shows interviews only, no application dates, and cannot add or move an interview.

9. **Admin** (v2.8; `/admin`, inside the app shell; reached only by the Account link (7), not a navigation item): app bar title "Admin" with a back arrow to `/account` (from 1024 the bar is hidden and h1 "Admin" shows instead), then four sections in this order (the second only after a code is created).
   - **Create invite** (h2; a `noValidate` form): Note (optional text field; trimmed, at most 200 characters counted as code points: "Note must be 200 characters or fewer."), Expires in (select, "7 days", "14 days", "30 days", default 14), Your password (password field, required: "Enter your password."), and a Primary "Create code" ("Creating…" while the request runs; a double click sends one request). A wrong password shows "Incorrect password." on the password field; other server messages (the 50-invite limit, too many attempts, network or server trouble) show as an error banner above the fields. After any failure the password is cleared, the note is kept, and focus goes to the first invalid field, otherwise to the password field. After a success the form resets (note empty, 14 days, no password).
   - **New code, shown once** (h2; 6.14), only after a successful create.
   - **Reset a password** (h2; a `noValidate` form): Email (`type="email"`, no autocomplete, Required) and Your password (password field with show/hide, Required), then a Primary "Create reset link" ("Creating…" and disabled while the request runs; a double click sends one request; full width under 640). Empty fields: "Enter their email." and "Enter your password.", with focus on the first of them. There is no client-side email format check. Editing a field clears its own error.
     - Server errors: "No account with that email.", "You can't reset your own password here." and "Admin accounts are reset with the CLI." sit on Email; "Incorrect password." sits on Your password; format errors for either field sit on that field. Anything else is an error banner above the fields: "Too many attempts. Try again in about N minutes." (or "Too many attempts. Try again later."), "Talaan isn't responding right now. Try again in a moment.", "This request was blocked. Reload the page and try again." or "Something went wrong. Try again.". After a server failure the password is cleared, the email is kept, and focus goes to Email when it has the error, otherwise to Your password. The admin gate's 404 turns the whole screen into "Page not found.".
     - Success: both fields are cleared and, below the form, an h3 "Reset link, shown once" (Body Medium) heads a one-row ledger sheet: the link (`<site origin>/reset#<token>`, Body Medium, not monospace, wraps anywhere, `select-all`), the Caption line "Expires <date and time PHT>" (or "Expires date unavailable") in `color-text-muted`, and a Secondary "Copy link" button, which takes focus. "Reset link created. It is shown once, below the form." is announced politely. Copy success shows the toast "Link copied."; when the clipboard is missing or refuses, the error toast "Couldn't copy the link. Select it and copy it yourself." and the link stays on screen. The link lives only on this screen: leaving or reloading loses it, and the next submit that passes the empty-field check removes it.
     - Fields, buttons and the show/hide control are at least 44px.
   - **Invites** (h2): one ledger sheet of invite rows (6.14), newest first, every invite on one page (no paging). Revoke succeeds with the toast "Invite revoked." and the list is refetched (an invite that is already gone counts as revoked). If the invite was used in the meantime the dialog closes and the error toast says "This invite was used, so it cannot be revoked." Any other failure keeps the dialog open with an error toast.
   - **States**: while the first load runs only a neutral skeleton (label "Loading") and, after 3 seconds, the slow-start note (6.12) show, with no title and no form. Failure: the error banner "Couldn't load this page." with Retry. When a refresh fails with rows already shown: the banner "Couldn't refresh the invites. Showing the last loaded list." with Retry. Empty: "No invites yet." with the line "Codes you create show here." and no button.
   - **Not an admin**: the API answers 404 and the screen shows "Page not found." with no admin form, title or link. Known limit: that view is drawn by the client inside the app shell and the page itself returns 200, unlike an unknown top-level path, which is a real 404. The page title stays "Talaan", so the title gives nothing away.

10. **Reset password** (`/reset`; public, outside the app shell; page title "Reset password"): the skip link, a short ink-blue band with the wordmark (no tagline), then on paper a column of at most 440 with h1 "Reset password". The token comes from the URL fragment and is removed from the address bar as soon as it is read; pasting another link into the same tab reads the new one. The page is served with `Cache-Control: no-store` and `Referrer-Policy: no-referrer`.
    - Form (`noValidate`): New password and Confirm password (password fields with show/hide, Required, `autocomplete="new-password"`, no helper text), then a full-width Primary "Set new password" ("Setting password…" and disabled while the request runs and while the app moves on; one request per submit). Fields, buttons and the show/hide controls are at least 44px.
    - Messages: "Enter a new password.", "Confirm your new password.", "Passwords do not match.". The server's password rules show under New password. Other failures are an error banner above the fields: the "Too many attempts...", "Talaan isn't responding right now...", "This request was blocked..." messages of item 9, or "Something went wrong. Try again.". Typed values are kept, field errors stay until the next submit, and focus goes to the first invalid field.
    - Dead link, two cases, both with a centered text action "Back to log in" (44px) and no form. No token in the URL (a bare `/reset`, or a reload after the fragment was removed): the banner "Open your reset link again to set a new password. If it no longer works, ask for a new one.". The API rejects the link (400: invalid, expired or used): the banner "This reset link is invalid or has expired. Ask for a new one.".
    - Success: the app replaces this history entry with `/login?reset=1` (item 1). It does not log the user in.

---

## 9. Formatting and Localization
- **Currency**: `₱85,000 / month` (monthly gross, Philippine peso). A missing salary is omitted, never shown as ₱0.
- **Dates**: `Oct 14, 2026`. **Times**: 12-hour with `PHT`, for example `2:00 PM PHT`, always in Philippine time regardless of the device's time zone. A date without a time (such as date applied) is a calendar date and never shifts with the device's time zone.
- **Sample data**: only fictional Philippine companies: Pinagsama Tech, Bayanihan Digital, Kalayaan Logistics, Mayon Software Labs, Kape Digital, Haraya Solutions. Never real companies or real websites. Use `example.ph` for emails. The same application must use the same data on every screen.
- **Icons**: Material Symbols Outlined, 24px (20px inside fields), weight 400, never filled except the active nav icon.
- **Language**: English, plain and neutral.

---

## 10. Accessibility
- Text contrast at least 4.5:1, and 3:1 for input borders, icons and focus rings, in both themes.
- Every interactive element is keyboard reachable with a visible focus ring.
- Status is never conveyed by color alone.
- Respect `prefers-reduced-motion`: no skeleton pulse, no press scale or transitions longer than 100ms.
- The month grid (6.13) is a `grid` with `row`, `columnheader` and `gridcell` roles. Each day button is named with the weekday, date and count, for example `Tuesday, Nov 10, 2026, 2 interviews` or `no interviews`; the selected cell has `aria-selected` and today `aria-current="date"`. Tint, outline and bold carry no meaning that the names do not.
- Respect `prefers-color-scheme` by default, with a manual override in Account.
- Do not disable page zoom.
- Applications screen (v3.0): the stage buttons, "Has interview", the view toggle and the detail tabs use `aria-pressed`; the stage group is named "Stage", the chips group "Active filters" and each chip "Remove filter, <text>"; the search is named "Search by job or company" and the sort "Sort by"; the detail panel is named "Application detail". The count on a stage button is part of its text. The filter openers, the stage sheet, the detail sheet and the docked panel are reachable and usable by keyboard alone: Tab and Shift+Tab move through them, Enter and Space activate, and Escape closes the one that is open (an opener first, then the docked panel) and returns focus to the control that opened it, or to the row of the closed panel. The status control (6.21) is a native select plus two arrow buttons, Cancel and Save, all keyboard operable, and after Save focus goes to the status select; the swipe is an extra, never the only way. The progress line, the register's heading row and the decorative chevrons are hidden from assistive technology. Status is always the word, never the line's color alone.
- The month grid has no motion at all, so `prefers-reduced-motion` needs nothing special there; the skeleton rule above still applies to its list area.

---

## 11. Do's and Don'ts

### Do
- Show every status as a sentence-case text label inside a flat rectangular stamp.
- Keep lists as one ruled sheet (ledger sheet) or, on Applications, one panel with ruled rows, and vary layout between screens instead of repeating identical cards.
- Keep touch targets at least 44 x 44px and text at least 14px.
- Use tabular numbers for currency, dates and times.
- Use real-looking, plain content only: fictional but realistic companies, dates and salaries.
- Keep copy short, neutral and plain.

### Don't
- Don't use emojis anywhere.
- Don't show an avatar, user icon, kebab menu, reference number, folio, record id, location or any text that is not a real field.
- Don't use monospace or serif fonts anywhere.
- Don't use gradients, glow, glass, decorative shadows, illustrations, mascots, accent stripes or decorative bars. The soft panel shadow of 5.3, on the Applications panels only, is not decorative and is the one soft shadow allowed.
- Don't use all-caps text, monospace text, eyebrow labels, pill badges or status dots.
- Don't use progress bars, streaks, badges, scores, fake metrics or gamified counters. Exceptions: the Inbox pending-count badge (6.7), which counts work waiting for a decision; the filter count on the thumb bar's stage button (6.23), a flat rectangle that counts filters the user has set; and the status line of 6.21, which shows the stage of one application with its name in the select and is not a score, a progress rate or a goal.
- Don't add navigation beyond `Applications`, `Interviews`, `Inbox` and `Account`.
- Don't use any font size below 14px.
- Don't invent fields, features or colors that are not in this document.
- Don't use the orange stamp color for anything except the logo margin line and the Interviewing status.
- Don't show an error color for a neutral hint.