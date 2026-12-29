"use client";

import { useId, useRef, useState } from "react";
import { Banner } from "@/components/banner";
import { DeleteConfirm } from "@/components/dialog";
import { EmptyState } from "@/components/empty-state";
import { ApplicationRow, DetailRows, InterviewRow, LedgerSheet, LedgerSkeleton } from "@/components/ledger";
import { useToast } from "@/components/toast";
import { monthOf } from "@/lib/calendar";
import { sortInterviewsByDate } from "@/lib/interviews";
import {
  type AgendaInterview,
  type Application,
  DEFAULT_SORT,
  INTERVIEW_MODES,
  type Interview,
  type InterviewMode,
  type ListRow,
  type ListSort,
  type Status,
  WORK_MODES,
  type WorkMode,
} from "@/lib/types";
import { CardList, RegisterTable } from "@/components/application-views";
import { CalendarGuide } from "@/components/calendar";
import { DetailHeader, type DetailTab, DetailTabs, FactTiles, InterviewsSection, NextInterviewBox } from "@/components/detail-parts";
import { DockedPanel, Dialog } from "@/components/dialog";
import { type Filters, FilterChips, ListFilters, NO_FILTERS } from "@/components/list-filters";
import { ListHeader, SortSelect, ViewToggle, type View } from "@/components/list-header";
import { type Counts, type Stage, StageRail, StageSheet, stageLabel } from "@/components/stage-list";
import { StatusControl } from "@/components/status-control";
import { ThumbBar } from "@/components/thumb-bar";
import { Button } from "@/components/button";
import { PasswordField, Select, Textarea, TextField } from "@/components/fields";
import { type Filter, StatusFilter } from "@/components/status-filter";
import { Icon, iconNames } from "@/components/icon";
import { MonthGrid } from "@/components/month-grid";
import { SegmentedControl } from "@/components/segmented-control";
import { OUTCOMES, STATUSES, StatusStamp, stampLabel } from "@/components/status-stamp";

const variants = ["primary", "secondary", "ghost", "destructive"] as const;

const base = {
  contact_email: null,
  job_url: null,
  remarks: null,
  created_at: "2026-10-01T00:00:00Z",
  updated_at: "2026-10-01T00:00:00Z",
} as const;
// Fictional data (DESIGN.md section 9), same five rows as light-list.png.
const apps: Application[] = [
  { ...base, id: 1, company: "Pinagsama Tech", job_name: "Senior Frontend Engineer", status: "interviewing", mode_of_work: "hybrid", salary: 85000, date_applied: "2026-10-14", contact_website: "https://pinagsamatech.example.ph", remarks: "Referral from a former teammate. Technical round next week." },
  { ...base, id: 2, company: "Bayanihan Digital", job_name: "Product Designer", status: "offered", mode_of_work: "remote", salary: 95000, date_applied: "2026-09-28", contact_website: null },
  { ...base, id: 3, company: "Mayon Software Labs", job_name: "Full Stack Developer", status: "applied", mode_of_work: "on_site", salary: 65000, date_applied: "2026-10-19", contact_website: null },
  { ...base, id: 4, company: "Kape Digital", job_name: "Backend Engineer", status: "screening", mode_of_work: "hybrid", salary: 78000, date_applied: "2026-10-12", contact_website: null },
  { ...base, id: 5, company: "Kalayaan Logistics", job_name: "UI/UX Researcher", status: "saved", mode_of_work: "remote", salary: 50000, date_applied: null, contact_website: null },
];
const edgeApps: Application[] = [
  { ...base, id: 6, company: "Haraya Solutions Philippines Incorporated Regional Operations", job_name: "Principal Infrastructure and Reliability Engineering Lead (Platform)", status: "withdrawn", mode_of_work: "on_site", salary: null, date_applied: "2026-10-02", contact_website: null },
];
const interviews: Interview[] = [
  { id: 2, job_application_id: 1, interviewer: "Mark Rivera", scheduled_at: "2026-10-24T06:00:00Z", mode: "online", outcome: "pending", remarks: null, created_at: "", updated_at: "" },
  { id: 1, job_application_id: 1, interviewer: "Ana Santos", scheduled_at: "2026-10-18T02:00:00Z", mode: "online", outcome: "good", remarks: "Background check and portfolio walkthrough.", created_at: "", updated_at: "" },
  { id: 3, job_application_id: 1, interviewer: null, scheduled_at: "2026-10-26T01:30:00+00:00", mode: "async", outcome: "bad", remarks: null, created_at: "", updated_at: "" },
];

// Fictional interviews for the month grid sample (2026-11, today the 12th): a single one, two, and
// three (the "+1 more" line shows from 1280).
const ivBase = { job_application_id: 1, interviewer: null, mode: "online", outcome: "pending", remarks: null, created_at: "", updated_at: "", job_name: "Frontend Engineer" } as const;
const monthDays = new Map(
  (
    [
      ["2026-11-05", [{ ...ivBase, id: 11, scheduled_at: "2026-11-05T14:00:00+08:00", company: "Pinagsama Tech" }]],
      ["2026-11-10", [{ ...ivBase, id: 12, scheduled_at: "2026-11-10T09:30:00+08:00", company: "Kape Digital" }, { ...ivBase, id: 13, scheduled_at: "2026-11-10T14:00:00+08:00", company: "Bayanihan Digital" }]],
      ["2026-11-19", [{ ...ivBase, id: 14, scheduled_at: "2026-11-19T09:00:00+08:00", company: "Mayon Software Labs" }, { ...ivBase, id: 15, scheduled_at: "2026-11-19T11:00:00+08:00", company: "Haraya Solutions" }, { ...ivBase, id: 16, scheduled_at: "2026-11-19T15:00:00+08:00", company: "Kalayaan Logistics" }]],
      ["2026-12-02", [{ ...ivBase, id: 17, scheduled_at: "2026-12-02T10:00:00+08:00", company: "Pinagsama Tech" }]],
    ] as const
  ).map(([d, rows]) => [d, rows.map((r) => ({ ...r }))]),
);

function MonthGridSample() {
  const id = useId();
  const [state, set] = useState({ month: "2026-11", selected: "2026-11-10" });
  return (
    <>
      <h5 id={id} className="text-section-title">
        {state.month === "2026-11" ? "November 2026" : state.month}
      </h5>
      <MonthGrid
        month={state.month}
        today="2026-11-12"
        selected={state.selected}
        days={state.month === "2026-11" ? monthDays : new Map()}
        busy={false}
        labelledBy={id}
        onSelect={(d) => set({ month: monthOf(d), selected: d })}
        onMonth={(month, d) => set({ month, selected: d })}
      />
    </>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <h4 className="text-caption-bold text-text-secondary">{title}</h4>
      {children}
    </div>
  );
}

// Every component in its static states. Hover, pressed and focus show on interaction.
export function Gallery() {
  const [mode, setMode] = useState<WorkMode>("hybrid");
  const [iMode, setIMode] = useState<InterviewMode>("online");
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState(1);
  const [deleting, setDeleting] = useState(false);
  const toast = useToast();
  return (
    <div className="flex flex-col gap-8">
      <Block title="Icons at 24px and 20px">
        <ul className="flex flex-wrap gap-4 text-text-primary">
          {iconNames.map((n) => (
            <li key={n} className="flex flex-col items-center gap-1">
              <span className="flex items-end gap-2">
                <Icon name={n} />
                <Icon name={n} size={20} />
              </span>
              <span className="text-caption text-text-muted">{n}</span>
            </li>
          ))}
        </ul>
      </Block>

      <Block title="Month grid: tint and bold = interviews, outline = today, fill = selected">
        <MonthGridSample />
      </Block>

      <Block title="Buttons: default, disabled">
        {variants.map((v) => (
          <div key={v} className="flex flex-wrap gap-3">
            <Button variant={v}>{v[0].toUpperCase() + v.slice(1)}</Button>
            <Button variant={v} disabled>
              Disabled
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap gap-3">
          <Button>
            <Icon name="add" />
            Add application
          </Button>
          <Button variant="ghost" href="/design">
            <Icon name="arrow_back" />
            Link button
          </Button>
          <Button variant="secondary">
            <Icon name="check" />
            Save interview
          </Button>
        </div>
      </Block>

      <Block title="Text fields">
        <div className="grid gap-4 md:grid-cols-2">
          <TextField label="Company" required placeholder="Pinagsama Tech" />
          <TextField label="Job title" required defaultValue="Backend developer" />
          <TextField
            label="Monthly gross salary (PHP)"
            prefix="₱"
            suffix="/ month"
            inputMode="numeric"
            className="tabular-nums"
            defaultValue="85,000"
            helper="Enter the amount before tax"
          />
          <TextField label="Company website" type="url" error="Enter a full URL, such as https://example.ph" />
          <TextField label="Disabled" disabled defaultValue="Kalayaan Logistics" />
          <TextField
            label="A very long label that has to wrap onto a second line on a narrow phone screen"
            defaultValue="Mayon Software Labs, Senior Platform Engineer, Infrastructure and Reliability"
          />
          <PasswordField label="Password" autoComplete="current-password" defaultValue="Correct-h0rse" />
          <PasswordField label="Password (error)" error="Incorrect email or password." />
        </div>
      </Block>

      <Block title="Select and textarea">
        <div className="grid gap-4 md:grid-cols-2">
          <Select label="Outcome" placeholder="Choose an outcome" defaultValue="">
            {OUTCOMES.map((o) => (
              <option key={o} value={o}>
                {stampLabel(o)}
              </option>
            ))}
          </Select>
          <Select label="Status" defaultValue="interviewing">
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {stampLabel(s)}
              </option>
            ))}
          </Select>
          <Select label="Status (error)" placeholder="Choose a status" defaultValue="" error="Choose a status">
            <option value="saved">Saved</option>
          </Select>
          <Select label="Disabled" disabled defaultValue="pending">
            <option value="pending">Pending</option>
          </Select>
          <Textarea label="Notes" helper="Optional" placeholder="Anything to remember" />
          <Textarea label="Notes (error)" error="Keep notes under 2,000 characters" defaultValue="Too long" />
          <Textarea label="Notes (disabled)" disabled defaultValue="Second round with the hiring manager." />
        </div>
      </Block>

      <Block title="Segmented control">
        <SegmentedControl label="Work mode" options={WORK_MODES} value={mode} onChange={setMode} />
        <SegmentedControl label="Mode" options={INTERVIEW_MODES} value={iMode} onChange={setIMode} />
      </Block>

      <Block title="Status and outcome stamps">
        <div className="flex flex-wrap gap-2">
          {[...STATUSES, ...OUTCOMES].map((s) => (
            <StatusStamp key={s} value={s} />
          ))}
        </div>
      </Block>

      <Block title="Status filter">
        <StatusFilter value={filter} onChange={setFilter} />
      </Block>

      <Block title="Ledger sheet (select a row)">
        <LedgerSheet label="Applications">
          {apps.map((a) => (
            <ApplicationRow key={a.id} application={a} selected={a.id === selected} onSelect={() => setSelected(a.id)} />
          ))}
        </LedgerSheet>
        <LedgerSheet label="Long text, no salary">
          {edgeApps.map((a) => (
            <ApplicationRow key={a.id} application={a} href="/design" />
          ))}
        </LedgerSheet>
      </Block>

      <Block title="Detail rows">
        <DetailRows application={apps[0]} />
        <DetailRows application={{ ...apps[4], salary: null }} />
      </Block>

      <Block title="Interview rows (sorted by date)">
        <LedgerSheet label="Interviews">
          {sortInterviewsByDate(interviews).map((i) => (
            <InterviewRow key={i.id} interview={i} />
          ))}
        </LedgerSheet>
      </Block>

      <Block title="Delete dialog and toasts">
        <div className="flex flex-wrap gap-3">
          <Button variant="destructive" onClick={() => setDeleting(true)}>
            Delete application
          </Button>
          <Button variant="secondary" onClick={() => toast.success("Application saved")}>
            Show success toast
          </Button>
          <Button variant="secondary" onClick={() => toast.error("Could not save the application")}>
            Show error toast
          </Button>
        </div>
        <DeleteConfirm
          open={deleting}
          onCancel={() => setDeleting(false)}
          onConfirm={() => {
            setDeleting(false);
            toast.success("Application deleted");
          }}
          title="Delete this application?"
          message="Pinagsama Tech, Senior Frontend Engineer, and its interviews will be removed. This cannot be undone."
          confirmLabel="Delete application"
        />
      </Block>

      <Block title="Empty state">
        <EmptyState
          title="No applications yet"
          message="Add the first job you applied to."
          action={
            <Button>
              <Icon name="add" />
              Add application
            </Button>
          }
        />
      </Block>

      <Block title="Loading skeleton">
        <LedgerSkeleton />
      </Block>

      <Block title="Banner">
        <Banner title="Could not log in">Incorrect email or password.</Banner>
        <Banner title="Could not create the account">
          We could not create the account. Check the invite code and email, then try again.
        </Banner>
      </Block>
    </div>
  );
}

// ---- Applications components (DESIGN.md 6.15 to 6.23), shown wide and stacked: the rail, register and docked
// panel need more room than the two-column gallery above gives them. Fictional data (section 9).
const TODAY = "2026-10-28";
const NOW = Date.parse("2026-10-28T09:00:00+08:00"); // so the Nov 2 interview is still ahead
const row = (id: number, job_name: string, company: string, status: Status, mode: WorkMode | null, salary: number | null, date: string | null, follow_up?: ListRow["follow_up"]): ListRow => ({
  ...base,
  id,
  job_name,
  company,
  status,
  mode_of_work: mode,
  salary,
  date_applied: date,
  contact_website: null,
  follow_up,
});
const rows: ListRow[] = [
  row(3, "Data Analyst", "Bayanihan Digital", "applied", "remote", 60000, "2026-10-24"),
  row(1, "Senior Frontend Engineer", "Pinagsama Tech", "interviewing", "hybrid", 85000, "2026-10-14"),
  row(4, "Backend Engineer", "Kape Digital", "screening", "hybrid", 78000, "2026-10-12"),
  row(5, "QA Analyst", "Haraya Solutions", "applied", null, null, "2026-10-09", { idle_days: 19, last_activity: "applied" }),
  row(6, "Full Stack Developer", "Mayon Software Labs", "applied", "on_site", 65000, "2026-10-06", { idle_days: 22, last_activity: "applied" }),
  row(2, "Product Designer", "Bayanihan Digital", "offered", "remote", 95000, "2026-09-28"),
  row(8, "Mobile Developer", "Kape Digital", "rejected", "remote", 70000, "2026-09-15"),
  row(7, "UI/UX Researcher", "Kalayaan Logistics", "saved", "remote", 50000, null),
];
const followUps = [
  ...rows.filter((r) => r.follow_up),
  row(9, "Customer Success Lead", "Lakbay Travel", "interviewing", "on_site", 72000, "2026-10-01", { idle_days: 12, last_activity: "interview" }),
];
const counts: Counts = { all: 8, saved: 1, applied: 3, screening: 1, interviewing: 1, offered: 1, follow_up: 3, accepted: 0, rejected: 1, withdrawn: 0, ghosted: 0 };
const SET: Filters = { from: "2026-09-01", to: "2026-10-28", modes: ["remote", "hybrid"], interview: true };
const nextIv: AgendaInterview = { id: 4, job_application_id: 1, interviewer: "Mark Rivera", scheduled_at: "2026-11-02T14:00:00+08:00", mode: "online", outcome: "pending", remarks: "Technical round.", created_at: "", updated_at: "", company: "Pinagsama Tech", job_name: "Senior Frontend Engineer" };
const pastIvs: AgendaInterview[] = [
  { ...nextIv, id: 3, scheduled_at: "2026-10-20T10:00:00+08:00", interviewer: "Ana Santos", outcome: "good", remarks: "Portfolio walkthrough." },
  { ...nextIv, id: 2, scheduled_at: "2026-10-18T09:00:00+08:00", mode: "async", interviewer: "Ana Santos", outcome: "pending", remarks: "Take-home exercise." },
  { ...nextIv, id: 1, scheduled_at: "2026-10-16T15:00:00+08:00", interviewer: "Jo Cruz", outcome: "bad", remarks: null },
];

function Specimen({ title, className = "", children }: { title: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`flex min-w-0 flex-col gap-2 ${className}`}>
      <h5 className="text-caption text-text-muted">{title}</h5>
      {children}
    </div>
  );
}

// A status control that really "saves" after a moment (or fails, for the error state), so the toast and focus show.
function SavingControl({ initial, fail = false }: { initial: Status; fail?: boolean }) {
  const [value, setValue] = useState<Status>(initial);
  const toast = useToast();
  return (
    <StatusControl
      value={value}
      onSave={async (s) => {
        await new Promise((r) => setTimeout(r, 600));
        if (fail) {
          toast.error("Couldn't update the status.");
          throw new Error("demo");
        }
        setValue(s);
        toast.success("Status updated.");
      }}
    />
  );
}

function DetailBody({ a, next = true }: { a: Application; next?: boolean }) {
  const toast = useToast();
  const soon = () => toast.success("Not wired in the gallery.");
  return (
    <div className="flex flex-col gap-3.5">
      <DetailHeader application={a} editHref="/design" onDelete={soon} />
      <StatusControl key={a.id} value={a.status} onSave={async () => {}} />
      {next && <NextInterviewBox interview={nextIv} when="In 5 days" onEdit={soon} onDelete={soon} />}
      <FactTiles application={a} />
      <InterviewsSection rows={next ? pastIvs : []} empty={next ? "No past interviews." : "No interviews yet."} onAdd={soon} onEdit={soon} onDelete={soon} now={NOW} />
    </div>
  );
}

export function ApplicationsGallery() {
  const [stage, setStage] = useState<Stage>("applied");
  const [filters, setFilters] = useState<Filters>(NO_FILTERS);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState<ListSort>(DEFAULT_SORT);
  const [view, setView] = useState<View>("cards");
  const [sheet, setSheet] = useState(false);
  const [pick, setPick] = useState<number | null>(1);
  const [dock, setDock] = useState<number | null>(null);
  const [tab, setTab] = useState<DetailTab>("overview");
  const [phone, setPhone] = useState(false);
  const toast = useToast();
  const soon = () => toast.success("Not wired in the gallery.");
  const clearAll = () => {
    setStage("all");
    setSearch("");
    setFilters(NO_FILTERS);
  };
  const dockRow = rows.find((r) => r.id === dock);
  const dockDemo = useRef<HTMLDivElement>(null);
  const filtersHeading = useRef<HTMLHeadingElement>(null);
  const closeDock = () => {
    dockDemo.current?.querySelector<HTMLElement>(`[data-application-id="${dock}"]`)?.focus();
    setDock(null);
  };
  const chips = (
    <FilterChips
      stage={stage}
      search={search}
      filters={filters}
      onRemove={(k) => (k === "stage" ? setStage("all") : k === "search" ? setSearch("") : setFilters({ ...filters, ...(k === "date" ? { from: "", to: "" } : k === "mode" ? { modes: [] } : { interview: false }) }))}
      onClearAll={clearAll}
      focusWhenEmpty={filtersHeading}
    />
  );
  return (
    <div className="flex flex-col gap-8">
      <Block title="Stage rail (1024 and up): default, Closed stage chosen, counts loading">
        <div className="flex flex-wrap items-start gap-4">
          <Specimen title="Interactive, with filters and chips" className="w-[200px]">
            <StageRail value={stage} counts={counts} onChange={setStage} onAdd={soon}>
              <ListFilters headingRef={filtersHeading} value={filters} onChange={setFilters} followUp={stage === "follow_up"} />
              <div className="mt-2">{chips}</div>
            </StageRail>
          </Specimen>
          <Specimen title="Rejected: Closed opens by itself" className="w-[200px]">
            <StageRail value="rejected" counts={counts} onChange={() => {}} onAdd={soon} />
          </Specimen>
          <Specimen title="Loading: no counts yet" className="w-[200px]">
            <StageRail value="all" counts={{}} onChange={() => {}} onAdd={soon} />
          </Specimen>
        </div>
      </Block>

      <Block title="Stage sheet (phones): opens as a bottom sheet, 'Show' has focus">
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setSheet(true)}>
            {stageLabel(stage)}: open the stage sheet
          </Button>
        </div>
        <StageSheet open={sheet} onClose={() => setSheet(false)} value={stage} counts={counts} onChange={setStage} shown={counts[stage] ?? 0} canClear={stage !== "all" || !!search || JSON.stringify(filters) !== JSON.stringify(NO_FILTERS)} onClearAll={clearAll}>
          <ListFilters sheet value={filters} onChange={setFilters} followUp={stage === "follow_up"} />
          <div className="mt-3 flex flex-col gap-3">
            <SortSelect value={sort} onChange={setSort} />
            <ViewToggle value={view} onChange={setView} />
          </div>
        </StageSheet>
      </Block>

      <Block title="Filters, chips, Clear all and the Follow-up note">
        <div className="grid gap-4 md:grid-cols-2">
          <Specimen title="Filters set, Work mode opener open">
            <ListFilters defaultOpen="mode" value={SET} onChange={() => {}} />
          </Specimen>
          <Specimen title="Chips for every setting, then Clear all">
            <FilterChips stage="applied" search="kape" filters={SET} onRemove={() => {}} onClearAll={() => {}} focusWhenEmpty={{ current: null }} />
          </Specimen>
          <Specimen title="Follow-up view with a filter set: the note replaces the controls">
            <ListFilters followUp value={SET} onChange={() => {}} />
          </Specimen>
          <Specimen title="Empty: no match">
            <div className="rounded-sheet bg-surface-card shadow-panel">
              <EmptyState title="No applications match these filters." message="Try other filters, or clear them." action={<Button variant="secondary">Clear all</Button>} />
            </div>
          </Specimen>
        </div>
      </Block>

      <Block title="Header (1024 and up): search, 8-choice sort, Cards and Register">
        <div className="flex flex-col gap-4">
          <ListHeader search={search} onSearch={setSearch} sort={sort} onSort={setSort} view={view} onView={setView} />
          <Specimen title="Follow-up view: no sort">
            <ListHeader search="" onSearch={() => {}} sort={DEFAULT_SORT} onSort={() => {}} view="cards" onView={() => {}} followUp />
          </Specimen>
        </div>
      </Block>

      <Block title="Cards: month headings with undated last, no headings with another sort, Follow-up, loading, empty, error">
        <div className="grid gap-4 md:grid-cols-3">
          <Specimen title="Newest applied (select a row)">
            <CardList rows={rows} sort={{ sort: "date_applied", order: "desc" }} today={TODAY} selectedId={pick} onSelect={(r) => setPick(r.id)} />
          </Specimen>
          <Specimen title="Company A to Z: no headings">
            <CardList rows={[...rows].sort((x, y) => x.company.localeCompare(y.company))} sort={{ sort: "company", order: "asc" }} today={TODAY} onSelect={() => {}} />
          </Specimen>
          <Specimen title="Follow-up: count line and idle text">
            <CardList rows={followUps} sort={null} today={TODAY} followUpTotal={followUps.length} onSelect={() => {}} />
          </Specimen>
          <Specimen title="Loading">
            <LedgerSkeleton rows={3} />
          </Specimen>
          <Specimen title="Empty">
            <div className="rounded-sheet bg-surface-card shadow-panel">
              <EmptyState title="No applications yet." message="Add the first job you applied to." action={<Button>Add application</Button>} />
            </div>
          </Specimen>
          <Specimen title="Error">
            <Banner title="Couldn't load applications.">
              <Button variant="secondary" className="mt-2">
                Retry
              </Button>
            </Banner>
          </Specimen>
        </div>
      </Block>

      <Block title="Register: own table from 1024, two columns under it; Follow-up">
        <RegisterTable rows={rows} sort={{ sort: "date_applied", order: "desc" }} selectedId={pick} onSelect={(r) => setPick(r.id)} />
        <Specimen title="Follow-up: the idle text replaces the date">
          <RegisterTable rows={followUps} sort={null} onSelect={() => {}} />
        </Specimen>
        <Specimen title="Follow-up with the panel open, narrow: the idle text sits under the company" className="max-w-[390px]">
          <RegisterTable rows={followUps} sort={null} docked onSelect={() => {}} />
        </Specimen>
      </Block>

      <Block title="Docked Register panel (1024 and up): pick a row, Close or Escape closes it, focus returns to the row">
        <p className="text-caption text-text-muted lg:hidden">Desktop only: shown from 1024px. Phones open the bottom sheet below.</p>
        <div ref={dockDemo} className={`hidden items-start gap-3 lg:grid ${dock === null ? "grid-cols-1" : "grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]"}`}>
          <RegisterTable rows={rows} sort={{ sort: "date_applied", order: "desc" }} selectedId={dock} onSelect={(r) => setDock(r.id)} docked={dock !== null} />
          {dockRow && (
            <DockedPanel onClose={closeDock} applicationId={dockRow.id} className="sticky top-6">
              <DetailBody a={dockRow} />
            </DockedPanel>
          )}
        </div>
      </Block>

      <Block title="Status control: default, closed, Accepted keeps Back, saving, error, disabled">
        <div className="grid gap-6 md:grid-cols-2">
          <Specimen title="Applied: change it, then Save (waits, then 'Status updated.')">
            <SavingControl initial="applied" />
          </Specimen>
          <Specimen title="Save fails: the choice stays, error toast">
            <SavingControl initial="screening" fail />
          </Specimen>
          <Specimen title="Saved: no Back arrow">
            <StatusControl value="saved" onSave={async () => {}} />
          </Specimen>
          <Specimen title="Accepted: no Forward arrow, Back stays">
            <StatusControl value="accepted" onSave={async () => {}} />
          </Specimen>
          <Specimen title="Rejected: one solid line, both arrows off">
            <StatusControl value="rejected" onSave={async () => {}} />
          </Specimen>
          <Specimen title="Ghosted">
            <StatusControl value="ghosted" onSave={async () => {}} />
          </Specimen>
          <Specimen title="Disabled (detail still loading)">
            <StatusControl value="offered" onSave={async () => {}} disabled />
          </Specimen>
        </div>
      </Block>

      <Block title="Detail: desktop panel, then the phone sheet with tabs">
        <div className="grid items-start gap-4 md:grid-cols-2">
          <Specimen title="Panel: next interview, tiles, past interviews">
            <div className="rounded-sheet bg-surface-card p-4 shadow-panel">
              <DetailBody a={rows[1]} />
            </div>
          </Specimen>
          <Specimen title="No interview ahead, no salary or work mode, no interviews">
            <div className="rounded-sheet bg-surface-card p-4 shadow-panel">
              <DetailBody a={{ ...rows[7], salary: null, mode_of_work: null, date_applied: null }} next={false} />
            </div>
          </Specimen>
        </div>
        <div className="flex flex-wrap gap-3">
          <Button variant="secondary" onClick={() => setPhone(true)}>
            Open the phone detail sheet
          </Button>
        </div>
        <Dialog sheet open={phone} onClose={() => setPhone(false)} title="Senior Frontend Engineer" description="Pinagsama Tech" focusTitle>
          <div className="mt-3 flex flex-col gap-3">
            <StatusControl key="sheet" value="interviewing" onSave={async () => {}} />
            <DetailTabs value={tab} onChange={setTab} />
            {tab === "overview" && <FactTiles application={rows[1]} />}
            {tab === "interviews" && <InterviewsSection rows={[nextIv, ...pastIvs]} empty="No interviews yet." onAdd={soon} onEdit={soon} onDelete={soon} now={NOW} guide={<CalendarGuide />} />}
            {tab === "notes" && <p className="text-body">Referral from a former teammate. Ask about the on-call setup.</p>}
            <Button variant="secondary" className="w-full" onClick={() => setPhone(false)}>
              Close
            </Button>
          </div>
        </Dialog>
      </Block>

      <Block title="Thumb bar (phones): default, filters set, Follow-up">
        <div className="flex max-w-[420px] flex-col gap-4">
          <ThumbBar fixed={false} stage="All" search="" onSearch={() => {}} onStage={soon} onAdd={soon} />
          <ThumbBar fixed={false} stage="Interviewing" filterCount={2} search="kape" onSearch={() => {}} onStage={soon} onAdd={soon} />
          <ThumbBar fixed={false} stage="Follow-up" search="" onSearch={() => {}} onStage={soon} onAdd={soon} />
        </div>
      </Block>
    </div>
  );
}
