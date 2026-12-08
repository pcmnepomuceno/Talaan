"use client";

import { useEffect, useRef, useState } from "react";
import { Banner } from "@/components/banner";
import { Button, TextAction } from "@/components/button";
import { DeleteConfirm } from "@/components/dialog";
import { EmptyState } from "@/components/empty-state";
import { PasswordField, Select, TextField } from "@/components/fields";
import { Icon } from "@/components/icon";
import { LedgerSheet, LedgerSkeleton } from "@/components/ledger";
import { LoadError } from "@/components/load-error";
import { StatusStamp } from "@/components/status-stamp";
import { useToast } from "@/components/toast";
import { formatDate } from "@/lib/format";
import { ApiError, errorMessage } from "@/lib/http";
import { type ApiToken, type CreatedToken, type TokenScope, createToken, listTokens, revokeToken } from "@/lib/tokens";

const NAME_MAX = 100;
const NAME_TYPING_CAP = 200;
const DAYS = [30, 90, 365] as const;
const DEFAULT_DAYS = "90";
const ANNOUNCEMENT = "Token created. It is shown once, in the panel above the list.";
const COPY_FAILED = "Couldn't copy. Select it and copy it yourself.";
const GMAIL_GUIDE = "https://github.com/pcmnepomuceno/Talaan/blob/main/docs/GMAIL_SCRIPT.md";
const SCOPES: [TokenScope, string][] = [
  ["suggestions:write", "Add suggestions to my inbox"],
  ["export:read", "Read my export"],
];
const SCOPE_WORDS = Object.fromEntries(SCOPES) as Record<TokenScope, string>;
const wrap = "[overflow-wrap:anywhere]";

type Field = "name" | "scopes" | "expires" | "password";
type Ticked = Record<TokenScope, boolean>;
const NONE: Ticked = { "suggestions:write": false, "export:read": false };

// The plain token lives only in this component's state: never a cache, web storage, the URL or a log.
export function TokensSection() {
  const toast = useToast();
  const [tokens, setTokens] = useState<ApiToken[] | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const [name, setName] = useState("");
  const [ticked, setTicked] = useState<Ticked>(NONE);
  const [days, setDays] = useState(DEFAULT_DAYS);
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [created, setCreated] = useState<CreatedToken | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const [selectReq, setSelectReq] = useState(0); // bumped on every failed copy, so a second failure selects again
  const [focusReq, setFocusReq] = useState<{ n: number; field: Field } | null>(null);
  const submitting = useRef(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const scopeInput = useRef<HTMLInputElement>(null);
  const daysInput = useRef<HTMLSelectElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const tokenInput = useRef<HTMLInputElement>(null);
  const copyButton = useRef<HTMLButtonElement>(null);

  const [revoking, setRevoking] = useState<ApiToken | null>(null);
  const [revokeBusy, setRevokeBusy] = useState(false);
  const revokeSending = useRef(false);
  const returnFocus = useRef<HTMLElement | null>(null); // the Revoke button that opened the dialog
  // The Done and Revoke buttons vanish, so focus lands on the heading.
  const heading = useRef<HTMLHeadingElement>(null);
  const focusAfterLoad = useRef(false);
  const [headingReq, setHeadingReq] = useState(0);

  const settled = () => {
    if (!focusAfterLoad.current) return;
    focusAfterLoad.current = false;
    // Only if focus is still in the section or nowhere (the dialog's removed Revoke token confirm button); not if the person moved on during a slow load.
    const at = document.activeElement;
    if (at === document.body || heading.current?.parentElement?.contains(at ?? null)) setHeadingReq((n) => n + 1);
  };
  // A 401 redirects inside `request` and never settles.
  useEffect(() => {
    let live = true;
    listTokens().then(
      (items) => {
        if (!live) return;
        setTokens(items);
        setLoadFailed(false);
        settled();
      },
      () => {
        if (!live) return;
        setLoadFailed(true);
        settled();
      },
    );
    return () => {
      live = false;
    };
  }, [attempt]);
  const refresh = () => setAttempt((n) => n + 1);
  const retry = () => {
    setLoadFailed(false);
    refresh();
  };

  // Focus after the commit that re-enables things, not on a timer.
  useEffect(() => {
    if (!focusReq) return;
    const target = { name: nameInput, scopes: scopeInput, expires: daysInput, password: passwordInput }[focusReq.field];
    target.current?.focus();
  }, [focusReq]);
  useEffect(() => {
    if (headingReq) heading.current?.focus();
  }, [headingReq]);
  useEffect(() => {
    if (created) copyButton.current?.focus();
  }, [created]);
  // Select after the helper text is in the DOM, so aria-describedby points at it when focus lands.
  useEffect(() => {
    const el = tokenInput.current;
    if (!selectReq || !el) return;
    el.focus();
    el.select();
    el.setSelectionRange(0, el.value.length); // iOS Safari: select() alone can miss a read-only box
  }, [selectReq]);
  // The dialog is unmounted on close, so give focus back to the button that opened it (it may be gone after a revoke).
  useEffect(() => {
    if (revoking === null) {
      returnFocus.current?.focus();
      returnFocus.current = null;
    }
  }, [revoking]);

  const focusOn = (field: Field) => setFocusReq((r) => ({ n: (r?.n ?? 0) + 1, field }));
  const clearError = (field: Field) => setErrors((x) => ({ ...x, [field]: undefined }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submitting.current) return;
    const trimmed = name.trim();
    const scopes = SCOPES.map(([s]) => s).filter((s) => ticked[s]);
    const next: Partial<Record<Field, string>> = {};
    if (trimmed === "") next.name = "Enter a name.";
    else if ([...trimmed].length > NAME_MAX) next.name = `Name must be ${NAME_MAX} characters or fewer.`;
    if (scopes.length === 0) next.scopes = "Choose at least one thing the token can do.";
    if (password === "") next.password = "Enter your password.";
    setBanner(null);
    setErrors(next);
    if (next.name || next.scopes || next.password) {
      focusOn(next.name ? "name" : next.scopes ? "scopes" : "password");
      return;
    }
    submitting.current = true;
    setPending(true);
    setCopyFailed(false);
    try {
      const made = await createToken({ name: trimmed, scopes, expires_in_days: Number(days) as 30 | 90 | 365, password });
      setCreated(made);
      setName("");
      setTicked(NONE);
      setDays(DEFAULT_DAYS);
      setPassword("");
      refresh();
    } catch (err) {
      const fields = err instanceof ApiError && err.status === 422 ? err.fieldErrors : {};
      const failed: Partial<Record<Field, string>> = {};
      if (fields.name) failed.name = fields.name;
      if (fields.scopes) failed.scopes = fields.scopes;
      if (fields.expires_in_days) failed.expires = fields.expires_in_days;
      if (fields.password) failed.password = fields.password;
      if (err instanceof ApiError && err.status === 403 && err.detail === "Incorrect password.") {
        failed.password = "Incorrect password.";
      } else if (Object.keys(failed).length === 0) {
        setBanner(err instanceof ApiError && err.status === 409 ? err.detail : (errorMessage(err) ?? "Something went wrong. Try again."));
      }
      setErrors(failed);
      setPassword("");
      focusOn(failed.name ? "name" : failed.scopes ? "scopes" : failed.expires ? "expires" : "password");
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }


  async function onCopy() {
    if (!created) return;
    try {
      if (!navigator.clipboard) throw new Error("no clipboard");
      await navigator.clipboard.writeText(created.token);
      setCopyFailed(false);
      toast.success("Token copied.");
    } catch {
      setCopyFailed(true);
      setSelectReq((n) => n + 1); // the effect below selects the field once the helper text is rendered
    }
  }

  function onDone() {
    setCreated(null);
    setCopyFailed(false);
    setHeadingReq((n) => n + 1);
  }

  async function onRevoke() {
    if (!revoking || revokeSending.current) return;
    revokeSending.current = true;
    setRevokeBusy(true);
    try {
      await revokeToken(revoking.id);
      toast.success("Token revoked.");
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) {
        toast.success("Token revoked."); // already gone
      } else {
        toast.error(errorMessage(err) ?? "Couldn't revoke the token. Try again.");
        revokeSending.current = false;
        setRevokeBusy(false);
        return; // the dialog stays open
      }
    }
    revokeSending.current = false;
    setRevokeBusy(false);
    returnFocus.current = null; // that Revoke button is about to go; the refresh moves focus to the heading
    setRevoking(null);
    focusAfterLoad.current = true;
    refresh();
  }

  return (
    <section aria-labelledby="tokens" className="mt-8 flex flex-col gap-3 border-t border-border-subtle pt-6">
      <h2 ref={heading} id="tokens" tabIndex={-1} className="text-body-medium text-text-primary outline-none">
        Access tokens
      </h2>
      <p className="text-body text-text-secondary">
        A token lets a script of yours read your export or add suggestions without your password. Each token can do only what you tick,
        and you can revoke it any time.
      </p>
      <div className="-mx-2 flex">
        <TextAction href={GMAIL_GUIDE} external>
          Set up the Gmail script
        </TextAction>
      </div>
      <p aria-live="polite" className="sr-only">
        {created ? ANNOUNCEMENT : ""}
      </p>

      {/* Not rendered while the token is shown, so a second create cannot replace an uncopied one. */}
      {!created && (
        <form noValidate onSubmit={onSubmit} aria-busy={pending || undefined} className="mt-2 flex flex-col gap-5">
          <h3 className="text-body-medium text-text-primary">Create a token</h3>
          {banner && <Banner title={banner} />}
          <TextField
            ref={nameInput}
            label="Name"
            name="name"
            autoComplete="off"
            maxLength={NAME_TYPING_CAP}
            value={name}
            error={errors.name}
            onChange={(e) => {
              setName(e.target.value);
              clearError("name");
            }}
          />
          <fieldset
            aria-describedby={errors.scopes ? "scopes-error" : undefined}
            aria-invalid={errors.scopes ? true : undefined}
            className="flex min-w-0 flex-col border-0 p-0"
          >
            <legend className="mb-1 text-caption-bold text-text-primary">What it can do</legend>
            {SCOPES.map(([scope, label], n) => (
              <label key={scope} className="flex min-h-11 cursor-pointer items-center gap-3">
                <input
                  ref={n === 0 ? scopeInput : undefined}
                  type="checkbox"
                  checked={ticked[scope]}
                  onChange={(e) => {
                    setTicked({ ...ticked, [scope]: e.target.checked });
                    clearError("scopes");
                  }}
                  className="size-5 shrink-0 accent-primary"
                />
                <span className="text-body text-text-primary">{label}</span>
              </label>
            ))}
            {errors.scopes && (
              <p id="scopes-error" className="mt-1 flex gap-1 text-caption text-error-text">
                <Icon name="error" size={20} />
                <span className="min-w-0">{errors.scopes}</span>
              </p>
            )}
          </fieldset>
          <Select
            ref={daysInput}
            label="Expires in"
            name="expires_in_days"
            value={days}
            error={errors.expires}
            onChange={(e) => {
              setDays(e.target.value);
              clearError("expires");
            }}
          >
            {DAYS.map((d) => (
              <option key={d} value={String(d)}>
                {d} days
              </option>
            ))}
          </Select>
          <PasswordField
            ref={passwordInput}
            label="Your password"
            name="password"
            autoComplete="current-password"
            required
            value={password}
            error={errors.password}
            onChange={(e) => {
              setPassword(e.target.value);
              clearError("password");
            }}
          />
          <Button type="submit" disabled={pending} className="w-full sm:w-auto sm:self-start">
            {pending ? "Creating…" : "Create token"}
          </Button>
        </form>
      )}

      {created && (
        <div className="mt-2 flex flex-col gap-3">
          <h3 className="text-body-medium text-text-primary">New token, shown once</h3>
          <LedgerSheet>
            <li className="flex flex-col items-start gap-3 p-4">
              <TextField
                ref={tokenInput}
                label="Token"
                name="token"
                autoComplete="off"
                spellCheck={false}
                readOnly
                value={created.token}
                helper={copyFailed ? COPY_FAILED : undefined}
                onFocus={(e) => e.currentTarget.select()}
                onClick={(e) => e.currentTarget.select()}
                className="self-stretch"
              />
              <p className="text-caption text-text-muted">You won&apos;t be able to see this again.</p>
              <div className="flex flex-wrap gap-3">
                <Button ref={copyButton} variant="secondary" onClick={onCopy}>
                  Copy token
                </Button>
                <Button variant="secondary" onClick={onDone}>
                  Done
                </Button>
              </div>
            </li>
          </LedgerSheet>
        </div>
      )}

      <div className="mt-2 flex flex-col gap-3">
        <h3 className="text-body-medium text-text-primary">Your tokens</h3>
        {loadFailed && (
          <LoadError title={tokens ? "Couldn't refresh your tokens. Showing the last loaded list." : "Couldn't load your tokens."} onRetry={retry} />
        )}
        {tokens === null ? (
          !loadFailed && <LedgerSkeleton rows={1} label="Loading access tokens" />
        ) : tokens.length === 0 ? (
          <EmptyState title="No tokens yet." message="Tokens you create show here." />
        ) : (
          <LedgerSheet label="Your tokens">
            {tokens.map((t) => (
              <TokenRow
                key={t.id}
                token={t}
                onRevoke={() => {
                  returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
                  setRevoking(t);
                }}
              />
            ))}
          </LedgerSheet>
        )}
      </div>
      {/* Mounted only while asking: a second <dialog> in the page would otherwise sit before the account one. */}
      {revoking && (
        <DeleteConfirm
          open
          onCancel={() => !revokeBusy && setRevoking(null)}
          onConfirm={onRevoke}
          title="Revoke this token?"
          message={`The token ${revoking.name} (…${revoking.last4}) stops working for new requests right away. A request already in progress may still finish. This cannot be undone.`}
          confirmLabel="Revoke token"
          busy={revokeBusy}
        />
      )}
    </section>
  );
}

function TokenRow({ token: t, onRevoke }: { token: ApiToken; onRevoke: () => void }) {
  const created = formatDate(t.created_at) ?? "date unavailable";
  // Status wins: a revoked token past its expiry is still a revoked row.
  const [endLabel, endAt] =
    t.status === "revoked" ? ["Revoked", t.revoked_at] : t.status === "expired" ? ["Expired", t.expires_at] : ["Expires", t.expires_at];
  const end = (endAt && formatDate(endAt)) || "date unavailable";
  const lastUsed = t.last_used_at ? (formatDate(t.last_used_at) ?? "date unavailable") : null;
  return (
    <li className="flex flex-col gap-1 p-4">
      <div className="flex items-start justify-between gap-3">
        {/* Plain text child: React escapes it; anywhere wraps long runs. */}
        <p className={`min-w-0 text-row-title text-text-primary ${wrap}`}>{t.name}</p>
        <StatusStamp value={t.status} />
      </div>
      <p className="text-caption tabular-nums text-text-muted">{`…${t.last4}`}</p>
      <p className="text-caption text-text-muted">{t.scopes.map((s) => SCOPE_WORDS[s] ?? s).join(", ")}</p>
      <p className="text-caption tabular-nums text-text-muted">
        {`Created ${created} · ${endLabel} ${end} · ${lastUsed ? `Last used ${lastUsed}` : "Never used"}`}
      </p>
      {t.status === "active" && (
        <div className="-mx-2 -mb-2 flex">
          <TextAction onClick={onRevoke} tone="danger" aria-label={`Revoke token, ${t.name}`}>
            Revoke
          </TextAction>
        </div>
      )}
    </li>
  );
}
