"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { AppBar } from "@/components/app-bar";
import { Button, TextAction } from "@/components/button";
import { Dialog } from "@/components/dialog";
import { PasswordField, Textarea, TextField } from "@/components/fields";
import { Banner } from "@/components/banner";
import { LedgerSkeleton } from "@/components/ledger";
import { LoadError } from "@/components/load-error";
import { ThemeToggle } from "@/components/theme-toggle";
import { useToast } from "@/components/toast";
import { deleteAccount, getMe, logout, type User } from "@/lib/auth";
import { downloadJson, exportJson, exportMarkdown, type ExportOptions } from "@/lib/export";
import { ApiError, errorMessage } from "@/lib/http";
import { MAX_BYTES } from "@/lib/restore";
import { TokensSection } from "./tokens-section";

const FEEDBACK_URL = "https://forms.gle/3hZLT139qzu4rYpw9";
const STORE_URL = "https://chromewebstore.google.com/detail/talaan/icpdblljdbhfckncojpohbnfdkblgill";

const sheet = "overflow-hidden rounded-sm border border-border-subtle bg-surface-card divide-y divide-border-subtle";

export function AccountScreen() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // A 401 here redirects to /login?expired=1 inside the wrapper and never settles.
  useEffect(() => {
    let live = true;
    getMe().then(
      (u) => live && setUser(u),
      () => live && setFailed(true),
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const load = () => {
    setFailed(false);
    setAttempt((n) => n + 1);
  };

  async function onLogout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await logout();
    } catch (err) {
      setLogoutError(errorMessage(err) ?? "Couldn't log out. Try again.");
      setLoggingOut(false);
      return;
    }
    // replace (not push) so Back cannot return to a private page; refresh drops cached RSC payloads.
    router.replace("/login");
    router.refresh();
  }

  return (
    <>
      <AppBar />
      <main id="content" tabIndex={-1} className="max-w-2xl px-4 pt-6 pb-24 outline-none md:pb-8 xl:pt-8">
        <h1 className="text-section-title text-text-primary">Account</h1>

        <section aria-labelledby="profile" className="mt-6 flex flex-col gap-3">
          <h2 id="profile" className="sr-only">
            Profile
          </h2>
          {user ? (
            <dl className={sheet}>
              <Row label="Account name">{user.account_name}</Row>
              <Row label="Email">{user.email}</Row>
            </dl>
          ) : failed ? (
            <LoadError title="Couldn't load your account." onRetry={load} />
          ) : (
            <LedgerSkeleton rows={1} label="Loading your account" />
          )}
        </section>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <span className="text-body text-text-secondary">Theme</span>
          <ThemeToggle />
        </div>

        {user?.is_admin && (
          <section aria-labelledby="admin" className="mt-8 flex flex-col items-start gap-3">
            <h2 id="admin" className="sr-only">
              Admin
            </h2>
            <Button variant="secondary" href="/admin">
              Admin
            </Button>
          </section>
        )}

        <section aria-labelledby="session" className="mt-8 flex flex-col items-start gap-3">
          <h2 id="session" className="sr-only">
            Session
          </h2>
          {logoutError && <Banner title={logoutError} />}
          <Button variant="secondary" onClick={onLogout} disabled={loggingOut}>
            {loggingOut ? "Logging out…" : "Log out"}
          </Button>
        </section>

        <div className="mt-8 flex flex-col items-start gap-1">
          <p className="text-body text-text-secondary">Save postings from LinkedIn and other job sites in one click.</p>
          {/* -ml-2 cancels TextAction's padding so the label lines up with the column. */}
          <div className="-ml-2">
            <TextAction href={STORE_URL} external>
              Get the Chrome extension
            </TextAction>
          </div>
        </div>

        {/* -ml-2 cancels TextAction's padding so the label lines up with the column. */}
        <div className="mt-8 -ml-2 flex flex-wrap gap-2">
          <TextAction href="/privacy">Privacy</TextAction>
          <TextAction href={FEEDBACK_URL} external>
            Send feedback
          </TextAction>
        </div>

        <TokensSection />

        <ExportSection />

        <ImportSection />

        <section aria-labelledby="danger" className="mt-8 flex flex-col items-start gap-3 border-t border-border-subtle pt-6">
          <h2 id="danger" className="text-body-medium text-text-primary">
            Delete account
          </h2>
          <p className="text-body text-text-secondary">
            Permanently deletes your account and everything in it. This cannot be undone.
          </p>
          <Button variant="destructive" onClick={() => setDeleting(true)} disabled={!user}>
            Delete account
          </Button>
        </section>
      </main>
      {user && <DeleteAccountDialog email={user.email} open={deleting} onClose={() => setDeleting(false)} />}
    </>
  );
}

function Row({ label, children }: { label: string; children: string }) {
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 px-4 py-3">
      <dt className="text-body text-text-secondary">{label}</dt>
      {/* Plain text child: React escapes it, so odd characters in a name or email cannot inject HTML. */}
      <dd className="min-w-0 text-right text-body font-semibold text-text-primary [overflow-wrap:anywhere]">{children}</dd>
    </div>
  );
}

const CHECKS: [keyof ExportOptions, string][] = [
  ["activeOnly", "Active applications only"],
  ["leaveOutSalary", "Leave out salary"],
  ["leaveOutContacts", "Leave out contact emails"],
];

// Safari allows a clipboard write only while it is part of the click, so the write starts now and gets
// the text as a pending result. Resolves true when copied, false when refused or unsupported; never rejects.
async function copyWhenReady(pending: Promise<string>): Promise<boolean> {
  try {
    if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      const blob = pending.then((t) => new Blob([t], { type: "text/plain" }));
      blob.catch(() => {}); // the export error is reported by run(), not here
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": blob })]);
    } else {
      await navigator.clipboard.writeText(await pending); // no navigator.clipboard throws here too
    }
    return true;
  } catch {
    return false;
  }
}

function ImportSection() {
  return (
    <section aria-labelledby="import" className="mt-8 flex flex-col items-start gap-3 border-t border-border-subtle pt-6">
      <h2 id="import" className="text-body-medium text-text-primary">
        Import applications
      </h2>
      <p className="text-body text-text-secondary">
        Bring in a job list from your own AI chat. You check every row first, and only the rows you tick are saved.
      </p>
      <Button variant="secondary" href="/import">
        Import applications
      </Button>
    </section>
  );
}

// The export text lives only in this component's state: never web storage, never logged.
function ExportSection() {
  const toast = useToast();
  const [opts, setOpts] = useState<ExportOptions>({ activeOnly: false, leaveOutSalary: false, leaveOutContacts: false });
  const [busy, setBusy] = useState<"copy" | "download" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fallback, setFallback] = useState<string | null>(null);
  const [tooLarge, setTooLarge] = useState(false);
  const running = useRef(false);
  const area = useRef<HTMLTextAreaElement>(null);

  const selectAll = () => {
    const el = area.current;
    if (!el) return;
    el.focus();
    el.select();
    el.setSelectionRange(0, el.value.length); // iOS Safari: select() alone can miss a read-only box
  };
  useEffect(() => {
    if (fallback !== null) selectAll();
  }, [fallback]);

  // Anything shown belongs to the previous settings or attempt.
  const clear = () => {
    setError(null);
    setFallback(null);
    setTooLarge(false);
  };

  async function run(action: "copy" | "download") {
    if (running.current) return;
    running.current = true;
    setBusy(action);
    clear();
    try {
      if (action === "download") {
        const text = await exportJson(opts);
        downloadJson(text);
        setTooLarge(new TextEncoder().encode(text).length > MAX_BYTES);
      } else {
        const pending = exportMarkdown(opts);
        const copied = copyWhenReady(pending); // calls clipboard.write synchronously, inside the click
        const text = await pending; // an export failure goes to the catch below (Banner), never the fallback box
        if (await copied) toast.success("Copied. Paste it into your chat.");
        else setFallback(text); // the write was refused after a good export: same text, no second request
      }
    } catch (err) {
      const known = err instanceof ApiError ? (err.status === 409 ? err.detail : errorMessage(err)) : null;
      setError(known ?? "Couldn't export your data. Try again.");
    }
    running.current = false;
    setBusy(null);
  }

  return (
    <section aria-labelledby="export" className="mt-8 flex flex-col items-start gap-3 border-t border-border-subtle pt-6">
      <h2 id="export" className="text-body-medium text-text-primary">
        Export my data
      </h2>
      <p className="text-body text-text-secondary">
        Copy a summary to paste into Claude or another AI chat, or download a full backup. Talaan doesn&apos;t send it anywhere; you paste
        it yourself.
      </p>
      {/* Locked while an export runs, so what comes back always matches the boxes shown. */}
      <fieldset disabled={busy !== null} className="min-w-0 border-0 p-0">
        <legend className="sr-only">Export options</legend>
        {CHECKS.map(([key, label]) => (
          <label key={key} className="flex min-h-11 cursor-pointer items-center gap-3 has-disabled:cursor-not-allowed">
            <input
              type="checkbox"
              checked={opts[key]}
              onChange={(e) => {
                setOpts({ ...opts, [key]: e.target.checked });
                clear();
              }}
              className="size-5 shrink-0 accent-primary"
            />
            <span className="text-body text-text-primary">{label}</span>
          </label>
        ))}
      </fieldset>
      {error && <Banner title={error} />}
      {/* aria-disabled, not disabled: the pressed button keeps keyboard focus; run() ignores the click. */}
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" onClick={() => run("copy")} aria-disabled={busy !== null || undefined}>
          {busy === "copy" ? "Copying…" : "Copy for AI chat"}
        </Button>
        <Button variant="secondary" onClick={() => run("download")} aria-disabled={busy !== null || undefined}>
          {busy === "download" ? "Preparing…" : "Download JSON backup"}
        </Button>
      </div>
      {tooLarge && (
        <p role="status" className="text-body text-text-secondary">
          Your backup is saved, but it is over 3.5 MB, too large to restore here. Keep the file, and email me if you need it back.
        </p>
      )}
      <p className="text-body text-text-secondary">Have a backup? Restore adds what is missing and never changes what is here.</p>
      <Button variant="secondary" href="/restore">
        Restore from a backup
      </Button>
      {fallback !== null && (
        <div className="flex flex-col items-start gap-3 self-stretch">
          <Textarea
            ref={area}
            label="Your export"
            helper="Couldn't copy automatically. Select all and copy it yourself."
            readOnly
            rows={10}
            value={fallback}
            className="self-stretch"
          />
          <Button variant="secondary" onClick={selectAll}>
            Select all
          </Button>
        </div>
      )}
    </section>
  );
}

// Two steps in one dialog. The destructive call is only reachable on step 2, and only with the
// typed email matching and a password present. Every error keeps the dialog open.
function DeleteAccountDialog({ email, open, onClose }: { email: string; open: boolean; onClose: () => void }) {
  const router = useRouter();
  const [step, setStep] = useState<1 | 2>(1);
  const [typed, setTyped] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [banner, setBanner] = useState<string | null>(null);
  const [wrongPasswords, setWrongPasswords] = useState(0);
  const submitting = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);

  const matches = typed.trim().toLowerCase() === email.toLowerCase();
  const canDelete = matches && password !== "" && !busy;

  // Step change: the focused Continue button is gone, so move focus to the new title.
  useEffect(() => {
    if (step === 2) heading.current?.focus();
  }, [step]);

  // After a wrong password, focus the field once the commit that re-enables it has run (same
  // pattern as the login form's attempt counter; a timer has no ordering guarantee with React).
  useEffect(() => {
    if (wrongPasswords) passwordInput.current?.focus();
  }, [wrongPasswords]);

  function close() {
    if (busy) return;
    onClose();
    setStep(1);
    setTyped("");
    setPassword("");
    setPasswordError(undefined);
    setBanner(null);
  }

  async function onDelete(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current || !canDelete) return;
    submitting.current = true;
    setBusy(true);
    setPasswordError(undefined);
    setBanner(null);
    try {
      await deleteAccount(password);
    } catch (err) {
      submitting.current = false;
      setBusy(false);
      // Only the exact detail means a wrong password; any other 403 is the Origin check (banner).
      const wrongPassword =
        err instanceof ApiError && (err.status === 422 || (err.status === 403 && err.detail === "Incorrect password."));
      if (wrongPassword) {
        setPasswordError("Incorrect password.");
        setPassword("");
        setWrongPasswords((n) => n + 1);
      } else {
        setBanner(errorMessage(err) ?? "Something went wrong. Try again.");
      }
      return;
    }
    // Stay busy: the dialog must not be usable while the page navigates away.
    router.replace("/login?deleted=1");
    router.refresh();
  }

  return (
    <Dialog
      open={open}
      onClose={close}
      busy={busy}
      headingRef={heading}
      title={step === 1 ? "Delete your account?" : "Type your email to confirm"}
    >
      {step === 1 ? (
        <>
          <p className="mt-3 text-body text-text-secondary">This permanently deletes:</p>
          <ul className="mt-2 list-disc pl-5 text-body text-text-primary">
            <li>your account</li>
            <li>all applications</li>
            <li>all interviews</li>
            <li>all sign-in sessions</li>
            <li>all access tokens</li>
          </ul>
          <p className="mt-3 text-body-medium text-text-primary">This cannot be undone.</p>
          <div className="mt-6 flex flex-col gap-3">
            <Button variant="destructive" className="w-full" onClick={() => setStep(2)}>
              Continue
            </Button>
            <Button variant="secondary" className="w-full" onClick={close} data-autofocus>
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <form noValidate onSubmit={onDelete} aria-busy={busy || undefined} className="mt-4 flex flex-col gap-5">
          <p className="text-body text-text-secondary [overflow-wrap:anywhere]">
            To delete your account for good, type <strong className="font-semibold text-text-primary">{email}</strong> and enter
            your password.
          </p>
          {banner && <Banner title={banner} />}
          <TextField
            label="Your email"
            name="confirm_email"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            value={typed}
            disabled={busy}
            onChange={(e) => setTyped(e.target.value)}
          />
          <PasswordField
            ref={passwordInput}
            label="Password"
            name="password"
            autoComplete="current-password"
            value={password}
            disabled={busy}
            error={passwordError}
            onChange={(e) => {
              setPassword(e.target.value);
              setPasswordError(undefined);
            }}
          />
          <div className="flex flex-col gap-3">
            <Button type="submit" variant="destructive" className="w-full" disabled={!canDelete}>
              {busy ? "Deleting…" : "Delete my account permanently"}
            </Button>
            <Button variant="secondary" className="w-full" onClick={close} disabled={busy}>
              Cancel
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
