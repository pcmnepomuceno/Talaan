# Decision: Session Lifetime

- **Date:** 2025-02-14
- **Decision:** Use a 30-day session lifetime.
- **Rationale:** The application handles low-stakes data—job applications rather than financial or otherwise sensitive information—so the convenience of a longer-lived session outweighs the associated security trade-off.
---

# Decision: Job Application and Interview schema, enums, Alembic baseline

- **Date:** 2026-10-20
- **Decision:** Schema is owned by Alembic (one baseline migration, all four tables). Models match the CLAUDE.md spec with the choices below.
- **ENUMs (native Postgres ENUM types, lowercase snake_case values):**
  - `application_status`: applied, screening, interviewing, offered, accepted, rejected, withdrawn, ghosted
  - `mode_of_work`: on_site, hybrid, remote
  - `interview_mode`: on_site, online, async
  - `interview_outcome`: pending, good, bad (server default `pending`)
  - Tradeoff: native ENUMs enforce values in the DB, but adding a value needs `ALTER TYPE ... ADD VALUE` and removing or renaming one means recreating the type. Alternative was VARCHAR + CHECK, easier to evolve but weaker in the schema.
- **Nullability:** `remarks` is nullable Text on both tables (spec had no `?`; free notes should not be forced). `Interview.interviewer` is nullable because async interviews may have none.
- **Salary convention:** `salary` is an integer holding monthly gross pay in PHP. There is no currency column for now; add one (and a migration) if non-PHP offers need tracking.
- **`date_applied`:** `Date`, not a timestamp, so it does not use the `_at` suffix. The time of day is not meaningful.
- **Timestamps:** `created_at`/`updated_at` are `DateTime(timezone=True)`, NOT NULL, `server_default=now()`; `updated_at` also has ORM-side `onupdate`. Raw SQL updates will not bump `updated_at`; add a trigger if non-ORM writes appear.
- **Foreign keys:** `job_applications.created_by` and `interviews.job_application_id` use `ON DELETE CASCADE` and are indexed (Postgres does not index FK columns automatically, and every CRUD query filters on them). `sessions.user_id` is unchanged for now (see CLAUDE.md backlog).
- **Downgrade:** autogenerate does not drop native enum types, so the baseline `downgrade()` drops them explicitly. Verified: upgrade, `alembic check`, downgrade, upgrade again on a fresh DB.

---

# Decision: Rename ApplyFlow to Talaan

- **Date:** 2026-10-20
- **Decision:** The project is renamed Talaan (Tagalog for "record" or "list"). Container is `talaan-db`, volume `talaan_pgdata`, Postgres user and database `talaan`. Compose no longer defaults the database password; a missing `.env` fails loudly.
- **Rationale:** The name ApplyFlow collides with applyflow.com. The Filipino name also fits the target audience.
- **Alternative:** Keep the name and accept the collision. Rejected because it hurts discoverability and risks confusion.

---

# Correction: Session Lifetime entry date

- **Date:** 2026-10-20
- **Decision:** The "Session Lifetime" entry above is dated 2025-02-14, which is wrong. Git history shows it was added in commit `efce6ae` on 2026-09-11, so the decision dates to 2026-09-11 or earlier. The exact day is unverified. The decision itself is unchanged. The original entry is left as written.

---

# Decision: Invite-code signup

- **Date:** 2026-10-20
- **Decision:** Signup requires an invite code from an env var, behind a swappable `check_signup_allowed()`. Planned for v1b.
- **Rationale:** The app is for friends and family on a free tier. Open signup invites spam and cost.
- **Alternative:** Open signup with email verification; heavier and needs email delivery.

---

# Decision: Bring-your-own LLM keys

- **Date:** 2026-10-20
- **Decision:** Any LLM feature (v1.2+) uses the user's own provider key, encrypted at rest and never logged, through a provider-agnostic layer (LiteLLM).
- **Rationale:** No shared API bill, no key custody by the app owner. The Claude Code login is not an API key and is never used.
- **Alternative:** A single server key; rejected for cost and abuse risk.

---

# Decision: No CV file storage

- **Date:** 2026-10-20
- **Decision:** CV files are never stored. CV features (v2) use an opt-in structured profile only.
- **Rationale:** CVs hold sensitive personal data; not storing them removes a large liability.
- **Alternative:** Store uploads encrypted; rejected as unnecessary risk for a free-tier hobby host.

---

# Decision: Gmail is request-only

- **Date:** 2026-10-20
- **Decision:** Gmail integration (v3) is request-only for allowlisted test users: read on explicit user action, no background inbox scanning.
- **Rationale:** Gmail read scopes are restricted and need Google review; inbox access is highly sensitive.
- **Alternative:** Continuous sync; rejected for privacy and verification cost.

---

# Decision: Calendar is manual first

- **Date:** 2026-10-20
- **Decision:** v1c exports interviews as `.ics` plus an "Add to Google Calendar" link (no OAuth). Auto-sync waits for v3.
- **Rationale:** Covers most of the value with no OAuth scopes or tokens to protect.
- **Alternative:** Calendar API sync now; rejected as premature.

---

# Decision: Neon pooled vs direct URLs

- **Date:** 2026-10-20
- **Decision:** The app connects through Neon's pooled URL; Alembic migrations use the direct URL. `pool_pre_ping=True`.
- **Rationale:** The pooler (PgBouncer, transaction mode) suits many short app connections but is unreliable for migrations (session state, DDL locks).
- **Alternative:** One URL for both; risks flaky migrations or exhausting connections.

---

# Decision: Render + Neon over Render Postgres

- **Date:** 2026-10-20
- **Decision:** Host the API on Render free web service and the database on Neon free Postgres.
- **Rationale:** Render's free Postgres expires after a short period; Neon's free tier does not expire and has a pooler.
- **Alternative:** Render Postgres; rejected because the database would be lost or need paying for.

---

# Decision: Responsive PWA for desktop and mobile

- **Date:** 2026-10-20
- **Decision:** The later frontend (Vercel) is one responsive, mobile-first PWA with a share target ("Share to Talaan"). A native Flutter app is optional and not committed.
- **Rationale:** One codebase covers desktop and phones; the share target gives mobile capture without an app store.
- **Alternative:** Native apps first; rejected for cost and review overhead.

---

# Decision: `saved` status and nullable `date_applied`

- **Date:** 2026-10-20
- **Decision:** Add `saved` to `application_status` (before `applied`) and make `date_applied` nullable. The server sets `date_applied` when status moves to `applied`. Planned for v1a as a new migration; the model is not changed yet.
- **Rationale:** Quick-add and the browser extension must save jobs not yet applied to.
- **Tradeoff:** Postgres cannot drop an enum value, so the downgrade must map `saved` rows and recreate the type. Making `date_applied` nullable again also needs a backfill.
- **Alternative:** A separate `saved_jobs` table; rejected because it duplicates the application fields.

---

# Decision: Idempotent logout (204)

- **Date:** 2026-10-20
- **Decision:** `POST /logout` always returns 204 and clears the `session_token` cookie. It deletes the session row if the token matches one, and succeeds quietly for a missing, invalid, or already-deleted token.
- **Rationale:** Logging out twice is harmless, the response does not reveal whether a token was valid, and it matches the 204 in docs/API.md.
- **Alternative:** 401 for a missing or invalid token; rejected because a repeat or stale logout would error for no security gain.

---

# Decision: /health and /ping at the root, unversioned

- **Date:** 2026-10-20
- **Decision:** `GET /health` (runs `SELECT 1`, 503 on database failure) and `GET /ping` (no database work) live at the root, outside `/api/v1`. Business routes live under `/api/v1`.
- **Rationale:** Uptime pingers and Render's health check should not break when the API version bumps. `/ping` touches no database, so a free uptime pinger can keep a free instance warm without loading Neon.
- **Alternative:** Mount both under `/api/v1`; rejected because every version bump would force a change to deploy and pinger config.

---

# Decision: `saved` migration, date-fill rule, sort, updated_at clock

- **Date:** 2026-10-21
- **Decision:** (1) Migration `saved_status_nullable_date_applied` adds `saved` and makes `date_applied` nullable. It is hand-written because autogenerate misses enum changes. The downgrade raises `RuntimeError` with a row count if any `saved` or NULL-date rows exist, then recreates the enum without `saved`. (2) For a non-`saved` row with no `date_applied`, the server sets today in Asia/Manila (fixed +08:00, no DST, no tzdata); a client date wins; returning to `saved` keeps the date. (3) Default list order is `created_at DESC, id DESC`; the id tiebreaker keeps pages stable. (4) `JobApplication.updated_at` uses `onupdate=clock_timestamp()` because `now()` is frozen for a whole transaction, so a PATCH in the same transaction could not change it.
- **Rationale:** Rows are never silently rewritten on downgrade; one timezone makes the date predictable for a PH user; stable pagination.
- **Alternative:** Auto-map `saved` rows on downgrade (loses data meaning); `sort by date_applied` (NULL for saved rows).

---

# Decision: Interviews CRUD (ownership, order, whitespace, no-store middleware)

- **Date:** 2026-10-21
- **Decision:** (1) Interviews have no owner column; ownership is the parent application's `created_by`. Nested routes reuse `get_owned_application`; by-id routes use `get_owned_interview`, which joins `job_applications` and returns 404 for missing and not-owned alike. (2) Default list order is `scheduled_at ASC, id ASC`: rounds read chronologically and the id tiebreaker keeps pages stable. (3) A whitespace-only `interviewer` is 422, not null (same rule as application names); `null` is the explicit "none". (4) `scheduled_at` must be timezone-aware and between years 1900 and 2200; the instant is stored and returned in UTC, the sent offset is not kept. (5) `Cache-Control: no-store` is set by one middleware on every `/api/v1` response, replacing the per-router dependency. (6) `Interview.updated_at` uses `clock_timestamp()` (ORM-only, no migration).
- **Rationale:** One owner of truth avoids a second column that could drift from the parent. A middleware also covers 401/404/422 responses and `/me`, which a router dependency missed. The year bound stops a 500 from datetime overflow found in the security pass.
- **Alternative:** Denormalized `user_id` on interviews (faster check, can drift); descending order (newest first, but rounds read backwards); coercing blank `interviewer` to null (silent rewrite); storing the offset in a column (more schema for little value, the .ics export uses UTC).

---

# Decision: CI on GitHub Actions

- **Date:** 2026-10-21
- **Decision:** One workflow, `.github/workflows/ci.yml`, runs on every `pull_request` and on `push` to `main` only. It has one job on Python 3.14 (the version in the local venv) with a Postgres 16 service container. Lint, `alembic upgrade head`, `alembic check` and `pytest` run as separate steps. `permissions: contents: read`, a concurrency group cancels older runs on the same branch, and `timeout-minutes: 10` caps a hung run. Config is env vars only: `DATABASE_URL` and `TEST_DATABASE_URL` both point at `talaan_test`, with a throwaway password for the CI-only container. There are no secrets and no committed `.env`.
- **Rationale:** Matches the checks run by hand and costs $0 on the free tier. Limiting `push` to `main` stops a same-repo PR branch from running twice. Separate steps show which check broke.
- **Alternative:** A Python version matrix (more minutes, one deploy target); `push` on all branches (duplicate runs); a repository secret for the DB password (nothing to protect in a throwaway container).

---

# Decision: Docker image for the API

- **Date:** 2026-10-21
- **Decision:** (1) Base `python:3.14-slim`, the minor tag CI uses; `psycopg2-binary` bundles libpq, so no apt packages or build tools. (2) The container runs as non-root user `app` (uid 10001). (3) One uvicorn worker, no gunicorn. (4) Migrations do not run on container start; run `docker compose run --rm api python -m alembic upgrade head`. (5) The image copies only `requirements.txt`, `alembic.ini`, `alembic/` and `app/`; `.env` is never copied. (6) In compose, `POSTGRES_PASSWORD` defaults to `change-me` (the `.env.example` placeholder) instead of failing, so `docker compose build` works from a clean checkout; `.env` still overrides it.
- **Rationale:** Auto-migrate on start lets several replicas race on the same DDL, and a failed migration would crash-loop the API; schema changes stay an explicit step (Render can run it as a pre-deploy command in v1b). The app boots without tables, so there is no crash loop before the first migrate. One worker fits free-tier memory; scale with instances. Non-root limits what a compromised process can do in the container. Slim is much smaller than the full image and keeps glibc wheels working.
- **Alternative:** Auto-migrate in an entrypoint (race, hidden failures); `alpine` (musl, wheel and build trouble); gunicorn with workers (more memory, no need yet); keeping the `:?` guard on the password (blocks no-.env builds).

---

# Decision: Session tokens hashed at rest (SHA-256)

- **Date:** 2026-10-21
- **Decision:** (1) `sessions.token` is renamed `token_hash` and holds `sha256(token).hexdigest()`; the cookie keeps the raw token. Hashing lives in `hash_session_token` (`app/auth/security.py`); login stores the digest, and `get_current_user` and `/logout` hash the cookie value and look up by equality on the unique index. (2) The migration deletes all sessions before the rename, in both directions: plaintext rows cannot be safely converted and a digest cannot be reversed, so users log in again once. (3) An empty or missing cookie returns the same 401 (or 204 on logout) without a query. (4) No pepper or HMAC key for now.
- **Rationale:** The token is 256 bits from `secrets.token_urlsafe(32)`. There is nothing to guess, so there is no dictionary or brute-force attack for a slow hash to resist; bcrypt would only add tens of milliseconds of CPU to every authenticated request. A fast hash is enough to make a leaked dump (backup, SQL injection, Neon snapshot) useless for logging in. The lookup is a database equality on the digest, so response timing reveals nothing usable about the raw token. A pepper would only help if the app secret survived a database leak; it is a possible later step.
- **Alternative:** bcrypt or argon2 for tokens (slow, no benefit at this entropy); HMAC with a server key (adds a secret to manage and rotate); converting existing rows in place (impossible for plaintext without keeping it); keeping the old column and adding a new one (two sources of truth).

---

# Decision: Frontend scaffold defaults (Next.js flags, browser floor)

- **Date:** 2026-10-27
- **Decision:** (1) `cacheComponents` and `partialPrefetching`, which `create-next-app` 16.4.3 enabled in `next.config.ts`, are removed; the build passes without them. (2) `frontend/package.json` sets `browserslist` to Chrome and Edge 123, Firefox 120, Safari and iOS Safari 17.5. (3) `agentRules: false` stops `next dev` from re-creating `frontend/AGENTS.md`.
- **Rationale:** (1) Both flags change Next's caching and prefetch model, and F1 has no data fetching, so they add behavior to learn and debug with no benefit; add them back when a screen needs them. (2) Colors are written once as `light-dark()`. With an older floor, Next's CSS tooling rewrites `light-dark()` into a variable toggle that resolves at `:root`, so a `[data-theme]` subtree (the light and dark panels on `/design`, and later any scoped theme) shows the wrong theme. These versions are the first with native `light-dark()` support in each engine. (3) Rules for the repo live in the root CLAUDE.md.
- **Alternative:** Keep the flags (more surface, nothing used); duplicate every dark value in `:root`, `[data-theme=dark]` and a media query (each token written twice, contrast test must parse both); a lower browser floor with the toggle hack (breaks scoped themes).

---

# Decision: Firefox floor raised to 121 (`:has()`)

- **Date:** 2026-10-28
- **Decision:** `frontend/package.json` `browserslist` moves from Firefox 120 to Firefox 121. Chrome/Edge 123 and Safari/iOS Safari 17.5 are unchanged. This amends point (2) of the 2026-10-27 frontend scaffold entry.
- **Rationale:** The components style state with `:has()`: the segmented control and theme toggle highlight the checked radio (`has-checked:`), draw the focus ring on the visible segment (`has-focus-visible:`), and the select shows its placeholder style when the empty option is selected. Firefox 121 is the first Firefox with `:has()`; on 120 those states would silently not render. The other engines in the floor already support it.
- **Alternative:** JavaScript state for each of these (more code, and the select would need to be controlled); keep 120 and accept broken selected and focus styles there.

---

# Decision: Toast caps are per kind

- **Date:** 2026-11-02
- **Decision:** At most 3 success toasts and 3 error toasts are visible. A fourth of either kind drops the oldest toast of that same kind. This replaces the F2b rule (3 in total, oldest success dropped first), recorded in DESIGN.md 6.9.
- **Rationale:** Errors never auto-dismiss. Under the shared cap, 3 errors on screen meant a new success was dropped in the same update, so a retry that worked showed no confirmation and screen readers announced nothing.
- **Alternative:** Keep one cap of 3 and drop the oldest error instead (hides an unresolved error); no cap (a burst of errors covers the screen).

---

# Decision: Sign up asks for the invite code first

- **Date:** 2026-11-02
- **Decision:** The Create account fields are in this order: Invite code, Account name, Email, Password. DESIGN.md section 8 item 1 changes to match (the only DESIGN.md edit in F3). This follows the Stitch screen instead of the earlier DESIGN.md order.
- **Rationale:** Signup is by invitation. The invite code gates it, so a person without a valid code finds out before filling in three other fields.
- **Alternative:** Keep the code last (DESIGN.md v2.2), which puts the field most likely to fail at the end of the form.

---

# Decision: Deny the unrs-resolver install script

- **Date:** 2026-11-03
- **Decision:** `frontend/package.json` `allowScripts` has `"unrs-resolver": false` (an npm deny-list entry, not a new dependency): this transitive ESLint resolver's postinstall only re-checks a native binding that its platform `optionalDependencies` already install, so denying it removes install-time code execution at no cost (lint and tests pass on a clean `npm ci`).

---

# Decision: Tablet rail is 88px

- **Date:** 2026-11-03
- **Decision:** The navigation rail from 768 to 1279 is 88px wide, up from 80px. The content offset (`md:pl-22`) matches. This amends DESIGN.md section 7 (the approved DESIGN.md edit for this change) and the CLAUDE.md route note.
- **Rationale:** The bold "Applications" label does not fit in an 80px rail. At 88px it fits with `tracking-tight` (77px label in a 79px pill).
- **Alternative:** Keep 80px and shrink the label token or abbreviate the label (worse legibility, and a second token only for the rail).

---

# Decision: Auth rate limiting in Postgres, and constant-work login

- **Date:** 2026-11-03
- **Decision:** Login and signup are rate limited with a sliding window stored in a new `rate_limit_events` table (key, created_at; index on both). Defaults, all from env: login 10 attempts per IP and 5 failed attempts per email per 15 minutes; signup 5 per IP per hour. Over the limit returns 429 with `Retry-After` and one body for every limit. Each check deletes the checked key's expired rows, so no cron is needed.
- **Why Postgres:** Render free restarts and spins down, which would reset in-memory counters. Redis would cost money. The table costs one indexed query pair per attempt.
- **Why both IP and email keys:** the IP limit stops one client trying many emails; the email limit stops many IPs (or a botnet) guessing one account. Email keys are the SHA-256 of the stripped, lowercased address, so no raw email is stored and any length gives a fixed-length key. Unknown emails are counted too; otherwise only real accounts could be locked and that would reveal them.
- **Client IP:** the socket peer. Only with `TRUST_PROXY=true` is the right-most `X-Forwarded-For` value used (the one our own proxy appended; everything to its left is client-controlled). `TRUST_PROXY` is the only trust switch: uvicorn runs with `--no-proxy-headers`, otherwise it would rewrite the peer from forwarded headers on its own. IPv6 is bucketed to its /64 and IPv4-mapped IPv6 is unwrapped. A missing or invalid address maps to the shared key `unknown`, so it is still limited. The Render proxy hop must be checked at deploy (M11).
- **Login timing:** an unknown email now verifies against a dummy bcrypt hash built once at startup with the same algorithm and cost, and returns the same 401 as a wrong password. No early return. Passwords over 72 bytes (which bcrypt 5 rejects with an exception) are hashed on their first 72 bytes for equal cost and then rejected, so they return 401 instead of 500; signup already refuses them.
- **Fail closed:** a DB error in the limiter returns 503, never a pass. 503 and not 429 because the fault is ours and a 429 would invent a `Retry-After`. Login cannot work without the DB anyway.
- **Accepted trade-offs:**
  - Check-then-record is not atomic, so concurrent requests can overshoot a limit by a small amount.
  - Successful logins count against the per-IP limit, so a shared IP (campus, office) can hit it. Accepted for now; raise `LOGIN_IP_LIMIT` if it happens.
  - An attacker who knows an email can lock it for the window with bad guesses. The owner can log in again when the window passes.
  - Rows are pruned per key only. Keys that never return, and expired sessions, stay until a purge exists. That purge is a blocker for M11.
- **Duplicate-email leak (partial fix):** signup still reveals whether an email exists (400 "Email already exists."). The response is unchanged. Enumeration is now limited by the signup rate limit and, in M9, by the invite code. The full fix is email verification, planned for a later milestone.
- **Alternative:** in-process counters (reset on restart, one per worker); `slowapi` (new dependency, still needs a store); a CAPTCHA (cost, frontend work).

---

# Decision: BCRYPT_ROUNDS stays fixed after launch

- **Date:** 2026-11-03
- **Decision:** Once real accounts exist, `BCRYPT_ROUNDS` does not change. Tests still set 4 through the environment.
- **Rationale:** a stored hash keeps the cost it was made with, but the login dummy hash for unknown emails is built at startup with the current `BCRYPT_ROUNDS`. If the cost changes, unknown emails and real accounts take different times to verify (one step up roughly doubles the time), so response time again reveals which emails are registered: the gap the constant-work login closed.
- **Possible future change:** rehash on successful login. Read the cost from the stored hash prefix (`$2b$12$`), and when it differs from `BCRYPT_ROUNDS`, store a new hash of the password just verified. Even then, accounts that never log in keep the old cost, so a cost change still needs a plan for them.
- **Alternative:** build rehash-on-login now. Not worth it yet: before launch every hash already has cost 12.

---

# Decision: Rate limits are exact per key (advisory lock)

- **Date:** 2026-11-03
- **Decision:** This replaces the accepted trade-off in "Auth rate limiting in Postgres" that concurrent requests may overshoot a limit. `rate_limit.enforce()` takes `pg_advisory_xact_lock(hashtext(key))` for each key, then prunes, counts and either inserts the attempt or returns the 429 wait, all in one transaction. Concurrent callers on the same key wait for each other, so a burst lets exactly `limit` attempts through. Login locks its two keys (IP, email) in sorted order, so two logins cannot deadlock.
- **Why:** manual testing sent 20 parallel logins for a fresh email and got 16x 401 instead of 5. Every request passed the count before any insert was committed, so even the per-IP limit of 10 was exceeded.
- **Lock scope:** transaction-scoped, released by the commit that happens before bcrypt runs, so slow password checks never hold it. A rollback (fail-closed 503) also releases it. Because nothing outlives the transaction, this works with Neon's pooled (PgBouncer, transaction mode) connections. A session-level `pg_advisory_lock` would not: the pooler can give the next transaction a different server connection.
- **Cost:** requests on the same key are serialized for the length of a short transaction (a few milliseconds). A `hashtext` collision makes two unrelated keys share a lock, which only adds waiting.
- **Alternative:** `SERIALIZABLE` isolation with retries (more code, retries on every conflict), or a per-key counter row updated with `SELECT ... FOR UPDATE` (needs an upsert first, and a different table shape).

---

# Decision: A successful login deletes only its own email attempt

- **Date:** 2026-11-03
- **Decision:** This replaces "a successful login clears the email key" (the login route deleted every row on the email key). `rate_limit.record()` now returns the new row id and `enforce()` returns `{key: id}`. On a successful login the route deletes only this attempt's email-key row, in the same transaction that creates the session. The IP row stays counted, and every other row on the email key stays. Attempts are still recorded and committed before bcrypt runs.
- **Why:** clearing the whole key let the account owner reset an attacker's budget. An attacker spreading guesses for one email across many IPs got a fresh 5 guesses every time the owner logged in (several devices, an app re-login). It also deleted failures that other connections recorded between this request's `enforce()` commit and its success, so the per-email count was not exact.
- **Effect:** the per-email limit now counts failed attempts only. A success does not use up the budget (six successes in a row all work), and it does not refund failures either: after 4 failures and 1 success, the next failure is the 5th.
- **No lock for the delete:** removing one row can only free budget. A concurrent caller that counted the row before it was deleted is at worst stricter for that one check.
- **Cost:** the owner can still be locked out for the window by someone who knows the email (the accepted trade-off in "Auth rate limiting in Postgres"). `record()` flushes each row to get its id, so login sends two INSERTs instead of one batched INSERT: one extra round trip inside the locked transaction.
- **Alternative:** keep clearing the key (resets attacker budgets); record attempts only after a failed verify (drops the record-before-verify order, so concurrent guesses would not see each other during bcrypt).

---

# Decision: Advisory lock ids come from SHA-256, locked in id order

- **Date:** 2026-11-03
- **Decision:** This replaces the lock id and lock order in "Rate limits are exact per key". `enforce()` no longer calls `pg_advisory_xact_lock(hashtext(key))` in key-string order. It computes each key's lock id in Python (the first 8 bytes of SHA-256 of the key, as a signed 64-bit int), removes duplicate ids, and takes `pg_advisory_xact_lock(:id)` in ascending id order.
- **Why:** sorting by key string does not order the locks themselves. If two keys collide on one id, two callers can take the same ids in opposite orders (A locks [a, b] = ids [5, 1], B locks [c, d] = ids [1, 5]) and deadlock. Postgres aborts one, `fail_closed` turns that into a 503, and a valid login fails. Sorting by id gives every caller the same order for shared locks, so no wait cycle can form. `hashtext` is 32-bit, so collisions were plausible at scale; 64 bits makes them far rarer, and the ordering makes them harmless anyway (extra waiting only).
- **Test:** a burst with a mocked id function that forces the collision above. With key-string order it fails with 503s (deadlock), three runs out of three; with id order it passes.
- **Alternative:** one combined lock per call (hash of all keys). Unrelated calls that share one key would then not serialize on it, which breaks exactness.

---

# Decision: Invite-code signup (hashed, single-use, CLI-managed)

- **Date:** 2026-11-03
- **Decision:** `POST /signup` requires an `invite_code`. Codes live in a new `invite_codes` table (`code_hash` unique, `note`, `created_at`, `expires_at`, `used_at`, `used_by_user_id`). A code is 12 Crockford base32 characters from `secrets`, shown as `TLN-XXXX-XXXX-XXXX`. Input is normalized (strip, uppercase, drop dashes and whitespace, optional `TLN`) and capped at 64 characters before hashing. Codes are created, listed and revoked with `python -m app.admin`. There is no admin HTTP endpoint and no bypass flag.
- **Supersedes:** the v1b roadmap line "invite code via env var behind a swappable check_signup_allowed()". The roadmap text is left as written (its own rule); a table gives single use and expiry per person, which one shared env value cannot.
- **Hashed like session tokens:** only the SHA-256 is stored, so a database read does not hand out working codes. The plaintext is printed once by `create-invite` and is never logged or returned by the API.
- **Single use plus expiry (default 14 days, 1h to 365d):** limits how long a leaked or forwarded code is useful.
- **CLI, not an endpoint:** an endpoint needs its own admin auth, which costs work and adds attack surface. The CLI needs only database access. Zero budget, no new dependency.
- **Order inside signup:** rate limit (records the attempt, so bad codes count against the per-IP limit), non-consuming code check, duplicate email, then one transaction: insert the user, then `UPDATE invite_codes SET used_at, used_by_user_id WHERE code_hash=:h AND used_at IS NULL AND expires_at > :now RETURNING id`. If no row comes back the user is rolled back and the generic error returned. One code makes one user even under concurrent signups; a race test with threads fails when the `used_at IS NULL` guard is removed.
- **Code checked before the duplicate email:** whether an email exists is now visible only to people holding a valid code (the leak noted in the rate-limit decision shrinks to code holders; email verification is still the full fix). A failed signup of any kind (duplicate email, 422, anything) leaves the code unused.
- **One generic error:** unknown, expired, used, malformed (including I, L, O, U) and over-length codes all return `400 {"detail": "Invalid or expired invite code."}` with identical headers, so a client cannot tell them apart. `invite_code` has no schema `max_length`: pydantic would answer 422 and reveal the length rule.
- **`used_by_user_id` is `ON DELETE SET NULL`:** deleting an account (M10) never fails on a used code, and the code stays used.
- **Accepted trade-off:** codes have 60 bits of entropy and are stored as plain SHA-256 (no salt, no slow hash). Someone holding a leaked database could in theory brute-force unused, unexpired codes offline, at very high cost. Expiry and single use bound the damage, so 12 characters is accepted.
- **Alternative:** a single invite code in an env var (no per-person revocation or expiry, reusable once leaked); an admin endpoint (needs admin auth); longer codes or a slow hash (worse to type, slower, and not worth it for this threat).

---

# Decision: Invite codes accept Crockford aliases and reject non-ASCII

- **Date:** 2026-11-03
- **Decision:** This changes "Input is normalized" and "malformed (including I, L, O, U)" in "Invite-code signup". `normalize()` now rejects any non-ASCII input first, then uppercases, drops dashes and whitespace, maps O to 0 and I/L to 1 (Crockford decoding), and strips the `TLN` prefix only when the cleaned input is exactly 15 characters. U is still malformed.
- **Why aliases:** codes are read off a screen or a note and retyped. Rejecting O for 0 gives the user the generic 400 with no hint, and each retry counts against the 5/hour signup limit, so a valid code could lock its holder out. Accepting the aliases costs no entropy: each maps to one canonical character and the same hash.
- **Why the length rule for the prefix:** L now maps to 1, so `TLN` and `T1N` look the same after mapping, and a body can start with `T1N`. Stripping a `T1N` start only from 15-character input keeps a 12-character body that starts with it intact.
- **Why ASCII only:** `str.upper()` maps some non-ASCII characters into the alphabet (U+017F long s becomes S), so a non-canonical string was accepted as a valid code. No security impact (same hash), but the format rule was not enforced. Non-ASCII whitespace (no-break space) is now rejected too; codes come from the CLI as plain ASCII.
- **Alternative:** keep strict decoding (simpler, hostile to typos); NFKC-normalize instead of rejecting (accepts more lookalikes, which is the opposite of the goal).

---

# Decision: Account deletion, session cookie flags, Origin check (M10)

- **Date:** 2026-11-03
- **Hard delete:** `POST /api/v1/account/delete` removes the user, their applications, interviews and sessions for good. Right-to-erasure style (the applicable law is the Philippine Data Privacy Act): a soft delete would keep personal data we have no reason to hold, there is nothing to restore, and the data is one user table plus rows that cascade from it. No email is sent.
- **POST, not DELETE:** some proxies and clients drop or reject a body on DELETE, and this call must carry the password.
- **403, not 401, for a wrong password:** the frontend treats 401 as "session expired" and sends the user to login. A wrong password on a live session is "forbidden", not "not authenticated". Same bcrypt path as login (`verify_password`; over 72 bytes or empty is just a wrong password, no 500).
- **Rate limit:** `account-delete:user:<id>` (5 / 15 min) and `account-delete:ip:<ip>` (10 / 15 min), via `enforce()`, committed before bcrypt (record-before-verify, like login). On success the user's rows are deleted with the account, so a correct password leaves nothing in the user budget; the IP row stays, like login.
- **One transaction, locked:** `SELECT ... FOR UPDATE` on the user row, then one `DELETE FROM users`. Applications, interviews and sessions go through FK cascades (no per-row deletes). Two simultaneous deletes: the loser waits for the lock, finds no row and gets 401. Without the lock it would match zero rows and answer 204 for an account it did not delete (test: `test_delete_waiting_on_a_concurrent_delete_gets_401_not_204`).
- **`sessions.user_id` ON DELETE CASCADE (migration `d4e8a2c61f07`, plus index):** it was the only FK to `users` with no action. The database removing sessions with the user means a login racing a delete cannot leave an orphan row; the login's session insert fails its FK check once the delete commits, and `/login` answers the generic 401 instead of a 500. `invite_codes.used_by_user_id` is already `SET NULL`: the code stays used.
- **Email rate-limit rows are deleted on erasure:** `login:email:<sha256>` keys are derived from the email, so they are personal data. They are removed in the same transaction. Rows keyed by IP stay (not tied to an account).
- **Re-signup:** the same email may sign up again after deletion, but only with a new invite code; the old code stays spent. The old account stays deleted even if the person gets a new code.
- **Cookie flags:** one helper (`app/auth/cookies.py`): HttpOnly, SameSite=Lax, Path=/, no Domain, Secure from `COOKIE_SECURE` (default true), Max-Age = session lifetime (30 days). With Secure on the name is `__Host-session_token`, a prefix browsers accept only with Secure, Path=/ and no Domain, so a sibling subdomain cannot plant or overwrite it. Without Secure the plain name `session_token` is used (local http). Logout and account deletion clear with identical attributes. `SameSite=None` is used nowhere. Changing the name logs everyone out once; nothing was deployed yet.
- **Next.js proxy, not SameSite=None to onrender.com:** the frontend (Vercel) proxies API calls through Next.js rewrites, so the browser only talks to the Vercel origin and the cookie is first-party there. Calling the Render API directly would make it a third-party cookie, which needs `SameSite=None; Secure`, is blocked or partitioned by Safari, Firefox and increasingly Chrome, and removes the Lax protection against CSRF. Rejected on both counts.
- **Origin rule (all of POST/PUT/PATCH/DELETE, login and signup included):** `Sec-Fetch-Site: cross-site` is 403; an `Origin` header not in `ALLOWED_ORIGINS` is 403 (including the literal `null`); safe methods are never checked. `ALLOWED_ORIGINS` is a comma list (default `http://localhost:3000`); entries are trimmed, lowercased, lose a trailing slash, blanks are dropped; a wildcard fails startup. No CORS middleware exists or is added.
- **Missing Origin is allowed:** browsers always send Origin on a cross-origin POST, so a request without it is curl, a script or a server-to-server call. Those do not carry a victim's ambient cookie, so there is nothing to forge. Requiring Origin would break tests and tooling and add no protection. SameSite=Lax on the cookie is the second layer.
- **Alternative:** a CSRF token (needs state and frontend work, more than a personal tracker warrants); soft delete with a purge job (keeps data longer, needs a scheduler); explicit `DELETE FROM sessions` instead of the cascade (an orphan or FK error is possible under a concurrent login).

---

# Decision: PR #17 review fixes (Origin check, config parsing)

- **Date:** 2026-11-03
- **Sec-Fetch-Site: same-origin skips the allow-list:** this changes the M10 "Origin rule". The Swagger UI at `/docs` is served by the API, so its POSTs carry the API's own Origin (`http://localhost:8000`), which is not in `ALLOWED_ORIGINS`; every write from `/docs` got 403. `same-origin` is set by the browser (a page cannot forge it), and it means the request came from the API's own origin, which is trusted by definition. `cross-site` is still 403; `same-site`, `none` or no header still go through the Origin allow-list. Alternative: add the API's own origin to `ALLOWED_ORIGINS` (has to be kept in sync per environment, and the API does not know its public origin behind a proxy).
- **ALLOWED_ORIGINS entries are validated at startup:** each must be `scheme://host[:port]` with scheme http or https and no path, query, fragment or user info (a trailing `/` is tolerated). Entries are lowercased and the default port is dropped (`https://x.com:443` becomes `https://x.com`), because browsers omit it in `Origin`. A bad entry fails startup naming `ALLOWED_ORIGINS` and the entry. Reason: `talaan.vercel.app` (no scheme) or `https://x.com/app` never matched any Origin, so every browser write got 403 in production with nothing logged.

---

# Decision: F4 frontend auth wiring

- **Date:** 2026-11-03
- **Next rewrites, not route handlers:** `next.config.ts` rewrites `/api/:path*` to `${BACKEND_URL}/api/:path*` (default `http://localhost:8000`; set `BACKEND_URL` in Vercel at deploy, it is read at build time). The browser only talks to the Next origin, so the session cookie is first-party and there is no CORS. Checked locally with an echo backend: `Set-Cookie` reaches the browser as HttpOnly, SameSite=Lax, Path=/, host-only and is invisible to `document.cookie`; the backend sees `Origin: http://localhost:3000`, `Sec-Fetch-Site: same-origin`, the `Cookie` header and `X-Forwarded-Host`, and no `X-Forwarded-For`. With the real backend a hostile `Origin` or `Sec-Fetch-Site: cross-site` through the rewrite is 403. Alternative: route handlers doing server-side `fetch` (no `Origin` reaches the API, so SameSite=Lax would be the only CSRF layer, and every endpoint needs a handler). Consequence recorded in ROADMAP as an M11 blocker: the API sees one client IP behind the rewrite.
- **`proxy.ts`, optimistic and never redirecting away from `/login`:** Next 16 renamed `middleware.ts` to `proxy.ts` (checked in the installed docs). It only tests that a cookie named `session_token` or `__Host-session_token` exists on a private path (else 307 to `/login?next=<path>`). It does not validate the cookie: that needs a DB round trip and the API is the authority. A stale cookie therefore passes the proxy, the first API call answers 401, and the fetch wrapper sends the user to `/login?expired=1&next=...`. The proxy never redirects `/login` or `/api/*` and the login page treats a `/me` 401 as "show the form"; if the proxy sent users from `/login` to the app on cookie presence, a stale cookie would loop `/login` <-> `/applications`. Alternative: validate in the proxy (slow, couples it to the DB). The installed testing helper is still named `unstable_doesMiddlewareMatch`.
- **401 handling in one place:** `request()` (`src/lib/http.ts`) sends a 401 to `/login?expired=1&next=<path+search>` unless `redirectOn401: false` (login, signup, logout, and the login page's own `/me` probe, where a 401 is an answer). The redirect promise never settles so the caller does not flash an error while the page is replaced. It does nothing on `/login` (no loop). Mock `api.ts` calls are untouched until F5.
- **`next` validation:** `safeNext()` accepts only a same-origin relative path: one leading `/`, not `//`, no backslash anywhere, no control characters, resolves to the same origin, and is not `/login...`. Anything else becomes `/applications`. Used by the login success path and the login-page probe. Alternative: an allow-list of routes (breaks when routes are added).
- **Sign-up logs in itself:** the API's `/signup` sets no cookie, so after a 200 the form calls `/login` with the same credentials. The password lives only in the submit handler's locals for those two calls. If that login fails, the form switches to Log in with the email kept and the notice "Account created. Log in to continue.". Error mapping is per field (invite 400 on the invite field, "Email already exists." on email, 422 per field); this amends DESIGN 8.1, which asked for one generic banner (the API already reveals email existence only to invite-code holders, M9).
- **Delete flow:** two steps in one dialog: what is lost, then type the account email (trimmed, case-insensitive) plus the password. The destructive button needs both. 403 and 422 show "Incorrect password." on the password field and keep the dialog open (the password is cleared); 429, 503 and network errors show a banner in the dialog; 401 goes through the session-expired flow; 204 goes to `/login?deleted=1` with `router.replace` and `refresh`. Busy disables Cancel and the button and blocks Escape (existing `Dialog` busy semantics); a ref guard blocks a second submit. Logout does `router.replace('/login')` plus `refresh`, and the e2e script confirmed Back lands on `/login`.
- **No browser storage for auth:** no tokens or user data in localStorage or sessionStorage (the session cookie is HttpOnly); the account screen holds the user in component state only.
- **No new dependencies:** `fetch`, `URL` and React only (no axios, SWR, zod or MSW). Playwright scripts under `frontend/scripts/` are run by hand with Playwright resolved from `NODE_PATH`, not added to `package.json` or CI.

---

# Decision: F5 applications on the real API

- **Date:** 2026-11-03
- **Server-side status filter with Load more, not one fetch filtered on the client:** `GET /applications` pages at 20 by default and **at most 100** per request. Fetching once and filtering in the browser would silently cut off anyone past 100 rows and give wrong tabs and a wrong empty versus no-match answer. So each status tab is its own request (`?status=<tab>&limit=50&offset=N`), `total` in the response decides "No applications yet." (All, total 0) against "No applications with this status." (a tab, total 0), and a "Load more" button appends the next 50 (hidden once `items.length >= total`, de-duplicated by id). This also removes the old second request that learned the overall total. Alternative: loop over pages up front and filter locally (instant tabs, but N requests on load and the same cap problem at any cap); rejected.
- **Cache and stale-while-revalidate:** an in-memory per-tab list cache (module state, never web storage). A cached tab shows at once while page 1 is refetched; the fresh page 1 replaces the entry, so pages the user had loaded are dropped (their offsets may have shifted). Limit: a row deleted elsewhere while the user paged can make Load more skip one row until the next refetch. Every create, edit and delete clears all tabs and the detail cache (the `api.ts` writes call `clearCaches()` themselves), and login, logout and account deletion clear it too, so one user's rows never reach the next user in the same tab. A response that lands after a clear is ignored.
- **Detail uses stale-while-revalidate:** a cached detail renders at once, Edit and Delete are disabled and the pane is `aria-busy` until fresh data lands. A write clears the cache, so after an edit the user sees a skeleton, never the old fields. The application and its interviews are separate requests: a failed interviews fetch shows an inline error with Retry and does not hide the application; a 404 on the application (missing or someone else's) is the not-found view. Interviews are fetched with `limit=100`; above that the pane says "Showing the first 100 of N interviews." (paging them is not worth a control).
- **`contact_email` stays out of the UI:** the API accepts it, but it is not in DESIGN section 2. It is read into the type, never sent (create and PATCH bodies list their fields by name).
- **Native date input:** `<input type="date">` gives a `YYYY-MM-DD` string that is sent and shown without a `Date` round trip, so no timezone can move the day. The server fills today (Asia/Manila) for a non-saved row with no date, on PATCH too, so on those statuses a cleared date comes back as today; the form's helper says so.
- **Work mode has no default:** the API requires it and a guess would be saved silently, so create starts with nothing chosen and "Choose a work mode." appears on submit. Status still defaults to Saved.
- **Validation counts code points:** Pydantic counts code points, `String.length` counts UTF-16 units, so a 200-emoji name would be rejected by a naive client. Rules use `[...s].length`; `maxLength` on the inputs is 2x the limit (a cap on typing, not the rule).
- **No optimistic updates:** a save waits for the server, then shows a toast and navigates with `router.replace` (Back never returns to the form); a delete uses `replace` too, so Back never lands on a deleted id. Edit sends a PATCH with only the changed fields; no changes means no request and no toast.
- **Dirty guard limits:** Cancel and the app-bar back arrow ask "Discard changes?" only when dirty. The browser Back button and the side and bottom nav links are not intercepted (client-side navigation gives no reliable hook in the App Router); a `beforeunload` handler, registered only while dirty and removed on save and unmount, covers reload and tab close. A 401 mid-form goes to `/login?expired=1&next=...` and the unsaved edits are lost; after login the form reopens pre-filled from the server.
- **Local scripts:** `frontend/scripts/{e2e,seed,screens}-applications.cjs` share `local-env.cjs`, which starts the API on the test database and `next dev` on free ports (never :8000 if busy), and on exit stops them, truncates the test database and prints that the dev database and a foreign :8000 process were not touched. Not in `package.json` or CI.

---

# Decision: F5 review fixes (cache version, Load more offset, write responses, 401 unload)

- **Date:** 2026-11-04
- **Supersedes:** the last sentence of the 2026-11-03 F5 cache bullet ("A response that lands after a clear is ignored"), which held for the list only. The detail had no such check, so a detail fetch in flight during a write could put pre-write data back in the cache.
- **Cache version:** `cache.ts` keeps a counter that `clearCaches()` bumps. Every list and detail request records `cacheVersion()` when it starts, and its response is neither stored nor applied if the version has changed by then. The effect's `live` flag alone is not enough: a response can land after the clear but before React re-renders and runs the cleanup. The detail also subscribes to `onCachesCleared`: it drops both results and refetches, so the cache-store effect never pairs an old application with new interviews.
- **404 evicts:** a 404 on the application or on its interviews removes that id from the detail cache (`dropDetail`), so a revisit shows the skeleton, not the deleted record.
- **Load more offset:** the list entry stores `nextOffset` = server offset + rows the server sent, not the de-duplicated `items.length`, and Load more shows while `nextOffset < total`. A page that adds no new row means the offsets shifted: Load more is withdrawn and page 1 is refetched, which replaces the entry. The 2026-11-03 limit still holds: a row deleted elsewhere can make Load more skip one row until the next refetch.
- **Write responses:** `createApplication` and `updateApplication` clear the caches as soon as the request succeeds and resolve to the row's id only (create reads `id` through `mappers.idOf`). A full mapping of a write response could fail after the server committed (a status this client does not know yet), and the form's "Try again" would then create a duplicate. The detail refetches and maps the row anyway. Alternative: map first and clear in `finally` (still an error banner on a saved row); rejected.
- **401 during unload:** `request()` sets a module-level "leaving" flag (`isLeavingForLogin`) before the 401 redirect, cleared on `pageshow` (bfcache restore). The form's `beforeunload` handler does not prompt while it is set, because "Stay" would cancel the redirect and leave the form on a save that never settles.

---

# Decision: F6 interviews (Philippine time, routes, no status automation)

- **Date:** 2026-11-04
- **Times are Philippine time only.** The input is a native `datetime-local`, labelled "Philippine time", always read as Asia/Manila (UTC+08:00, no DST), sent as `YYYY-MM-DDTHH:mm:00+08:00` and shown as PHT everywhere. Why: Talaan is for Philippine job seekers, and the alternative (the browser's zone) makes the same interview read differently on a laptop with a VPN, on a trip, or after a zone change; the API stores an instant, so nothing is lost by pinning the wall clock. `src/lib/pht.ts` uses only UTC getters and string rebuilding (never local getters, never `Date` parsing of a zone-less string); its tests switch `process.env.TZ` and CI also runs the whole frontend suite under `America/Los_Angeles`. Limit: someone interviewing in another zone has to convert by hand. Alternative: a zone selector per interview; rejected as scope nobody asked for.
- **Edit compares like with like.** The edit form builds its baseline from its own form values (API value shown as PHT, rebuilt with +08:00), so a UTC value with seconds, or notes with padding, never looks changed and is never sent. Only changed fields go in the PATCH; none changed means no request and no toast.
- **No automatic status change.** Saving an interview does not touch the application's status (a user may log a past interview on a `saved` row, or keep `applied` after a screening). Moving the status stays an explicit edit. Alternative: bump to `interviewing` on the first interview; rejected, a silent write the user did not ask for.
- **Routes, not a dialog.** `/applications/[id]/interviews/new` and `.../[interviewId]/edit` are full-screen forms in the app shell, the same shape as the application form (same dirty guard, 401 handling, `router.replace` back to the application so Back never returns to the form). This supersedes DESIGN 8.5's "dialog on tablet and desktop". Reason: one pattern, refresh and deep links work, `beforeunload` and the 401 `next=` already handle routes. The delete stays a confirm dialog.
- **Mode has no default.** The API requires it and a guess would be saved silently, so create starts with nothing chosen ("Choose an interview mode."), like the work mode in F5. Outcome defaults to Pending, the backend default; it is never null.
- **The backend's PATCH and DELETE are flat** (`/interviews/{id}`; only create and list are nested), so `updateInterview(id, initial, next)` and `deleteInterview(id)` take the interview id only. The edit page rejects an interview whose `job_application_id` is not the route's application (shown as not found).
- **Writes clear the caches first.** As in F5, every interview write calls `clearCaches()` as soon as the server accepted it, before the response is mapped, and resolves to the id only. A 404 on update or create also clears (something is gone elsewhere); a 404 on delete is success.
- **The F5 rule still holds: a cache clear means the skeleton, then fresh data**, so after an application or interview edit (a separate route, so a remount) the detail never shows pre-edit fields. The one exception is an interview deleted in place on the detail: the hook holds the page it is showing, drops the deleted row at once (and lowers the total) and refetches in the background, so the page neither blanks nor flashes "not found". The held copy lives in hook state only: it is dropped on an id change and on unmount, and when the DELETE fails.
- **Shared pieces:** `TextAction` is the one 44px text action (bar, xl detail header, interview rows; replaces `xlAction` and the duplicate in `BarAction`), `useLeaveGuard` the one `beforeunload` guard, `mapServerErrors` takes its field list as a parameter.
- **Local scripts:** `frontend/scripts/{e2e,screens}-interviews.cjs` on the same `local-env.cjs`; the e2e re-checks displayed and prefilled times in `America/Los_Angeles` and `Pacific/Auckland` browser contexts and watches for a "not found" flash around interview writes. Not in CI.

---

# Decision: interview delete keeps the page through the detail cache (supersedes part of F6)

- **Date:** 2026-11-09
- **Supersedes** the F6 bullet "The F5 rule still holds ..." on how an in-place interview delete keeps the page. The rule itself stays: a cache clear means the skeleton, then fresh data, and the in-place delete is still the one exception.
- **Decision:** after a confirmed interview delete (204, or 404 = already gone), the detail writes the page it shows, minus the deleted row and with the total lowered by one, into the detail cache with `setDetail`. The clear inside `deleteInterview` has already queued the refetch, so the first render after the clear takes the normal cached path (`refreshing: true`, Edit and Delete disabled) and the refetch replaces it. The held-copy machinery in `use-detail.ts` (`kept`, `holding`, `sawClear`, `latest`, `holdForInterviewDelete`, `dropInterview`, `releaseHold`) is gone.
- **Why it works:** the clear's state resets render in a later scheduler task; the code after `await deleteInterview(...)` runs in a microtask before that, so the cache already holds the post-delete page when React renders. The tests that guard this (row gone at once, no skeleton, no "not found", refetch still made) pass unchanged, and the local e2e watches the detail pane for a skeleton from the delete click on.
- **What changed in behavior:** only one corner. The held copy lived in hook state, so leaving the page before the refetch landed dropped it. The cached copy survives until the next clear or the refetch, so a revisit in that window shows the post-delete page at once (stale-while-revalidate) instead of the skeleton. It is never pre-write data: it is the server's state after the delete.
- **Alternative:** keep the held copy (about 50 more lines across the hook, the context and the detail, kept in sync by hand); rejected after code review item 6.

---

# Decision: interview edit baseline and year check (F6 review fixes)

- **Date:** 2026-11-09
- **Edit baseline from the server record.** Amends the F6 bullet "Edit compares like with like": the baseline is still in the form's own shape (PHT rebuilt with +08:00, trimmed), but it is built once from the server record (`toInterviewInput`, like `toApplicationInput`). A stored time the PHT input cannot show makes the edit page say "Couldn't load this interview." instead of opening a form that would fail on Save. A conversion error at submit shows the save banner; Save never does nothing.
- **Year check only on a changed time.** The API checks 1900-2200 in the offset it was sent in, so a stored instant can read as 2201 or 1899 in PHT. The form checks the year only when the time differs from the value it opened with, so such a row stays editable (a Notes-only edit sends only the notes). Create always checks. Alternative: clamp or rewrite the stored time; rejected, a silent change to data the user did not touch.

---

# Decision: client IP behind the Vercel rewrite (shared secret header)

- **Date:** 2026-11-09
- **Problem.** The browser reaches the API only through Vercel's `/api/*` rewrite, so the API's socket peer is always Vercel and the per-IP login and signup limits became ONE bucket for everyone. Resolves the 2026-11-03 (F4) blocker; option (a) there.
- **What Vercel forwards (docs, not yet captured on a live deploy).** For an external rewrite Vercel sends `x-real-ip` and `x-forwarded-for` (the visitor's public IP, overwritten so a client cannot forge them), plus `x-forwarded-host` and `x-forwarded-proto`. Sources: vercel.com/docs/headers/request-headers and vercel.com/docs/routing/rewrites. Render then puts Cloudflare and its load balancer in between; its docs do not say whether it appends to or replaces an incoming `X-Forwarded-For`. So the right-most XFF hop on Render is most likely a shared Vercel egress address, and any left-hand value is attacker-controlled when the `onrender.com` URL is called directly. Not usable as the limiter key.
- **Chosen.** `frontend/src/proxy.ts` performs the `/api` rewrite itself (`NextResponse.rewrite` with `request.headers`; `next.config` `rewrites()` cannot add request headers, so that block is removed). With `PROXY_SECRET` set it adds `X-Talaan-Client-IP` (from `x-real-ip`) and `X-Talaan-Proxy-Secret`, and it ALWAYS deletes client-sent copies of both. The API (`rate_limit._proxy_header_ip`) trusts the IP header only when `PROXY_SECRET` is configured and the request carries exactly one secret header that matches (`hmac.compare_digest`) and exactly one parseable IP value; otherwise it ignores both headers and falls back, never raising. IPv6 is still bucketed to /64. `PROXY_SECRET` must be at least 32 characters (`openssl rand -hex 32`).
- **TRUST_PROXY stays, unchanged.** Precedence: valid secret header, then `TRUST_PROXY` (right-most XFF), then the socket. Production sets `PROXY_SECRET` and `TRUST_PROXY=false`. Direct callers of the Render URL carry no secret and share the load-balancer socket bucket; that bucket is separate from every real user's, so they cannot lock Vercel users out. Alternatives rejected: (b) looser per-IP limits (weakens the limits for everyone), (c) another host (not free).
- **Proxy on every `/api` request, on purpose** (code review of PR #21, item 8, rejected). The matcher sends all of `/api` through `proxy.ts`, not only login, signup and account delete. That gives one owner for forwarding: a narrowed matcher plus `rewrites()` for the rest would quietly put a future rate-limited endpoint in the shared Vercel bucket. Cost: one proxy invocation per API call (latency, Vercel usage), accepted. Check Vercel usage once after the first week (docs/DEPLOY.md).
- **Limit.** Anyone who learns the secret can name any IP. It lives only in Render and Vercel env vars; rotate by changing both. It is not an origin lock: the API still answers requests that skip Vercel (backlog line in ROADMAP).
- **Evidence.** Local check through `next dev` to an echo backend: the secret and `x-real-ip` arrive as `X-Talaan-Client-IP` and `X-Talaan-Proxy-Secret`; spoofed copies are replaced (with the secret) or removed (without it). The real Vercel and Render header shapes still have to be confirmed in the F7 smoke test.

---

# Decision: production mode (docs off, refuse insecure config)

- **Date:** 2026-11-09
- `ENVIRONMENT` is `development` (default, also blank) or `production`; anything else fails startup. Production turns off `/docs`, `/redoc` and `/openapi.json` (the Origin check trusts `Sec-Fetch-Site: same-origin`, so Swagger on the API origin could call every write route).
- `app/main.py` refuses to import in production if `config.production_problems()` is not empty, and lists every problem at once: `COOKIE_SECURE` not true, `BCRYPT_ROUNDS` below 12 (it only warned before), `PROXY_SECRET` missing, `ALLOWED_ORIGINS` unset or blank, or listing a local (`localhost`, `*.localhost`, or any loopback or unspecified IP checked with `ipaddress`: `127.0.0.0/8`, `0.0.0.0`, `[::1]`, `[::]`, and their IPv4-mapped IPv6 forms) or non-https origin. The check reads the parsed `ALLOWED_ORIGINS` (the same list the Origin check uses); equal to the local default means unset.
- The check is in `main.py`, not at config import, so `python -m app.admin` and `alembic` still work with only `DATABASE_URL` (the purge workflow and the migration step need that). Alternative: validate at config import; rejected for that reason.

---

# Decision: purge job (admin CLI, GitHub Actions)

- **Date:** 2026-11-09
- `python -m app.admin purge` deletes `rate_limit_events` older than a fixed 7 days (`config.MAX_WINDOW_SECONDS`) and sessions with `expires_at <= now`. This resolves the M11 blocker: both tables were only pruned when the same key or token came back.
- **Fixed cutoff, not the API's windows.** The workflow runs with only `DATABASE_URL`, so a cutoff computed from its own `*_WINDOW_SECONDS` would use the defaults (1 hour) while Render may run longer windows, and purge would delete events the limiter still counts. Instead config refuses any `*_WINDOW_SECONDS` above 7 days at startup (every environment), and purge always keeps 7 days. Alternative: pass the windows to the workflow too; rejected, two copies of the same settings drift.
- **Beside the API.** `DELETE ... WHERE id IN (SELECT ... ORDER BY id LIMIT 1000 FOR UPDATE SKIP LOCKED)`, one commit per batch, until a batch is short. No table or advisory locks. Purge itself never waits: a row another transaction holds is left for the next run, and a test (a second connection holds a row) fails if `SKIP LOCKED` is removed. The API can wait briefly: a write to a row the current batch holds (the limiter pruning an old event while it holds its advisory lock, a logout or `get_current_user` deleting an expired session) blocks until that batch commits. Each batch is a sequential scan because the cutoff columns have no index, so the wait grows with table size; at this scale it is milliseconds, once a day. Rows older than every window cannot change a limiter count.
- **Invite codes are not purged.** They are created by hand (tiny volume), `list-invites` shows expired and used codes as history, and a used row records which user took the code. Deleting them saves nothing and loses that trail.
- **Scheduling.** `.github/workflows/purge.yml`: daily at 03:17 Manila plus manual dispatch, using the `DATABASE_URL` repository secret (Neon's direct, unpooled string). Cutoff columns have no index, so a batch scans the table; add one if it ever gets slow (`ponytail:` comment in `app/admin.py`).

---

# Decision: P1 polish (status select, status change, logo link, slow start, cache scope)

- **Date:** 2026-11-09
- **Select over tabs.** Ten tabs scrolled sideways on a phone and hid the active one. One native select (the 6.2 component) is reachable by keyboard and touch without custom code. Alternative: keep tabs and add a "more" menu; rejected, two controls for one job.
- **Status change = radio group plus a confirm button, not one tap.** Arrow keys move native radios, so one tap per status would PATCH on every key press for keyboard users. Alternative: one tap on a list of buttons; viable for touch only.
- **F5 cache rule still holds: only data the server sent after the write is cached, never what the client assumed.** The in-place status change is a second exception beside the interview delete (2026-11-09, "interview delete keeps the page through the detail cache"): right after the PATCH succeeds (caches cleared first, as for every write) the detail cache gets the application the server returned, so the page shows the new status and any `date_applied` the server filled in without a skeleton; the background refetch then replaces it. The PATCH sends `{status}` only, never a date. A response that cannot be mapped falls back to the normal skeleton and refetch; a failed PATCH writes nothing. The interviews part of the entry is the page already on screen (a status change cannot alter interviews).
- **Cache writes are atomic.** Each cache operation (`clearCaches`, `clearDetail`, `replaceDetail`, `storeApplication`) sets the new state and then notifies its listeners in one synchronous call, so the first render after a write already sees the replacement. The first P1 version wrote the replacement from the screen after an `await`, which worked only because that continuation ran before React's render (PR #23 review).
- **Waking-up line on the applications screen: first load only.** It shows only while nothing has loaded in this tab yet (`loadedOnce`), never for a reload after a cache clear, when the API is plainly awake. From 1280 it sits inside the h-dvh list pane so it never makes the page scroll; below 1280 it stays above the screen.
- **Interview writes clear only that application's detail cache.** An interview write changes no list field, and the list is ordered by `created_at`, so the list cache stays valid and the list pane no longer flashes a skeleton. Login, logout, account deletion and every application write still clear everything; an interview write that gets a 404 also clears everything (the application may be gone). Alternative: keep the global clear; that was the skeleton flash in the backlog.
- **Waking-up line after 3 seconds.** The free-tier API measured 19 s cold. A line under 3 s would flash on every normal load. Threshold is a constant, not an env setting.
- **Logo links to `/applications`** (filter cleared), not to `/`, which only redirects. Not a link on the login band, where there is nowhere to go.
- **Design doc corrected to v2.3:** 7 said the application form is a dialog on tablet and desktop; it has always been a full-screen route.

---

# Decision: status change patches every cache under a list epoch (supersedes a P1 bullet)

- **Date:** 2026-11-10
- **Supersedes** the 2026-11-09 P1 bullet "F5 cache rule still holds" on the status change. That bullet says the caches are cleared first and a background refetch replaces the detail. The code no longer does that: since the first PR #23 review, a status change clears nothing and writes the server's row into every cache (`storeApplication`). The old bullet stays as written because this log is append-only; this entry is the current rule.
- **Patch in place, no refetch.** The PATCH response is the server's row after the write, and a status cannot change interviews, so the detail takes the row as fresh data. Every cached list is patched (the order, `created_at desc, id desc`, never depends on status). At 1280 the list pane keeps its rows, its Load more pages and its scroll. Alternative: clear and refetch; rejected, because a list refetch replaces the entry with page 1, which drops the loaded pages and the scroll, and costs a request on a possibly cold backend. The F5 rule still holds: only data the server sent after the write is cached.
- **`patchList` is derived from each list's own rows, and drops instead of guessing** (review round 2, findings 2 and 4). A status list that holds the row under another status loses it (`total` and `nextOffset` - 1), whatever the screen's `from` says (another tab may have moved it). The new status's list replaces a held row, and inserts a new one only inside the held rows or into a complete list. When the row would sit beyond the cursor of an incomplete list (new status, or `from` not holding it), the list is dropped and refetched: whether the server's `total` already counts the row cannot be known. Applying the same patch twice changes nothing.
- **List epoch and status-write window** (review round 2, findings 1, 2, 3, 6). One counter, `listEpoch`, is bumped by `clearCaches`, `storeApplication` and `beginMove`. A count of status writes in flight goes up in `beginMove` before the PATCH and down in `endMove` in its `finally`. A list response is stored only when its stamp is unchanged and no status write is in flight (`listFresh`). Otherwise it waits for `listsSettled()` and is asked again: page 1 restarts; Load more retries once from the patched cursor and then offers the button again. It is never dropped silently. The window matters because a page the server answered after the commit can land before the PATCH response, and `patchList` would then apply the change to it twice. One epoch, not one per list: only one list hook is mounted, and a filter not cached yet has no entry to bump. Cost: an unrelated list request in flight is re-issued too. A list dropped while on screen refetches at once. Rows are read only from the cache.
- **A status PATCH times out after 60 s** (`STATUS_TIMEOUT_MS`; `request()` takes a `signal`). Without a bound, a PATCH that never answers would hold the window open until a reload. The measured cold start is 19 s. No answer (timeout or network error) clears every cache, since the server may have committed.
- **The detail guards its application request with a hook-local counter, not `detailStamp`** (finding 7). A status change of the open id bumps it, so an application GET that started earlier cannot replace the server's new row. `detailStamp` would also drop a valid interviews request in flight, and nothing would re-issue it. The StatusDialog stays open while the detail refreshes, so a refresh during the PATCH no longer closes a busy dialog. The Change status button is still disabled while refreshing.
- **`changeStatus` resolves to nothing.** The caches are the result; the returned row was never read.
- **Correction (2026-11-10, review round 3, finding 6).** The `patchList` bullet above says "Applying the same patch twice changes nothing". That is wrong: `patchList` is not idempotent. A second application of the same patch drops an incomplete list of the old status, because the row is no longer held and may sit beyond the cursor. The list epoch (`listFresh`/`listStamp`) is what prevents a double patch. Pinned by a test in `tests/cache.test.ts`.
- **Update (2026-11-10, review round 3, finding 7).** `beginMove` no longer bumps `listEpoch`; only `clearCaches` and `storeApplication` do. A page landing during the PATCH is still refused by the in-flight count, and success and no answer still move the epoch. A PATCH that fails with a 4xx or 500 changed nothing, so a list page sent before it is stored as is instead of being re-issued. `moveState()` is no longer exported; tests observe the window through `listsSettled()`.
- **Update (2026-11-10, review round 3).** No answer for a status PATCH now also covers a gateway 502, 503 or 504 (the proxy gave up; the backend may still commit): every cache is cleared. A 2xx whose body read the timeout cut off (`ApiError.httpOk`) counts as saved: caches cleared, "Status updated.". Login, logout and account deletion call `resetCaches()`, which also ends every status window (a PATCH answered 401 never settles, so its `endMove` never runs); plain `clearCaches()` leaves the window alone so an overlapping PATCH keeps it. Deferred to the ROADMAP backlog: findings 1, 3 and 9.

---

# Decision: F8 interviews agenda, .ics download and import guide

- **Date:** 2026-11-11
- **Agenda first, no calendar grid.** The question a job seeker asks is "what is coming up", so the screen is a list grouped by Philippine day (Upcoming oldest first, Past newest first), not a month grid, which needs layout and a lot of empty cells for a handful of events. Alternative: a month view; left out on purpose (a grid is a later, optional view of the same endpoint).
- **A third navigation destination, `Interviews`,** not a tab inside Applications: the data is across applications and the deep link `/interviews` must work. DESIGN.md is v2.4 (sections 2, 6.5c, 6.6, 6.7, 6.8c, 7, 8 and the Don'ts). The 88px rail fits three items (checked at 768 in `e2e-agenda.cjs`); the 2026-11-02 backlog worry was about a longer label.
- **`GET /api/v1/interviews?when=upcoming|past`**, same page shape as `GET /applications`. `when` is required (no default), so a client cannot silently get the wrong half. Upcoming is `scheduled_at >= now`: an interview exactly at now is still upcoming. Ties break on `id` in the same direction as the time, so paging is stable. Items carry the existing names `job_application_id`, `company` and `job_name` (not `application_id` and `job_title`): every other payload and `types.ts` already use them and a second id field would be redundant.
- **No migration.** The query filters on `job_applications.created_by` and joins on `interviews.job_application_id`, both indexed, and one user has few interviews. A global `interviews(scheduled_at)` index would not help a per-user filter; if one is ever needed it is `(job_application_id, scheduled_at)`. Production deploy order: nothing for Neon; the Render API with the new route should be live before or with the Vercel frontend (otherwise only the Interviews screen shows its error and Retry).
- **Agenda cache rule: clear it.** The agenda cache is dropped, and its version bumped, by `clearCaches()` and by `clearDetail()`/`replaceDetail()`, so every interview create, edit and delete, every application create, edit and delete, any 404 on a write, a status write with no answer, and every auth event (`resetCaches()`) leaves it correct. A status change keeps it: a row shows no status and a status change cannot alter the company, job title or interview fields. Alternative: patch the cached rows. Rejected: interview writes return only an id, and an edited time can move a row between Upcoming and Past or onto another page, so a patch needs the whole ordering logic for no visible gain. A response requested before a clear is dropped (`agendaVersion`), and the tab refetches.
- **The `.ics` is built in the browser** (`src/lib/ics.ts`, pure, no request, no dependency). One VEVENT; the start is the stored instant written in UTC (`Z`), so no VTIMEZONE is needed and it is the same moment in any calendar and device zone. **One hour is the default duration**: the app has no duration field and adding one is a schema change this milestone does not need. CRLF, folding at 75 octets between code points, escaping of backslash, semicolon, comma and newlines.
- **No notes in the file.** Notes are private and can be long; the description holds only the mode, the interviewer when present and a link to the application.
- **UID is `talaan-interview-<id>@talaan`,** a constant suffix and not the origin host (review of the F8 plan), so a later domain change does not break de-duplication when a file is imported again. Pressing "Add to calendar" twice gives two identical files and a calendar treats them as one event, so there is no guard.
- **A one-time copy, not a feed.** There is no subscription URL and no API token (out of scope). The import guide says so in its first line: if an interview changes in Talaan, download a new file and delete the old event first. A calendar does not update an imported file by itself.
- **The guide lists only steps that were checked** against the vendors' help pages on 2026-11-11: Google Calendar (computer only; the phone app cannot import files), Apple Calendar on a Mac, Outlook on the web and classic Outlook for Windows. Not listed because the vendor pages could not be verified: opening the file directly on an iPhone or an Android phone, and the new Outlook for Windows. Differences from the first draft for Google: the file must end in `.ics`, the menu item is spelled "Import & Export", and the destination calendar defaults to the main calendar.
- **Empty state:** a Secondary "Go to applications", no primary button (an interview is added from an application). The `?when=past` tab lives in the URL. The detail's back arrow still goes to `/applications` (see the ROADMAP backlog).

---

# Decision: F8 review round 1 (agenda as_of, guide, toast)

- **Date:** 2026-11-12
- **`as_of` pins the upcoming/past boundary across pages** (finding 1). `GET /interviews` paged with a plain offset over `scheduled_at >= now`, and now moves: an interview passing between page 1 and Load more shifted the offsets, so Upcoming skipped rows and Past repeated them. The endpoint now takes an optional `as_of` (ISO 8601 with an offset; pydantic `AwareDatetime`, so a naive or unparseable value is the standard 422) and echoes the instant it split at. Page 1 sends none and gets the server's now; every Load more of the same list sends page 1's `as_of` back; a tab switch or page-1 refetch starts again without it. Past uses the same `as_of`, so it no longer repeats rows either. The client builds the query with `URLSearchParams`, since a raw `+08:00` decodes to a space (that case is 422, never misread). Alternative: keyset (cursor) pagination on `(scheduled_at, id)`; rejected for now: it changes the page contract both clients share for one edge case that one extra parameter fixes, with no schema change and the same indexes. A row created or deleted between pages can still shift the offsets; the existing de-dup and the "no new row: refetch page 1" path cover that, as for applications.
- **Every visit to an agenda tab is a new request generation** (finding 3). A tab switch bumps the hook's tick, so `Upcoming -> Past -> Upcoming` never reuses a key and a response from an earlier visit is dropped. Load more's busy flag is per tab.
- **The import guide stays open when the last upcoming interview passes** (finding 4). Only its trigger follows "has an upcoming interview"; closing it after the trigger has gone moves focus to the Interviews heading.
- **The download toast says "Calendar file created."** (finding 7), not "downloaded": the page builds the file and clicks a download link but cannot know a file was saved (iOS Safari opens a calendar preview, and a browser can block the download). Supersedes the toast text in the 2026-11-11 F8 entry and DESIGN.md v2.4 6.6.
- **Guide steps re-checked 2026-11-12** (finding 6, not reproduced). Microsoft's classic Outlook page does end with "Select Open as New" (the file opens as another calendar under Other Calendars), so that step stays. Apple's File > Import ends with an Import button, which our step now names.
- **Deferred to the ROADMAP backlog:** finding 8 (SEQUENCE/LAST-MODIFIED), finding 9 (device clock on the detail vs server clock on the agenda) and the `use-agenda`/`use-list` consolidation (finding 10 got tests only).

---

# Decision: F9 month calendar view for interviews

- **Date:** 2026-11-12
- **A second view of the Interviews screen, not a new destination.** `/interviews` gets a "View" switch (Agenda, Month) kept in `?view=month`; the month is `?month=YYYY-MM` and the selected day `?day=YYYY-MM-DD`. Navigation stays at three items. Read-only: no drag, no adding from a day, no week or day views, no application dates in the grid (interviews only). DESIGN.md is v2.5 (6.13, 8.8, sections 7 and 10).
- **A separate path, `GET /api/v1/interviews/calendar?from=&to=`,** not a mode of `GET /interviews`. The answer has another shape (`truncated`, echoed `from`/`to`; no `limit`, `offset` or `as_of`), and one path would need a union response model and hand-written mode logic in place of FastAPI's own 422 for a missing `when`, which F8's tests rely on. The route is declared before `/interviews/{interview_id}` (a test proves `calendar` is not read as an id). The two modes still do not mix: `when`, `limit`, `offset` or `as_of` on the calendar route is 422, as is a missing bound. Alternative considered: one path with `when` optional. Rejected for the reasons above.
- **Range rules.** `from` and `to` are `YYYY-MM-DD` (ASCII digits only, a real day), years 1900-2200 like the interview form, `from <= to`, at most 62 days inclusive (the grid asks for at most 42). The range is the UTC instants `[from 00:00 PHT, to + 1 day 00:00 PHT)` with the fixed +08:00 offset (PHT has no DST), so 23:30 PHT and 00:30 PHT the next day are different days whatever the server zone. Order `scheduled_at`, `id`.
- **Capped, not paged: 200 rows and `truncated`.** A month of a job search is a few dozen interviews; the grid needs all rows of a range to tint days, which a cursor cannot give. `total` counts every match and `truncated = total > 200`; the view says so in an inline banner and a day's count can then be low. Alternative: raise the cap. Not needed until someone has more than 200 interviews in six weeks.
- **No migration.** Same join and indexes as the agenda (`created_by`, `job_application_id`); one user has few interviews, so a `scheduled_at` index would not help.
- **The whole visible grid is requested** (leading and trailing days of the neighbouring months included, clamped to 1900-01-01..2200-12-31), so those days show their markers. One cache entry per range (`getCalendar`, key `from/to`).
- **Cache rule: exactly the agenda's.** Ranges are dropped inside `dropAgenda()` and share `agendaVersion()` as their stamp, so they clear on interview create/edit/delete, application create/edit/delete, any 404 on a write and every auth event, and survive a status change. A response requested before a clear, or for a range no longer shown, is dropped (`use-calendar.ts`, own state; `use-agenda`/`use-list` untouched).
- **Every URL change from the month view uses `router.replace`** (view, month, day), like `?when=` and `?status=`, so Back leaves the screen instead of stepping through months. Checked in a real browser: Back after several month moves lands on the page before `/interviews`.
- **Focus moves, selection is explicit (date-grid pattern).** Arrows, Home, End, PageUp and PageDown move focus (the one tab stop follows while focus is inside the grid, and returns to the selected day when it leaves); Enter, Space and click select. A move past the grid, or a Page key, asks for another month and focus lands on the target day once the new grid has it. The grid is never unmounted while loading (loading shows it without markers, `aria-busy`), so the focused day button keeps focus. Day buttons are rebuilt when a day changes rows, so focus is restored after moves and clicks. Keys pressed before the month has changed start from the day the previous key asked for (found by the real-browser run).
- **Selected day = `color-primary` fill, inverse text** (the pair of the selected segment); tint plus a 600 number = has interviews; a 1px primary border = today (a border, so it never competes with the focus ring). No dots, count badges or pills; no new color. Neighbouring-month days are dimmed but interactive (selecting one moves the view to its month).
- **Width (design decision):** the agenda stays 640 at every width; the month view is 640 below 1280 and 960 from 1280 so a cell can show two `2:00 PM · Company` lines and `+N more`.
- **The truncated notice uses the error banner,** because rows are missing from the view (6.10 defines no other banner).
- **Not done:** year-jump keys, dragging, an interviews subscription feed, a lower cap on the grid request. Playwright note: the e2e and screenshot scripts ran with Playwright 1.64.1 and the 1243 chromium build.

---

# Decision: F10 follow-up list

- **Date:** 2026-11-16
- **Only `applied` counts.** `saved` means the application has not been sent yet, so there is nothing to follow up. Every other status means the employer has answered (screening through rejected) or the user has closed the application (withdrawn, ghosted), so there is nothing left to chase. Alternative: include `screening`. Rejected: it is a reply, and the list would stop meaning "no word yet".
- **`updated_at` is not used.** Any edit, even a typo fix in the remarks, would reset the idle clock and hide a quiet application. Last activity is the later of `date_applied` and the latest past interview. A row with an upcoming interview (`scheduled_at >= now`) is excluded, the agenda's boundary.
- **Days are PHT days, computed in Python.** `date_applied` is a calendar date the user typed in Philippine time, and the app's other day logic (the month calendar) already uses PHT. `today` comes from `_now()` converted to Asia/Manila in Python and interview and `created_at` instants are cast with `timezone('Asia/Manila', ...)`, so the server's and the database session's time zones never matter. Alternative: UTC days. Rejected: an evening application in Manila would count as the next day's.
- **No migration and no `as_of`.** The query reads `created_by` and `job_application_id`, both indexed, and one user has few interviews. Through the clock alone, a row joins the list only at the end of the order (a joiner's last activity is exactly `today - days`, the newest allowed), so a clock crossing PHT midnight between pages appends rows and never shifts an earlier offset. Writes (a status set back to applied, a deleted upcoming interview, an edited `date_applied`) can add a row anywhere, and the client drops its cached follow-up list on every such write; a pinned `as_of` would add a parameter for no gain. Accepted tradeoff: a page fetched after midnight shows `idle_days` one higher than page 1. Rows leave only through writes, and the client drops its cached list on those.
- **`days` outside 1..90 is 422, not clamped.** A clamped value would answer a question the caller did not ask and hide a client bug (the same reasoning as the 62-day calendar range). Non-integers are 422 for the same reason.
- **`follow_up` cannot combine with `status`, and `days` needs `follow_up=true`.** The follow-up list is defined as `status = applied`, so a second status filter would either contradict it or be redundant. Mixing modes is 422, as on the calendar route.
- **Cache rule: drop, never patch.** Whether a row is in the follow-up list depends on server data (the clock, interviews, `date_applied`), so the client cannot decide it locally. The follow-up list is dropped on any application write, any interview write, any status change and any auth event, and refetched. Alternative: patch the cached rows. Rejected for the same reason as the agenda cache (2026-11-11): the patch would need the whole membership rule in the client.

---

# Decision: next 16.4.6 for two cache-leak advisories
- **Date:** 2026-11-18
- **`next` 16.4.3 → 16.4.6, exact pin.** `npm audit --omit=dev` flagged 16.2.0–16.4.4 for GHSA-mfr8-8qww-v76h and GHSA-vc7v-qv4w-wrv8 (moderate: data from one root param's `'use cache'` / `unstable_cache` entry served for another). 16.4.6 is the fixed, latest patch. The app does not use `'use cache'` or `unstable_cache` (no match in `frontend/src`), so it was not exposed, but the advisory blocks a clean audit. Bumped with `npm install --save-exact`, not `npm audit fix --force` or `next upgrade`, so only `next`, `@next/env` and `@next/swc-*` moved.
- **`eslint-config-next` stays at 16.4.3** (dev-only, not affected); aligning it is a separate change (Backlog in docs/ROADMAP.md).
- Checked: `npm ci && npm run build` exited 0 on the first run (the build on 16.4.3 exited 1 on the advisory check), and the route table and the `Proxy (Middleware)` line are unchanged. `npm run lint`, `npm run typecheck` and `npm test` (1000 tests, run three times, and once with `TZ=America/Los_Angeles`) pass, and `npm audit --omit=dev` reports 0 vulnerabilities. The six local e2e scripts (Playwright 1.64.1, chromium build 1243, API on `talaan_test`) all passed on the first run with no retry: auth 18, agenda 40, applications 75, calendar 42, follow-up 36, interviews 52 checks, 0 failures; every `/api` call goes through `src/proxy.ts`.

---

# Decision: URL-backed filter controls hold their own value; the URL follows
- **Date:** 2026-11-18
- **Rule.** A filter control whose state lives in the URL (the Status select) keeps its own chosen value in local state and calls `router.replace` once per change. A URL change to a value the control asked for since the URL last settled is one of its own replaces landing and is ignored, unless it is the latest one asked for. Any other URL value (first load, Back, a `?status=` link) is outside and wins. The state is adjusted during render, as in `use-list.ts`, so there is no effect and no extra render with the old value.
- **Why.** The select was controlled by the URL. After each arrow key React restored it to the old URL value until `router.replace` landed, so the next key stepped from the old option and fast arrows never got past one step. Next discards a pending navigation when a newer one starts, so a burst lands only on its last value; a replace that resolves early can still land in between, which is why the intermediate landing is ignored rather than followed.
- **Alternatives.** Resync on every URL change: snaps the select back when an intermediate replace lands (shown by a test). A queue of pending values, as `month-view.tsx` does: more state for a control with one writer. `useOptimistic` in a transition: reverts to the URL value as soon as the transition ends, so it depends on Next keeping the transition pending. A debounce or timer: delays the URL for no gain.
- **Scope.** The Status select only. The Agenda/Month and Upcoming/Past `SegmentedControl`s have the same pattern and are a Backlog line in docs/ROADMAP.md. Known gaps (four cases, see the 2026-11-18 line below): a Back landing on an earlier asked value; a late landing of an earlier replace after Down then Up; a burst a, b, a; a replace that never lands.
- **2026-11-18, after /code-review round 1 (PR #31).** Findings 1-4 (a Back landing on an earlier asked value; a late landing of an earlier replace after Down then Up; a burst a, b, a; a replace that never lands) are accepted as known gaps. Each is a transient mismatch of a few milliseconds that converges on the URL when the last replace lands, except a navigation that fails, which leaves the select on the chosen value until the next change or reload. Redesign options are rejected for now as more state than the problem: a sequence queue with a watchdog, and `startTransition` with `useOptimistic` (unproven in Next, because no source line shows what happens to the outer transition when a newer navigation supersedes it).

---

# Decision: Licence and friend-trial prep
- **Date:** 2026-11-18
- **MIT licence**, chosen by the owner (no alternatives discussed).
- **No-reset warning, not a reset flow.** The sign-up form shows a plain warning under the password field that there is no password reset. A reset flow is not planned for the trial.
- **`list-invites` shows who used a code.** It now prints `used_at` and the account name (`users.account_name`), or "(deleted)" when the user was removed. It never prints an email, a code or a hash.
- **README documents what is stored**, including that the invite note survives account deletion and that IP-keyed rate-limit rows stay about a week.
- **A1 admin page deferred** until after the friend trial. It will reverse the 2026-11-03 no-admin-endpoint rule, so it needs its own entry when built.

---

# Decision: Admin page for invites (reverses "no admin endpoint")
- **Date:** 2026-11-21
- **Decision:** This reverses "There is no admin HTTP endpoint" in "Invite-code signup (hashed, single-use, CLI-managed)" (2026-11-03) and the "A1 admin page deferred" lines of 2026-11-18. Admins can list, create and revoke invites over `GET`, `POST` and `DELETE /api/v1/admin/invites` and on the `/admin` page. The CLI stays and is unchanged.
- **Why.** The owner wants to create and track invites without a terminal and without pasting the production database string (docs/DEPLOY.md). Friends are being invited one at a time, and the CLI route is slow and puts the production string in a shell.
- **Who is an admin.** The `ADMIN_EMAILS` setting (comma separated, trimmed, case-insensitive), compared with the session user's current email on every request, so changing an email or deleting the account takes effect at once. Unset or empty means the feature is off, and production still starts. `is_admin` on `/me` and signup is computed from the same setting and only decides whether the UI shows the link.
- **Safeguards.**
  - Every route returns 404 (FastAPI's own unknown-route body) to a logged-in non-admin, and 401 without a session.
  - Creating needs the caller's password again (403 on a wrong one, not 401), and is rate limited per user and per IP (10 per hour each, `ADMIN_INVITE_*`), counting every attempt.
  - At most 50 unused, unexpired invites (409), counted under `pg_advisory_xact_lock` in the insert's transaction so concurrent creates cannot pass together. The CLI is not capped.
  - The code is in the one 201 response only: stored as a SHA-256 hash, never logged, never in the list. The page keeps it in component state, shows it once, and the list never has a code, hash or email.
  - Status, create and revoke moved into `app/auth/invites.py` and are shared with the CLI, so there is one implementation. Revoke is one atomic `DELETE ... WHERE used_at IS NULL`, so a signup racing a revoke ends as either a used invite (409) or a revoked one (the signup's usual 400).
  - No migration: the `invite_codes` table is unchanged.
- **Alternatives rejected.** An `is_admin` column on users: needs a migration and a way to grant it (a second admin path to secure). A separate admin token or secret: another credential to store, rotate and leak, and it would not tie an action to an account.
- **Accepted limits.**
  - The list is not paginated (the one exception to the API's pagination rule). Only unused invites are capped, but used and expired rows stay a few dozen at friend-trial scale.
  - The 404 rule has leaks: a non-admin sending malformed JSON gets 422 because FastAPI parses the body before the dependency runs; anonymous callers get 401; `/admin` for a non-admin keeps the app shell and returns 200 while the client draws "Page not found."; and Starlette answers other methods (for example `PUT /api/v1/admin/invites`) with 405 and an `Allow` header and 307-redirects a trailing slash to anyone, anonymous included, so the routes can be found (same reasoning as the anonymous 401). A real 404 would need middleware or a server-side check, which is not worth it here.
  - **Emails are not verified.** `ADMIN_EMAILS` must name an account that already exists. An admin address with no account yet could be claimed by anyone holding a valid invite, who would sign up with that address and become admin. The address must also be removed from `ADMIN_EMAILS` before the admin account is deleted, otherwise anyone with an invite could register it again. This is accepted until email verification exists (Backlog in docs/ROADMAP.md).
  - There is no user management and no audit log of who created or revoked an invite.
  - 2026-11-21: the revoke existence check stays in the revoke call (`invites.revoke`, which the route calls) and not in a dependency, on purpose. The single atomic `DELETE ... WHERE used_at IS NULL` is what protects a used invite from being deleted; the existence check after it only keeps the 404 vs 409 answer accurate under a concurrent signup, and a dependency lookup first would make that answer racy, not make revoke unsafe.

---

# Decision: Chrome extension next; cookie first, tokens second
- **Date:** 2026-11-21
- **Status:** Provisional until the S0 spike (docs/ROADMAP.md, Chrome extension). S0 can overturn the cookie-first choice.
- **Decision:** The Chrome extension is the next milestone after A1. It authenticates with the user's existing login cookie first: it is the simplest option, adds no new credential and needs no setup from the user. Personal API tokens (E3) follow as a second option, with a "use a token" choice in the extension. This relaxes the earlier "personal API tokens, not cookies" line for browser capture.
- **Extraction is deterministic and has no AI:** JSON-LD `JobPosting` first, then Open Graph tags and the page title, shown in an editable popup. A fallback for pages with no structured data is deferred to v1.2 (bring-your-own key).
- **Per-site scrapers are rejected** as brittle: every site redesign breaks them and each one needs upkeep.
- **Capture is user-initiated and reads only the open tab** (`activeTab`), because some sites forbid automated extraction. Nothing runs in the background and no other tab is read.
- **What S0 decides:** whether an MV3 popup can call the API with the login cookie, which Origin and Sec-Fetch-Site headers arrive and what the origin check needs, whether the extension ID is stable, how a logged-out user is handled, and whether `activeTab` can read the title, JSON-LD and Open Graph tags. If the cookie path fails or needs a weakening of the origin check or `SameSite=Lax`, tokens (E3) move first and this entry gets a new dated entry.

---

# Decision: Job posting URL and duplicate lookup
- **Date:** 2026-11-22
- **Decision:** Applications get an optional `job_url`, stored exactly as typed, plus a hidden `job_url_key` (SHA-256 hex of the normalized URL) with a per-user index. `POST /applications/lookup` with body `{url, exclude_id?}` returns the caller's newest application with the same key. The form shows a muted note when a posting is already saved, and the detail shows an "Open posting" link. Rules: docs/API.md (Job posting URL) and docs/DESIGN.md v2.9.
- **Why a stored normalized key.** The lookup is an indexed equality, and one normalizer (`app/applications/job_url.py`) serves writes and lookups, so they cannot disagree. Alternative rejected: normalize at query time, which cannot use an index and would scan every row of the user.
- **Why hashed.** A btree index entry is capped at about 2,704 bytes and URLs may be 2,000 characters, so a normalized URL as the key could fail an insert. A 64-character hex digest always fits. Nothing secret is hashed; the digest only bounds the size.
- **No backfill.** Existing rows have no source URL to derive, so their key stays null and they never match.
- **No scraping and no server fetch.** The server never requests a URL: no SSRF surface, no site terms to break, and the value stays what the user typed.
- **Non-ASCII hosts** are accepted and not converted to punycode. Limit: a host typed in Unicode and the same host typed as `xn--...` do not match.
- **Newest match.** With several rows for one posting, the lookup returns the newest (`created_at`, then `id`, descending).
- **The match field is `job_name`**, the API's name for the job title; the lookup returns `{id, job_name, company}`.
- **E2.** The extension will call the lookup with the captured page URL before it offers to save, show the same "already saved" note, and still let the user save. The server never blocks a duplicate.
- **Production order.** Run the migration against Neon BEFORE merging (docs/DEPLOY.md, step 2): `DATABASE_URL=<Neon direct string> python -m alembic upgrade head`, then `python -m alembic check`. The old API ignores the new nullable columns, so migrating first is safe; Render does not migrate on boot.
  - 2026-11-22 (follow-up): the lookup is `POST /applications/lookup` with a JSON body `{url, exclude_id?}`, not a GET with `?url=`, so posting URLs never reach access logs, proxy logs or error bodies (a 422 from this route never echoes its input). `exclude_id` lets the edit form skip the row being edited. The origin check now covers this route: the web form's same-origin POST passes, and the E2 extension will need its origin in `EXTENSION_ORIGINS`.

---

# Decision: Extension origin allowance (E2a)
- **Date:** 2026-11-22
- **Decision:** The origin check accepts a write from the Chrome extension when the raw `Origin` is exactly one entry of the new `EXTENSION_ORIGINS` setting (`chrome-extension://<32 letters a-p>`, default empty) and the raw `Sec-Fetch-Site` is exactly `none`. GETs, CORS, cookies and `ALLOWED_ORIGINS` are unchanged. Rules: docs/AUTH.md (Origin check).
- **Spike evidence** (docs/spikes/extension-cookie.md, Q2 and Q3). An extension POST arrives with `Origin: chrome-extension://<id>` and `Sec-Fetch-Site: none`, the same from the popup page (opened in a tab, not the real action popup) and the service worker. With our ID allowed, our POST returned 201 and another extension's POST returned 403; with no cookie it returned 401.
- **Why exact match plus `none`.** Origin is a forbidden header, so a web page cannot forge it, and each Web Store extension has its own ID. The session cookie is still required. The match is exact, with no trim or lowercase, so a trailing slash, uppercase or whitespace gets 403. The setting is validated with `fullmatch` at import, so a typo fails startup.
- **Rejected.** A `chrome-extension://` prefix or wildcard, which would admit every extension. Relying on `Sec-Fetch-Site` alone, because it is `none` for every extension.
- **Residual risk (a), accepted until E3 tokens.** The ID comes from the public `key` in the manifest, so an unpacked copy that a user loads on purpose in developer mode and that reuses our key gets the same ID. It is inherent to the cookie-first design (spike Q4).
- **Residual risk (b), accepted until E3 tokens.** GETs stay unchecked, so any extension with host permission on our host can read data with the cookie.
- **Production.** `production_problems()` does not check the setting: empty is valid until the E2b extension ships.

---

# Decision: Chrome extension popup (E2b)
- **Date:** 2026-11-22
- **Decision:** The extension in `extension/` is a cookie-first popup: it calls the API with the user's login cookie and holds no token (E3 personal tokens come later). Rules and limits: extension/README.md.
- **Minimum permissions:** `activeTab`, `scripting` and one host permission (`https://talaan-phi.vercel.app/*`). No background worker, no content script, no storage. The page reader takes only the URL, title, `og:title` and JSON-LD.
- **Extraction:** JSON-LD `JobPosting` first, then `og:title`, then the document title. The company comes only from `hiringOrganization`. Rejected: guessing it from the title or `og:site_name`, which name the job board.
- **Pinned ID.** The manifest holds the public `key`, so the ID is fixed. The private key is kept outside the repo.
- **D1, no bundled font.** Rejected: a Google Fonts request on open, which breaks "sends nothing until Save" (apart from the sign-in and duplicate checks, see "Requests before Save"). Alternative: bundling the Plex woff2 files.
- **D2, `popup.css` copies the tokens, with a parity test.** Rejected: a build step.
- **D3, several JobPostings and none matching the tab: ignore the JSON-LD.** Rejected: take the first, which risks a wrong company.
- **D4, typed values are not kept when the sign-in tab opens** (storage is forbidden). They do stay across "Check again".
- **D5, the stale check compares the URL pathname only.** Known limit: a page whose JSON-LD url path differs from the tab path (slug URLs, ATS embeds) has its JSON-LD ignored, so the company stays blank. We prefer blank over a possibly stale company.
- **Requests before Save:** `GET /me` on open, and the duplicate lookup on open and on URL blur when the value changed or the last lookup failed.
- **Timing and errors:** a 4-second limit on reading the page, so a hung tab never leaves the popup on Loading; a 3-second "Starting up..." line for the Render cold start; a 45-second request timeout; "Try again" when the first sign-in check fails.
- **E2 limit.** The e2e script opens the popup as a tab. The real toolbar-click `activeTab` grant and the real popup's `Sec-Fetch-Site` are manual checks in Chrome.

---

# Decision: Extension title cleanup (E2c)
- **Date:** 2026-11-22
- **Decision:** Real-browser checks showed that Indeed, LinkedIn and OnlineJobs.ph have no JSON-LD, so the popup filled the raw page title with the site name ("Acme Interns | Acme | LinkedIn"). `cleanTitle` in `extension/src/extract.js` now cleans the `og:title` and document-title fallback only. The JSON-LD title is never cleaned.
- **Rule (generic, no domain list):** if the last segment (after the last " | ", and after a trailing " - ") contains a host label of 4 or more letters, it is dropped; then the first " | " segment is kept and inner " - " parts stay. A title with no such segment is left untouched.
- **Cost, accepted.** A real trailing segment that contains a host label ("Platform Engineer - LinkedIn Ads") is dropped too. It is pinned by a test and listed in extension/README.md (Known limits).
- **Rejected.** Company suggestion chips: a wrong value (such as Indeed's city) is worse than blank. Reading the page `h1`: an extra page read, and `collect.js` stays unchanged. Per-site rules: they rot.

---

# Decision: Extension site hints (E2d)
- **Date:** 2026-11-22
- **Decision:** `extension/src/collect.js` gains a small `SITE_HINTS` table (Indeed `/viewjob`, LinkedIn `/jobs/view/`): the text of the company link, and on LinkedIn the work-mode label. `extract.js` adds `detectWorkMode`, and the popup preselects the work mode with a "Detected from the page/title" note. The user can change it with one click, and Save still requires a mode.
- **Reverses** the E2c rejection of "Per-site rules: they rot", for narrow URL-pattern hints only. Why: the goal is speed, and real pages showed no generic signal (no JSON-LD on Indeed, LinkedIn or OnlineJobs.ph).
- **Failure mode is blank, never a guess.** Guards: match on URL host (equal or a subdomain) and path only, no class names, no split-view or search pages, leaf-element exact match for the mode label, text read with `textContent` and cut to 200 code points. The scan is scoped to `<main>` when present. Company links must be on the same site as the page (SVG links skipped). On LinkedIn the company must appear in the document title as whole words (title contains company, or a middle title segment is inside the company), else blank; Indeed is exempt and a JSON-LD company is never checked. `collect.js` returns `{companyText, modeTexts, titleMustContainCompany}`; the flag comes from the matched table row because `extract.js` cannot see the table.
- **Work-mode priority:** JSON-LD TELECOMMUTE, then the page level, then a title scan; the first level with a signal wins. The page level reads up to 10 exact leaf labels and counts only when exactly one distinct mode appears. The title scan reads job-title segments only (the site segment and a segment equal to the company are dropped) and counts a mode word only as a whole segment between spaced separators, inside `()` or `[]`, or as a strong phrase (100% remote, fully remote, work from home, WFH). Negations (non/not/no, also before fully/100% remote, WFH, work from home) and "remote sensing/control/desktop" are ignored. Titles that name two different modes give blank. The scan uses the text before site cleanup, because `cleanTitle` drops "| 100% Remote".
- **Enum value:** `on_site` (the API enum), not `on-site`.
- **Rejected.** Reading body text for the mode: too many false matches and a wider read.
- **Rejected.** First-match page scan: a sidebar or description label decided the mode.
- **Rejected.** Start/end-of-segment adjacency for title words: "Acme | Hybrid Cloud Engineer" would read hybrid.

---

# Decision: OnlineJobs.ph site default mode
- **Date:** 2026-11-22
- **Decision:** `SITE_HINTS` in `extension/src/collect.js` gains an OnlineJobs.ph row (`/jobseekers/job/`) carrying `defaultMode: "remote"`, returned in `hints`. `detectWorkMode` in `extension/src/extract.js` uses it as a last level (`source: "site"`), and the popup shows "Assumed from the site".
- **Why:** the site lists remote jobs only, and a real-browser check showed its titles often carry no mode word, so Work mode stayed blank.
- **Guards:** lowest priority: used only when no other level saw any mode, and never over an ambiguous title or conflicting page labels (those stay blank). Host and path gated like E2d (equal or subdomain, job pages only). The visible "Assumed from the site" note, one click to change, and Save still requires a mode. Wrong types and unknown values are ignored.
- **Rejected.** Reading body text for the mode: too many false matches and a wider read.

---

# Decision: Reject NUL and lone surrogates in text input
- **Date:** 2026-11-25
- **Decision:** A NUL (`\x00`) or a lone surrogate (`\ud800` to `\udfff`) in a **stored** free-text field (including the signup password) is a 422 that names the field. The login, account-delete and invite-create passwords are verify-only (never stored, only given to bcrypt): a lone surrogate there is a 422 and NUL is accepted. One helper (`app/text.py`, `Text` and `check_encodable`) does the check; `job_url.clean` rejects surrogates next to its control-character check. Nothing is stripped or rewritten, and length and format rules are unchanged, except the new 1024 cap on the login password.
- **Why:** both ended in a 500. Postgres text cannot hold NUL, and a lone surrogate cannot be UTF-8 encoded by the database driver, before bcrypt, or when hashing the job URL. Verify-only passwords skip the NUL check because bcrypt 5.0.0 hashes and checks NUL correctly, so it adds no safety there. Accepting NUL keeps any existing account with a NUL in its password able to log in and delete itself. Signup rejects NUL, so no new such account can be made.
- **Why reject, not strip.** Stripping would store something other than what the user sent, and would change a password silently.
- **422 bodies never echo input.** `app/main.py` sets `input` to `null` in every validation error, as `/lookup` already did, so a 422 cannot return a password, an invite code (CLAUDE.md: never return one) or a whole body (a missing-field error used to echo the full signup body). `msg` and `ctx` come from the validator and can still quote part of the value (an `EmailStr` error names the invalid characters in both). This changes every 422: `input` used to hold the value. No frontend or extension code reads `input` (grep of `frontend/src` and `extension`, no match); the frontend reads `loc` and `msg` only. A surrogate left in `loc` or `msg` is still written as a `\udxxx` escape. A surrogate used as a key name is reported on the body, because pydantic cannot name it. The handler is unchanged.
- **Surrogate messages, accepted.** On `company`, `job_name`, both `remarks`, `interviewer` and the three 1024-capped passwords (login, account-delete, invite-create), pydantic rejects a surrogate first (`string_unicode`, "unable to parse raw data as a unicode string"), still as a 422 naming the field; `account_name`, the signup password and `note` get our message. `job_url` keeps its own address message.
- **Login password cap.** Login now caps the password at 1024 like the other verify-only passwords, so a huge value is a 422 before any scan, encode or rate-limit work. Signup's limit is 72 bytes, so no valid password is affected.
- **Scope:** NUL and lone surrogates only. Other control characters stay allowed in free text.
- **Follow-ups (deferred).**
  - A: a non-JSON body with invalid UTF-8 used to be a 500. It is now a 422 as a side effect of blanking, with no test yet.
  - B: `NaN` or `Infinity` in a JSON body. Same as A.
  - A and B go to a separate "malformed body hardening" PR.
  - D: the admin CLI `--note` does not check for surrogates.
  - E: the account-delete form shows "Incorrect password." for any 422.
  - C (a 422 echoing a password, invite code or whole body) is resolved by the blanking.
- **Alternatives.** Keep the NUL lockout for verify-only passwords (rejected: it costs an account and gains nothing). Replace `EmailStr` messages in the handler (rejected for now: it hides useful errors and the frontend shows its own text). Strip `ctx` in the handler (rejected for now: same reason, and the handler stays unchanged).

---

# Decision: Public privacy page and popup disclosure
- **Date:** 2026-11-25
- **Decision:** A static page at `/privacy`, outside the app shell, public through `PUBLIC` in `proxy.ts`, linked from the login/signup screen, Account and the extension popup. The popup shows, in every state: "Reads this page's link, title and job details when you open Talaan, and sends the link to your Talaan account to check for duplicates. Nothing is saved until you press Save."
- **Why:** the Chrome Web Store needs a privacy policy URL that matches the code and a disclosure in the extension UI. No backend or manifest change.
- **Wording:** the first proposal said the page is read only when you click Save. That is wrong: the popup reads the page as soon as it opens and sends the link for the duplicate check, so the line says so.
- **No analytics and no cookie banner:** there is one essential session cookie and a theme choice in local storage.
- **Backups:** the page says we make none and that the database host keeps restore history. No period is stated, because none can be verified from the code.
- **Rule:** the page describes current behavior; a change to what is stored, sent or deleted updates the page and its date.

---

# Decision: Extension packaging (store and friends zips)
- **Date:** 2026-11-25
- **Decision:** `extension/scripts/package.js` (`npm run package`) builds two zips from the real `extension/manifest.json` without modifying it: `store`, whose manifest has no `key`, and `friends`, which keeps it. Both hold only the manifest, the popup files, `src/` and `icons/`.
- **Why two:** the Chrome Web Store assigns its own ID and may reject a manifest with `key`. Friends' "Load unpacked" copies need `key` so the pinned ID, which `EXTENSION_ORIGINS` allows, stays stable. The Store ID has to be added to `EXTENSION_ORIGINS` after the first upload.
- **No new dependency:** the script calls the system `zip` through `execFileSync`, with no shell. Node has no stdlib zip writer.
- **Validation lives in the script,** so every build runs it, before anything is written: `manifest_version` 3, numeric version, name and description limits, a 128 icon, referenced files exist and are not hidden files or `~` backups (the packer would drop them), the exact permissions and host permissions, and a `key`.
- **Name limit 75,** from the official manifest docs. The brief said 45, which no doc states. Description is 132.
- **Numeric versions only**: 1 to 4 dot-separated integers, each 0 to 65535, with no leading zero on a non-zero part and not all zeros (Chrome's manifest rule, so "0" and "0.0.0.0" are rejected). A suffixed version is rejected with a hint to use `version_name`.
- **Rejected.** A hand-written zip writer (more code to get wrong) and archiver or jszip (a new dependency).

---

# Decision: Feedback link to a Google Form
- **Date:** 2026-11-26
- **Decision:** a "Send feedback" link on Account to a Google Form, kept in one constant. It is not in the popup, which stays small.
- **Privacy:** the privacy page lists Google Forms as a processor and says: "The feedback form is a Google Form. I don't ask for personal details in it, and it collects no email address automatically. Whatever you type in the box is stored by Google and seen by me. Add a contact only if you want a reply, and never put passwords or other secrets in it. Responses stay in Google Forms until I delete them. The form is anonymous, so I can't tell which response is yours; if you want something removed, email me what you wrote and roughly when."
- **Popup status line:** the popup's `#status` line collapses when empty. Reserving its space while a request is pending was rejected because the form would move down on every popup open. The known cost is a 32 px shift when a message appears (slow server wake-up, errors). The alternative if friends complain is to show messages next to Save.
- **Rejected:** a mailto link (it is unreliable and exposes the email address) and a built-in form (it needs a backend and storage).

---

# Decision: Admin-generated password reset links
- **Date:** 2026-11-26
- **Decision:** the admin creates a single-use, 24-hour reset link at `/admin` (or with `python -m app.admin create-reset-link EMAIL`) and passes it on by hand. The friend opens `/reset#<token>` and sets a new password; every session of that account ends. Only the SHA-256 of the token is stored. No email is sent.
- **Why:** Talaan sends no email and does not verify addresses, so there was no way to recover an account.
- **Supersedes** the line "A reset flow is not planned for the trial" (2026-11-18, Licence and friend-trial prep); the sign-up helper now tells people to ask the person who invited them for a reset link.
- **Link origin:** the API returns `{token, expires_at}` and the admin screen builds `<its own origin>/reset#<token>`. No SITE_URL setting. The token is in the fragment, so it never reaches a server or a log.
- **Voiding is DELETE:** a new link deletes the account's unused tokens. Rejected: a `voided_at` column (one more state that nothing reads).
- **One active link under concurrency:** `SELECT ... FOR UPDATE` on the user row before delete and insert. Rejected: a partial unique index, which turns the race into an error to handle.
- **Single use under a race:** one atomic `UPDATE ... RETURNING`, as for invites.
- **Lock order:** create and account delete lock the user row, then touch token rows, so reset locks the user row before consuming. Without it a reset and a create could deadlock (tested).
- **Creator lock first:** an admin-made create runs `SELECT ... FOR KEY SHARE` on the creator's user row, then `FOR UPDATE` on the target, then touches token rows. Why: the admin deleting their own account locks their row `FOR UPDATE` and cascades to their tokens, so it could deadlock with a create (create holds the target and wants the admin row for the insert's foreign key) or the create could fail with a 500 `IntegrityError`; found in the PR #47 review. KEY SHARE is the lock the foreign key check takes anyway, only earlier, so whichever request reaches the admin row first finishes before the other starts; a create after the delete finds no admin and answers 404. Rejected: `FOR UPDATE` on the creator (also blocks the admin's own reads, stronger than needed); catching the error and retrying (hides a deadlock and leaves the 500 path for the other order).
- **Admins:** the page refuses the caller's own account and other admins; only the CLI resets an admin. The email lookup comes after the password check, so it cannot probe emails without the admin password.
- **Same password as before:** allowed.
- **Limits:** their own `ADMIN_RESET_*` budget (so invites and resets do not eat each other's) and `RESET_PASSWORD_IP_*` for the public route. No per-token key: a 256-bit token cannot be guessed.
- **`created_by`** is `ON DELETE CASCADE` (its own migration, after the table's first one), so deleting an admin account never fails and a deleted admin's links die with it. Rejected: SET NULL, because a link then looks like a CLI link, and a CLI link may reset an admin account.
- **Re-check at consume:** an admin-made link (`created_by` set) works only while its creator exists and is still an admin and the target is not an admin; otherwise the generic 400 and the link stays unused. CLI links (`created_by` NULL) work for any account.
- **Login re-checks the password hash:** after `delete_event`, `SELECT password_hash ... FOR SHARE` in the same transaction; a different hash is the usual 401. A login that verified the old password cannot keep a session past a reset.
- **Limiter clear after the commit:** the reset deletes the `login:email:` rows in a separate best-effort transaction, so it never waits on a limiter row while it holds the user row (login holds a limiter row, then wants the user row: a deadlock, tested). A failure there logs one warning and the reset is still 204. Rejected: keeping it in the reset transaction and changing login's lock order (more risk in the hot path).
- **Retention:** used and expired links are purged 7 days after creation; account deletion removes them.
- **Not built:** email, a list of links in the UI, an audit log.
---

# Decision: Chrome Web Store listing is live
- **Date:** 2026-11-27
- **Decision:** the extension is approved and live on the Chrome Web Store as Unlisted, with ID `icpdblljdbhfckncojpohbnfdkblgill`.
- **Two origins:** the Store build has its own ID, so `EXTENSION_ORIGINS` lists both: `chrome-extension://fjlnbbkeadlpibmnbpfhlgeingifocni` (the pinned ID, for unpacked and friends builds) and `chrome-extension://icpdblljdbhfckncojpohbnfdkblgill` (the Store build).
- **Account link:** Account links to the listing with a clean URL, without query params.
- **Supersedes** any older statement that the Store ID still has to be added.

---

# Decision: An approved invite request keeps its code in plain text until the invite is used, expires or is revoked
- **Date:** 2026-11-27
- **Decision:** approving a request creates a normal invite (14 days, note `Request #<id>`) and also stores the code in `invite_requests.code_plain`. The requester's status link returns it on every check while the invite is unused and unexpired; the status token already grants the code, so returning it again grants nothing new. The admin sees it once in the approve response as a backup.
- **Why:** Talaan sends no email, and the requester is not there when the admin approves, so the code has to wait somewhere.
- **Bound:** the code is single use and expires. Daily purge clears `code_plain` once the invite is used, expired or revoked (a status check that answers `used` clears it too), and deletes requests 30 days after creation; a request still holding a code is kept until that code is cleared.
- **Rejected:** storing only the hash and having the admin paste the code to the requester by hand (contact is free text, so every approval would be manual work).
- **Status read:** one transaction and no row lock on the reads. It reads the request row, then the invite's `used_at` and `expires_at` with a second `SELECT`, which takes a later `READ COMMITTED` snapshot. Approve commits the request row and the invite together, so a check that overlaps an approve answers `pending` or the code, never `expired`. The first view sets `revealed_at` with `UPDATE ... WHERE revealed_at IS NULL`; it is informational only.
- **Why approve's lock is its own statement:** the lock order (request row first) then holds in every plan. A `FOR UPDATE` subquery inside a join is never executed if the plan reads another input first and finds it empty, and once the tables had been analyzed such a plan was chosen, so the row stayed unlocked.
- **Rejected:** reveal once (the link returned the code once and cleared it in the same transaction). A response lost after the commit destroyed the code for good, and only a new invite from the admin could fix it.
- **Accepted:** a leaked status link exposes the code until the invite is used or expires (at most 14 days), where reveal-once exposed it only until the first view. The requester sees `used` if someone else signed up with it; the admin can revoke the invite.
- **Invite note:** `Request #<id>`, not the contact, so the contact does not outlive the purge inside `invite_codes`.

---

# Decision: A honeypot instead of a CAPTCHA on the request form
- **Date:** 2026-11-27
- **Decision:** a hidden `website` field. If it is filled, the API answers as usual and stores nothing. Rate limits per IP and the pending cap bound the rest.
- **Why:** no third party and no new dependency.
- **Accepted:** a password manager or autofill that fills the hidden field loses that person's request silently. A bot written for this form can skip the field.
- **Rejected:** a CAPTCHA service.

---

# Decision: The requester's contact is free text
- **Date:** 2026-11-27
- **Decision:** `contact` is any text up to 200 characters. It is not validated as an email and nothing is sent to it.
- **Why:** there is no email sending or verification, so an email format check would prove nothing; a phone number or a handle is just as useful.

---

# Decision: A cap on pending invite requests that closes the form for everyone
- **Date:** 2026-11-27
- **Decision:** at most `INVITE_REQUEST_PENDING_CAP` (50) pending requests; beyond it the form answers `409 Requests are closed right now.` Approve also shares the invite-create rate limit and the 50-unused-invite cap.
- **Accepted:** anyone can fill the cap and close requests for everyone until the admin deletes them. Acceptable at this scale; invites can still be created by hand.
- **Rejected:** no cap (the table could be filled without bound from many addresses).

---

# Decision: Export my data (POST /export)
- **Date:** 2026-12-02
- **Decision:** a signed-in user exports their own applications and interviews as Markdown (to paste into a chat) or JSON (a backup, `schema_version` 1, no ids). `POST /api/v1/export?format=markdown|json&active_only=&include_salary=&include_contacts=`, no body.
- **POST, not GET:** it only reads, but it writes a rate-limit event, and the Origin check covers POST. A GET with a `SameSite=Lax` cookie would let another site spend the budget or push a download.
- **Limit and caps:** 10 per user per hour (`EXPORT_USER_LIMIT`, `EXPORT_USER_WINDOW_SECONDS`), counted before any read; attempts over the cap count too. More than 2000 applications or 5000 interviews answers `409 "Too many records to export. Email me and I'll send you a full copy."`; the export is never truncated. Why: memory on the free-tier server.
- **Active:** `ACTIVE_STATUSES` in `app/applications/models.py` is saved, applied, screening, interviewing, offered. It did not exist before. A status added later is not active until it is listed there.
- **Salary and contact:** salary is `JobApplication.salary`. Contact is `JobApplication.contact_email` only; `contact_website` and the interviewer stay. A left-out field is an absent key in JSON and an absent line in Markdown. With `active_only`, the Markdown Counts list only the active statuses and say "Other statuses are not included in this export."
- **Snapshot:** both queries run in one `REPEATABLE READ` transaction, so an interview never shows under an application the first query missed. The user id is read before the rate-limit commit, and the route raises if a transaction is already open (SQLAlchemy would only warn and ignore the level).
- **Markdown safety:** job postings can carry text written to mislead a reader or an AI tool. Headings hold only our own words; short values are JSON string literals (U+0085, U+2028 and U+2029 escaped); remarks sit in a fence longer than any backtick run inside them, every line indented. Stored text is quoted, never altered.
- **Frontend:** `request()` gets a `text` option (the expected media type) that returns the raw body. The JSON file is the server's text byte for byte. Another 2xx type, a missing type or a 204 is refused as an unexpected response, so a proxy page is never saved as a backup.
- **Rejected:** backslash-escaping Markdown syntax (easy to miss a construct, and it changes how the text reads); one JOINed query (repeats application columns per interview and makes the cap count awkward); GET (above).

---

# Decision: Personal API tokens
- **Date:** 2026-12-02
- **Decision:** a signed-in user creates tokens in Account (`POST /api/v1/tokens`) so a script of their own can call the API without a cookie. Tokens are accepted only on `GET /token/self` and `POST /export`. Every other route that needs a login, every `/admin/*` route even for an admin's token, answers 401 to a token alone; public routes are unaffected. Rules: docs/AUTH.md, contract: docs/API.md.
- **Scopes:** exactly two, `suggestions:write` (no route uses it yet) and `export:read`, enforced by a CHECK constraint as well as the schema.
- **Storage and show-once:** `tlk_` + `token_urlsafe(32)`; only the SHA-256 is stored (`token_hash` UNIQUE) plus `last4`. The plain token is in the `POST /tokens` 201 response only. The frontend keeps it in component state and the create form is not rendered while it is shown, so a second create cannot replace an uncopied token.
- **Expiry and count:** 30, 90 or 365 days chosen at creation, default 90, never "no expiry". At most 5 active tokens per user (not revoked, not expired); a sixth is 409. Creating needs the current password (wrong is 403 `Incorrect password.`, counted).
- **Cookie-ignoring rule:** on `POST /export`, any `Authorization` header (even empty or doubled) means the token path only and the session cookie is never read; with none, the cookie path is unchanged. `GET /token/self` never reads the cookie. Why: a request that presents a token must not quietly succeed on an ambient cookie, and a bad token must not fall back to a session.
- **Proxy drops Authorization:** the Vercel proxy deletes any client-sent `Authorization` header before forwarding, so a browser request (for example behind a Basic auth gate) never takes the token path on `/export`; scripts call the API directly.
- **Origin check unchanged, no Bearer exemption:** a Bearer request with no `Origin` passes (scripts send none); a foreign `Origin` or `Sec-Fetch-Site: cross-site` on a POST still gets 403. A browser cannot send `Authorization` cross-origin without a CORS preflight and there is no CORS middleware, so no exemption is needed and one would only widen the check.
- **Revoke on password reset:** `POST /auth/reset-password` revokes the account's active tokens (expired ones stay expired) in the same transaction, after the user row lock and before the commit; a refused reset rolls back and revokes nothing. It is the only password-changing route.
- **Limits:** creating a token, 10 per hour per user and 10 per hour per IP, every attempt counted before bcrypt; 300 requests per hour per token; failed token authentication, 20 per 15 minutes per IP. Failed attempts are limited per IP; successes never use the bucket, because the IP may be shared on the direct API path. A limiter database failure is 503 (fail closed) on create, on token authentication and on token export.
- **Guessing note:** the lookup comes before the failure bucket, so a full bucket does not stop guessing (a wrong token gets 429, a right one gets 200). 256-bit tokens make guessing infeasible; the bucket only throttles failure responses and database load.
- **Client-IP caveat:** scripts call the API directly (`https://talaan-0rhm.onrender.com`), not through the Vercel proxy, so there is no proxy secret and `client_ip` is the socket peer. On Render that may be the platform's proxy address, so every script caller could share one failure bucket. Check after deploy (related unticked item in docs/DEPLOY.md): send a bad-token `GET /api/v1/token/self` with a made-up `X-Talaan-Client-IP` and read the newest `token-auth:ip:<ip>` row; the IP should be the caller's, not Render's proxy and not the made-up one.
- **Accepted:** Apps Script calls leave from shared Google addresses, so other people's bad tokens can fill the failure bucket for that address; successes are unaffected. Acceptable at friend-trial scale.
- **Create lock:** the user row `FOR UPDATE`, then the count and the insert, not an advisory lock. The user row is the thing a password reset and an account delete already lock first, so a create queues behind or ahead of them in one order with no new lock family; an advisory lock would serialize creates but not order them against a reset.
- **List shape:** `GET /tokens` returns `{"items": [...]}` like the other lists, newest first, with no secret and no hash.
- **Purge:** the daily purge also deletes tokens that expired or were revoked more than 30 days ago. Token limiter rows go with the 7-day cleanup; account deletion does not remove them.
- **Accepted:** a request that passed token auth before a revoke may still finish. Re-checking at the last UPDATE would close only part of the gap, since the export runs after it. Revoke is documented as stopping new requests.
- **Rejected:** a Bearer exemption in the Origin check; a token that falls back to the cookie; tokens that never expire; an advisory lock for the create count.

---

# Decision: Full-page waking screen and /api/v1/health
- **Date:** 2026-12-03
- **Decision:** the health check is also served at `GET /api/v1/health` (the same handler as `/health`), and the frontend's `ServerGate` calls it before an API-backed page mounts. The 2026-10-20 decision kept `/health` and `/ping` at the unversioned root; this adds an alias and moves neither. Why: the Vercel proxy forwards only `/api/*`. Rules: docs/API.md, docs/FRONTEND.md.
- **Option A, hold the page:** the gate shows nothing until the check answers, so a warm server pays one extra health round trip per full page load (roughly 50 to 200 ms from Vercel to Render, about 10 ms locally) before the page's own requests start. Accepted because mounting the app at once behind an overlay (option B) would run its requests against a sleeping server and leave 502 or timeout error states visible when the screen lifts. Client navigation pays nothing afterwards.
- **Fast failure:** a first attempt that fails before 1.5 s shows the screen at once instead of waiting.
- **Never trap users:** any 4xx except 408 means the backend is awake and lets the page in; a 408 (a timeout), status 0, a wrong body and any 5xx keep the screen. Why: in a deploy gap Vercel can be live before Render, so `/api/v1/health` returns 404 from the old backend; a Render rollback or a wrong `BACKEND_URL` does the same, and before this the gate held every gated page, `/login` included, with no way through. After 90 s the screen also offers Continue anyway, which sets the in-memory ready flag.
- **Accepted:** on `/reset` and `/request` the fragment token is stripped only after the gate passes, so on a cold server it stays in the address bar and history while the server wakes. It is still never sent (a fragment, and `Referrer-Policy: no-referrer`), and the token is single-use and expires.
- **Rejected:** rewriting `/health` in `proxy.ts`; a keep-alive pinger or cron; any storage of the ready state (memory only, once per page load).

---

# Decision: Suggestions inbox
- **Date:** 2026-12-04
- **Decision:** a script of the user's own pushes job events it extracted to `POST /api/v1/suggestions` with a `suggestions:write` token. The user reviews them in the inbox and accepts or dismisses each one; nothing changes the user's applications except an explicit accept. Rules: docs/AUTH.md, contract: docs/API.md.
- **Three types:** `new_application` (the user applied somewhere), `status_change` (an existing application moved, for example to interviewing) and `discovered_job` (a posting worth saving).
- **Extracted fields only:** a suggestion stores the company, job title, proposed status, event date, job URL, source (`gmail_script`, `job_alert`, `discord` or `api`), a rule label and the sender's domain. There is no field for an email subject, body or address, and unknown fields are rejected, so neither can be stored by accident. The client's `source_key` is stored only as its SHA-256 hex and is never returned; when it is omitted, the server derives it as `url:<type>:<proposed_status or empty>:<sha256 hex of the normalized URL>` (the status only for `status_change`). The event date is not part of the fallback key, so the same type, status and URL re-sent on another date is a duplicate by design.
- **Dedupe:** one suggestion per user and `source_key` hash (a UNIQUE constraint), in any status, so an event the user dismissed does not come back while the dismissed row is kept.
- **Matching:** always among the caller's own applications. For a status change, the URL key decides first: exactly one application with the same URL key is attached, and two or more attach nothing, with no fallback, because the URL is the stronger signal. With no URL match, or no URL, the company and job title are compared case-insensitively, and only exactly one match is attached; otherwise the user picks the application on accept. A new application or discovered job that matches an existing application by either rule is answered `already_tracked` and not stored.
- **Cap:** at most 200 pending suggestions per user; further items are answered `inbox_full` and not stored. Concurrent POSTs for one user serialize on the user row lock (`FOR NO KEY UPDATE`), so the cap holds under concurrency.
- **Retention:** the daily purge deletes accepted and dismissed suggestions 90 days after the decision, and pending ones 60 days after they arrived, so stale pending rows cannot hold the cap full forever. Account deletion cascades them away.
- **Token scope:** tokens can only write suggestions. Listing, counting, accepting and dismissing are cookie-only routes, so a leaked script token cannot read the inbox or decide anything.
- **Accept path:** accept builds the same create and update schemas as `POST` and `PATCH /applications` and goes through the same shared create and update steps, so it uses the same validators and date filling. An application created by an accept gets `mode_of_work` `on_site`, which the user can edit later.
- **Accept checks in the router:** the accept ownership and existence checks (the suggestion lookup, the target application owned by the caller) live in the router rather than in a reusable dependency, an exception to the CLAUDE.md convention. They must run inside the lock order user, application, suggestion, and a dependency would run before the locks. Dismiss does the same for the same reason: it looks up and locks the suggestion row inline (`_locked_suggestion` in `app/suggestions/router.py`), because a dependency would run before the lock.
- **Search window:** pending suggestions are purged 60 days after they arrive, so a script's search window (for example the Gmail script's `newer_than`) must be 60 days or shorter; otherwise an event whose pending row was purged comes back as a new pending card.
- **Lock order:** accept takes the user row `FOR KEY SHARE` (`FOR NO KEY UPDATE`, the lock POST takes, for the types that create, so two creating accepts for one user serialize and the second sees the first's row; `status_change` accepts keep `KEY SHARE`), then the target application `FOR NO KEY UPDATE`, then the suggestion `FOR UPDATE`, which matches the order account delete and application delete already use, so no cycle can form (details in docs/AUTH.md). An application created by hand through the normal create route is not serialized against accept, so a same-instant duplicate is still possible (there is no unique constraint); accepted as negligible.
- **Limits:** a POST body is at most 256 KiB (413, checked on `Content-Length` and again while streaming) and at most 50 items (422 for the whole batch); clients are asked to send 20 items or fewer per call. Each call counts once against the token's existing 300 requests per hour.
- **Known limitation:** `inbox_full` means the event was not stored. The caller must not treat the source as processed and should retry later.
- **Known limitation:** a `new_application` that matches an existing `saved` application is dropped as `already_tracked`, so a saved-to-applied transition is not suggested. The user moves such an application to applied by hand. An accept behaves the same way: it links to the saved row and does not move it to applied.
- **Rejected:** applying events automatically; storing the email subject or body; a cookie fallback on `POST /suggestions`; letting a token read or decide suggestions; falling back to company and title when two applications share the URL.

---

# Decision: Import with preview
- **Date:** 2026-12-06
- **Decision:** a user pastes a CSV that their own AI chat produced, checks every row in a preview, and only the ticked rows become applications. `POST /api/v1/import/preview` flags duplicates and `POST /api/v1/import` creates the rows; both are cookie only. Contract: docs/API.md, lock order: docs/AUTH.md, screen: docs/FRONTEND.md.
- **Straight into applications:** imported rows go directly into `job_applications`, not through the suggestions inbox. The user has already reviewed every row in the preview, so a second review in the inbox would only repeat it. The inbox stays for events a script found without the user looking.
- **Parsed in the browser, checked again on the server:** the CSV is parsed in the browser, which also validates every field and shows the problems next to the row; the server re-validates every field and is the authority. The preview sends only company, job title and link, which is all the duplicate check needs; remarks, status and dates leave the browser only on commit, and only for ticked rows.
- **No guessing:** status and mode must equal an enum value after trimming and lowercasing, with no synonyms. A missing or unrecognised status is an error and the row starts unticked. A missing mode becomes `on_site` with a visible "Mode set to on-site" flag, because the API has no default and the user can see and change it; an unrecognised mode is an error, not a default. A date must be `YYYY-MM-DD` and a real day.
- **Dates:** a row that is not `saved` must have a date, so the server's fill-in-today step never runs on an import; a `saved` row may have none. The date must be between 2000-01-01 and tomorrow in Philippine time, the same window as a suggestion's `event_date`, through one shared validator, so a typo such as 2062 is caught before it is saved.
- **Duplicates:** the preview marks a row that is already tracked (the same check as `already_tracked` for suggestions: the URL key, then company and job name in any case) or repeated earlier in the paste, and leaves it unticked. The user may tick it anyway; the row is then sent with `allow_duplicate: true`. The commit classifies again against the database under the lock, so what the preview showed is what the commit enforces.
- **Cap:** at most 2000 applications per user, checked on import only (409, nothing written); only rows that will be created count, so an import whose rows are all skipped still answers 200 for a user who is already over the cap. Manual create and inbox accept are not capped: capping them would add the user row lock to manual create. Limits per request: 200 rows and 256 KiB.
- **Lock order:** after the rate limit commits, the commit takes the user row `FOR NO KEY UPDATE`, the lock `POST /suggestions` and a creating accept take, and then reads and inserts. Two imports of one user serialize, so the same rows sent twice without `allow_duplicate` are created once and the cap holds under concurrency. The preview takes no lock.
- **Rate limit as a dependency:** the per-user limit runs as a dependency after the session check and before the body is read. Its commit releases the connection before a large body is streamed, and a malformed or oversized attempt still counts. An unauthenticated request is rejected before its body is read and is not counted. Limits: 30 previews and 10 commits per user per hour (`IMPORT_PREVIEW_USER_*`, `IMPORT_USER_*`).
- **Nothing echoed:** every error message is fixed text that names the row and the field, never the cell, and the module logs nothing. A 422 `loc` is `["body", "items", i, field]`, and an unknown key's name is not echoed.
- **No new dependency, no migration:** the CSV reader is about forty lines, and the existing columns, the `(created_by, job_url_key)` index and the suggestions matching cover the duplicate check.
- **Known limitation:** the preview and the commit run one duplicate query per row (at most 200), which is fine at this size; a bulk query is the upgrade if it shows up in timings.
- **Rejected:** importing through the inbox; a JSON import (the CSV is what an AI chat produces reliably); a token scope for import (it would let a leaked script token create applications); sending remarks and dates with the preview; mapping synonyms such as "Under review" to a status.

---

# Decision: Import guesses the mapping, the user confirms it once
- **Date:** 2026-12-06
- **Decision:** the import now accepts the table as the user has it (Sheets, Excel, a CSV, or an AI chat's table) and guesses how it maps to our fields. The user confirms the columns and the status words once each, and the browser sends normalized rows to the same preview and commit routes. This supersedes the "No guessing" bullet and the "mapping synonyms" rejection of "Import with preview"; both stay as written there.
- **Formats:** the browser reads comma, tab and Markdown pipe tables. A pipe table needs a separator row, otherwise a paste whose line starts with `|` stays a comma or tab table.
- **Columns:** guessed from an exact alias list on the normalized header (lowercase, punctuation to one space), never a substring, so "Latest Update Date" stays ignored. The user confirms every column in a column step; company and job name are required and a single-valued field cannot be mapped twice.
- **Statuses:** a synonym map, one interview rule and one rejected rule give a guess for each distinct status word. The user confirms each word once, with no per-row status fixes, and can keep the original word in the remarks as "Status: X".
- **Dates:** read from ISO, month names and ordinals. A numeric date is read only when it is unambiguous, by the column's settled order (a value with a part above 12 settles it when no value contradicts it), or after one question per column.
- **Skipped and flagged rows:** rows with no company or role are skipped, and so is every row from a Markdown heading row on; both are counted in one line. A job name of digits only is a per-row error (a summary count). A row that leaves every mapped field other than company and job name empty starts unticked with a chip; this applies only when such fields are mapped.
- **Defaults:** a missing mode, status or date column is answered once for every row, in the column or status step.
- **Unchanged:** the API, its limits, the 2000-application cap and the preview's identity-only body. `IMPORT_HEADER`, `IMPORT_STATUS_LIST` and `IMPORT_MODE_LIST` stay as the contract anchors with the API enums, but the prompt no longer embeds them. The prompt is short and asks for a plain table.
- **Rejected:** LLM calls to map the columns; server-side fuzzy matching; saving mappings between sessions.

---

# Decision: Import reads placeholders as empty and never quotes in a pipe table
- **Date:** 2026-12-07
- **Decision:** four rules for the import parser, from the PR 55 review. They refine "Import guesses the mapping, the user confirms it once"; that entry stays as written.
- **Pipe tables never quote:** a double quote in a pipe cell is a literal character, since Markdown has no quoting, and an unclosed quote could otherwise merge rows silently. Comma and tab pastes keep their quote rules.
- **Placeholder cells:** a cell with no letter or digit (such as `-`, `—` or `?`) or equal to "n/a" in any case is read as empty in every column, company and job name included, so such a row is skipped as junk instead of imported as a company called "N/A". A status of "N/A" therefore joins the blank status word (pinned by a test); a lone dash already did. Alternative considered: apply it to every column except company and job name; rejected because a placeholder company or job name cannot be renamed in the preview.
- **Joined remarks:** remarks columns, "Source:" columns and a kept status word are cut to 5,000 code points, never splitting a surrogate pair, and the card shows a "Notes shortened" chip. Before, such a row was stuck on Needs fix because remarks cannot be edited in the preview.
- **One column:** a paste with only one column stops at the column step with "Only one column was found. Paste a table with separate company and job name columns, with a header row."; delimiter detection is unchanged (smarter tab detection is deferred in the ROADMAP).

---

# Decision: The applications list is sorted on the server, newest applied first
- **Date:** 2026-12-07
- **Decision:** `GET /applications` takes `sort` (`date_applied`, `updated_at`, `company`, `status`) and `order` (`asc`, `desc`). The default order changes from newest created first (2026-10-21) to newest applied first, with undated rows last.
- **Server, not client:** the list is paginated with offsets, so a client sort would order only the rows already loaded and "Load more" would then add rows out of order. The client sends a key from an allow list, never a column name, and never works out a row's position: when a status change could move a row, it drops the cached list and refetches.
- **Order:** `company` ignores case; `status` is an explicit pipeline order, not alphabetical and not the Postgres enum's implicit order. Rows without a date are last in both directions. `company` and `status` break ties by date applied, newest first; `id` makes every order total, so paging is stable.
- **Narrows the in-place status change of 2026-11-09** (as restated on 2026-11-10, "Patch in place, no refetch": "At 1280 the list pane keeps its rows, its Load more pages and its scroll"). That now holds only while the cached list is kept. A list is dropped and refetched, with a skeleton and without its extra pages, when the row's sort value changes, when the row joins a filtered list, or when an incomplete All or old-status list does not hold the row. The 2026-11-10 rule that inserts a joining row at its place is replaced by the drop. Those entries stay as written.
- **No index:** the query already filters on the indexed `created_by`, and one user has at most a few thousand rows (the import cap is 2000), which Postgres sorts in memory. Alternative considered: an index on `(created_by, <key>)` per key; rejected as four indexes that would barely help.
- **Follow-up view:** it keeps its own order (quietest first), so `sort` or `order` with `follow_up=true` is 422.

---

# Decision: Flag near duplicates, never block them
- **Date:** 2026-12-07
- **Decision:** the import preview and the pending inbox cards name one of the caller's applications that might be the same job ("Might be the same as: <company> - <job name>"). For flagging only, this supersedes the exact-only "Duplicates" bullet of "Import with preview" (2026-12-06) and the "server-side fuzzy matching" rejection of "Import guesses the mapping, the user confirms it once". Both entries stay as written.
- **Rule:** company and job title are compared as sets of words after NFKC and case folding, with `.` and the straight or curly apostrophe removed and other punctuation read as a space. Titles must have the same words: order is ignored and every word counts, so "Engineer, Backend" matches "Backend Engineer" but "Senior Software Engineer" does not match "Software Engineer". Company words drop inc, incorporated, corp, corporation, co, company, ltd, limited, llc, pte, plc and the, and must then be equal or one a subset of the other. An empty set never matches, because it would be a subset of everything. Exact matches stay with the existing tracked check, and the oldest application wins.
- **"Philippines" and "PH" are kept:** the subset rule already covers "Accenture" against "Accenture Philippines", and dropping them would turn "PH Bank" into "bank".
- **Flag only:** the import commit, `POST /suggestions` and accept are unchanged. A flagged import row starts unticked and a ticked one is created like any other. False positives (a shared company word) are acceptable because nothing is decided for the user.
- **One query per request:** the caller's applications are read once and matched in memory, instead of one scan per row.
- **No migration:** nothing is stored; the flag is worked out per request.
- **Deferred:** a flag in the status-change application picker, which is a client-side list and would need re-ranking.
- **Rejected:** edit-distance libraries, LLM matching, storing the match on the suggestion, and merging automatically.

---

# Decision: Exact before near in the inbox, and `lower()` decides exactness
- **Date:** 2026-12-07
- **Decision:** a pending inbox card first looks for the application an accept would link to (the stored job URL key, then company and job name with `lower()`, oldest first) and flags it with `kind: "exact"` ("You already track this: <company> - <job name>"). Only then does it look for a near match (`kind: "near"`). The import preview `near` is unchanged and has no `kind`.
- **Why:** the inbox list never ran the tracked check, so a card for a job that was already tracked got no flag, or a near flag for a different application than the one an accept links to. Two pending cards for the same job showed the problem after the first was accepted.
- **`lower()` for exactness:** `near_match` skipped exact pairs with `casefold()`, but the SQL check uses `lower()`; "Straße GmbH" against "STRASSE GmbH" was neither tracked nor flagged. Now both use `lower()`, and the word comparison keeps `casefold()`.
- **A different job URL is not a signal:** it is not used to rule a near match out, because the same posting has different URLs on different boards.
- **Frontend:** an accept that created an application reloads the pending list, so the other cards get the flag. Known limit: a card whose decision is in flight can briefly come back and then get a 409, which removes it with a banner, and the reload's `pending_count` can also leave the badge one too high until the next refresh.
- **`lower()` is not exactly Postgres `lower()`:** they agree for nearly all text, except Greek final sigma and Turkish dotted I (Python lowercases 'ΟΔΟΣ' to 'οδος' and 'İ' to 'i̇'); such a pair is then neither tracked nor flagged exact, which is the same gap as before for those letters.

---

# Decision: The Gmail script's access, memory and handling of unreadable mail
- **Date:** 2026-12-08
- **Access:** the script uses the Advanced Gmail service with `gmail.modify`, plus `script.external_request` and `script.scriptapp`. `GmailApp` needs the full `mail.google.com` scope, which also allows permanent deletion. `gmail.modify` can still send mail, so a test fails if the built file contains a call that sends, deletes, forwards or trashes.
- **Three script properties** besides the token: `TALAAN_LAST_COMPLETE` (when the last finished pass started), `TALAAN_RESUME_BEFORE` (where a split pass continues) and `TALAAN_CHAIN_STARTED` (when that pass began). They are window bookkeeping, not a list of processed mail: the server's `source_key` dedupe handles repeats.
- **No notes field:** `rule_label` and `from_domain` carry the context, so no migration and no free text that could hold mail content.
- **Labels are guesses, not the processed marker:** they show what a rule thought and are added after Talaan has the suggestion. The script never searches by label, so a later email in a labelled thread is still read.
- **Unreadable messages:** a message is read twice, then skipped and counted. A rate limit or server error from Gmail is retried after 1, 2 and 4 seconds instead; if it persists, the run stops, posts what it read and changes no property, so the next run reads that message again. The resume cursor of a split pass goes before a message that was fetched but could not be decoded; a message whose fetch failed has no date, so it is passed once something older is read.
- **Outage:** once at least 8 reads have been tried, more than a quarter of them failing is an outage: reading stops, no property changes and the run is not marked complete. The same applies, however few reads there were, when none of them succeeded. What was read is still posted.
- **First backfill:** a run that reaches the end with a failed read (and no outage, with at least one message read) is not marked complete and starts the 30 days again.
- **"Role not stated":** such a card is sent without `job_url`, so no URL match can attach it and the inbox shows the application picker.
- **401 or 403:** the run throws instead of logging, so Apps Script sends its failure email and the owner learns that the token needs replacing.
- **Accepted:** a message that cannot be read can be lost, for example when the cursor of a split pass has moved beyond it and a later part finishes.
- **Accepted:** a split pass can stall. If none of the messages a run lists can be read (for example the only remaining one), or if at least 8 are tried and more than a quarter keep failing, the run is not complete and the cursor stays, so newer mail waits until those messages are too old to be searched: up to about 60 days, or until they are 30 days old during the first backfill.
- **Accepted:** a message that meets a rate limit or server error on every run blocks the older mail until it leaves the search window; unread older mail leaves first and is never read.
- **Rejected:** holding the cursor on every failed read (one bad message stalled the whole backfill), and a fourth property listing failed messages.

---

# Decision: The Gmail script skips one email that keeps meeting a server error
- **Date:** 2026-12-23
- **Changes:** the 2026-12-08 decision, where one such email stopped every run and blocked the older mail.
- **Decision:** after the retries (1, 2 and 4 seconds), the first email in a run that still meets a Gmail server error is skipped and its message ID is logged. A second one in the same run halts it as before: what was read is posted and no property changes.
- **Why:** one failing email says something about that email, two say something about Gmail. Blocking lost all the unread older mail; skipping risks only the one email.
- **It does not hold the run back:** the skip is counted as `server_error`, not `read_error`, so it does not count towards an outage, and a run can complete even when it is the first backfill or when that email was the only one. Later runs read it again while it is in their window (at least 3 days). Other unreadable mail still restarts the first backfill.
- **Rate limits are unchanged:** they apply to the whole account, and the run saves its cursor and resumes, so skipping would only lose a good email.
- **Accepted:** a skipped email older than the next window is lost. Two emails that both always meet a server error still block the older mail until one leaves the search window.
- **Rejected:** restarting the 30 days for a skipped email (a permanent failure would keep the first backfill from ever completing until the email was 30 days old).

---

# Decision: One rule for "the same company and job title"
- **Date:** 2026-12-23
- **Changes:** the exact match on company and job title, which ignored only letter case. "Webcast Technologies, Inc" and "Webcast Technologies, Inc." counted as different companies, so accept created a second card and a status email did not attach.
- **Decision:** the exact match also ignores commas (read as a space), a period at the end of a word ("Inc." is "Inc") and extra, leading or trailing spaces. Nothing else changes: "C++", "C#" and "C", ".NET" and "NET", "Corp" and "Corporation", "10,000 Co" and "10000 Co", and "J.P. Morgan" and "JP Morgan" stay different. Every place that decides sameness (accept, POST /suggestions, the inbox flag, import preview and commit) uses one Python function, `name_key` in `app/suggestions/matching.py`. The SQL `lower()` comparison is gone, so no second copy can drift.
- **Why:** Python and Postgres already disagree on some lowercase letters, and a SQL version needs regexes that are slower and cannot be shared with the near check. The word split of the near flag drops `+` and `#`, so it could not be reused.
- **Locking:** unchanged. Accept reads the application names after the user-row lock it already takes, then locks the matched ids FOR KEY SHARE, oldest first, and links the first that still exists. If the only twin was deleted in between, accept creates a new card; if the oldest of several was, it links the next. POST /suggestions reads the names once, after its user-row lock, and counts the rows that still exist for a status change.
- **Cost:** at 2,000 applications on the test database (median of 9), a single accept goes from about 24 ms to about 48 ms, a one-item POST /suggestions from about 29-36 ms to about 53 ms (it now reads every application once), and a 200-row import preview from about 480 ms to about 47 ms (one read instead of one query per row).
- **Accepted:** if both "X, Inc" and "X, Inc." already exist with the same title, a status email attaches to neither and the user picks; a new job links to the older one. Inbox status cards created before this change are not re-matched. Existing cards are not merged or edited. A name changed by someone else between the read and the lock gives the same result as the change a moment after the accept.
- **Rejected:** `regexp_replace` in SQL with a Python twin and a parity test (slower and able to drift), and a new TypeScript rule (the frontend decides nothing).

---

# Decision: A work mode can be "Not set" (NULL)
- **Date:** 2026-12-26
- **Changes:** `job_applications.mode_of_work` was NOT NULL, so an accepted inbox suggestion and an import with no mode saved `on_site`, which was made-up data.
- **Decision:** the column is nullable and NULL means "Not set" (no fourth enum value). An accepted suggestion saves NULL. An import with no mode column or an empty cell saves NULL (the browser sends `null`; an unrecognised word is still a 422). The web add and edit forms offer Not set, preselected on create; lists, the Markdown export and Copy for AI leave the mode out, and the detail leaves the row out. The JSON export has `"mode_of_work": null`. Existing rows are not changed and there is no backfill. The browser extension still asks for a mode.
- **Migration:** `f3a9c6d2b714` drops NOT NULL. Its downgrade refuses while any row is NULL (it names the count), like the earlier `saved`/`date_applied` migration, because filling them with a mode would invent the data this removes.
- **Deploy:** migrate Neon before merging; old code never writes NULL. Between the Vercel and Render deploys a new web against the old API gets a 422 when it saves Not set and when it imports rows with no mode, and an old web against the new API cannot load a NULL row until Vercel is live. Once a NULL row exists, rolling the code back needs those rows to get a mode first; fix forward.
- **Rejected:** a `not_set` enum value (every reader would need to treat it as empty, and the ENUM cannot lose a value), and filling NULL with `on_site` on downgrade.

---

# Decision: Toasts raised while a dialog is open are shown inside it
- **Date:** 2026-12-29
- **Changes:** every `Dialog` uses `showModal()`, which makes everything outside the dialog inert. The toast stack lives outside it, so a toast raised while a dialog was open was painted behind it, could not be clicked or focused, and was missing from the accessibility tree. When a request failed and the dialog stayed open (Change status and Delete interview on the application detail, Delete application, Revoke token, Revoke invite, Delete invite request), the error was reported only by that toast and it looked as if nothing happened. An error toast already on the page when a dialog opened was also stuck until the dialog closed.
- **Decision:** `Dialog` renders a `ToastSlot` at the end of its content while open. The provider keeps the open slots and portals a second pair of live regions (alert and status) into the newest one; the toasts show there, and with no open dialog they show on the page as before. The page's own regions stay mounted. The slot is in the dialog's flow, `sticky bottom-0`, and lets taps through (`pointer-events-none`). Dismissing a toast inside a dialog moves focus to the next toast, else to the control focused before it, else (focus was on `<body>`, as after a failed delete) to the dialog's title, so focus stays in the dialog. The six callers do not change.
- **Compared (Chromium 153, static page, 1280x900 and 360x480):** (a) showing the existing region in the top layer with `popover="manual"` paints it above the dialog, but it is still outside the modal dialog, so it stays inert: not in the accessibility tree, not focusable, not clickable. (b) Rendering it inside the open dialog passes all three: visible, exposed as an alert, dismissible by mouse and keyboard. (a) fails two of the three requirements.
- **Why not an inline banner in each dialog, as Delete account does:** it needs a change in all six callers, and the next dialog could repeat the bug.
- **Position:** in the dialog's flow, not fixed. Today's fixed position would cover Cancel on a phone, where the dialog is a bottom sheet.
- **Accepted:** the dialog grows by the toast's height when a failure appears, so its buttons move. An undismissed error moves to the page when the dialog closes (errors stay until dismissed, DESIGN.md 6.9), and a screen reader may read it a second time. An error left undismissed on the page is likely to be read again each time any dialog opens, because the dialog's live regions mount already containing it, as well as when a dialog closes. Dismiss ends it. Avoiding it would mean tracking which toasts were already announced. "Likely" because real speech has not been tested. A success toast that moves restarts its 4 seconds.
- **Checked:** `scripts/e2e-dialog-toasts.cjs` fails a request with a 500 in each of the six dialogs at 1280x900 and 390x844 and checks that the toast is the topmost element at its centre, sits in a non-ignored alert node of Chromium's accessibility tree (a region that existed before the failure), can be dismissed by click and by keyboard with focus kept in the dialog (including when focus was on `<body>`), lets taps through the strip around it, and leaves the buttons clear when the dialog is scrolled to its end. The accessibility tree shows that the alert is exposed, not that a screen reader speaks it; that needs a check with NVDA or VoiceOver.

---

# Decision: Toasts in a dialog scroll into reach, repeated errors replace each other, page successes stay on the page
- **Date:** 2026-12-29
- **Changes:** follows the entry above (toasts inside the open dialog). Review of that change found two problems. (1) On a 375x667 phone the Change status dialog is 624px of a 635px maximum: a failed save adds a toast in the `sticky bottom-0` slot, which covers Cancel, and two toasts also cover "Update status". After a failed save the dialog moves focus to the checked radio, which scrolled the dialog back to the top and covered the buttons again. (2) A success toast already on the page moved into a dialog that opened next, restarted its 4 seconds, then vanished and moved the dialog's buttons under the user's finger (a tap on Cancel could land on Delete).
- **Decision (scroll):** while toasts show in a dialog, the dialog gets an inline `scroll-padding-bottom` equal to the slot's height plus the dialog's own bottom padding (Chromium's sticky rectangle leaves that padding out), removed when none show and on unmount. When a toast newer than those there when the dialog opened arrives, the dialog is scrolled to its end (`scrollTop = scrollHeight`). A toast carried in at opening does not scroll, so a long dialog still opens at its title. `scrollIntoView` on the slot was measured on a static Chromium page and does nothing for a sticky box; setting `scrollTop` works.
- **Decision (identical errors):** an error with the same message as one showing replaces it (the old one is removed, the new one is appended with a new id, so it is a new element and is announced again). This applies on the page as well as in dialogs. Successes still stack. Rejected: refocusing the radio without scrolling, which can leave keyboard focus off screen under the toast.
- **Decision (page successes):** a dialog records the next toast id when it opens. A success with an older id stays in the page's status region (the same mounted component, so its timer keeps running); every error and any newer success goes to the newest open dialog. This replaces "a success toast that moves restarts its 4 seconds" from the entry above for a success already on the page when a dialog opens. Rejected: reserving room for the slot's height, which would leave a gap in every dialog to cover a case that is rare.
- **Correction:** the entry above said focus stays in the dialog when a toast is dismissed. That is not always true. Focus goes to the next toast's Dismiss; else to the last control focused before focus entered that stack; else, only when there was no such control and in a dialog, to the dialog's title. If that control is disabled or gone at that moment, focus can fall to `<body>` (ROADMAP backlog).
- **Accepted:** different errors can still stack and cover buttons until the user scrolls. An old error carried into Change status on a short phone can cover Cancel until the user scrolls, because a carried-in toast does not scroll the dialog.
- **Checked:** `scripts/e2e-dialog-toasts.cjs` now also runs at 375x667 for all six dialogs and checks that confirm and Cancel are in the viewport and not under the toast after the first failure, before anything in the script scrolls; for Change status, after two failures in a row, and with the dialog at the top and Tab moving from the radios to Cancel; and that a success on the page when a dialog opens stays out of it and the dialog's buttons do not move when it expires. Unit tests in `tests/components/toast.test.tsx` cover the placement, the scrolling, the scroll padding and the replacement. Chromium only, with the accessibility tree and layout rectangles; no screen reader was run.

---

# Decision: Restore a JSON backup (POST /restore)
- **Date:** 2026-12-29
- **Decision:** `POST /restore/preview` and `POST /restore` read the file `POST /export?format=json` writes. Restore adds what is missing, skips what exists and never deletes. An application that exists is skipped whole, interviews included; the preview counts the interviews that will not be added. One bad record refuses the file and nothing is written. The suggestions inbox stays out of the backup. No migration.
- **One to one matching:** "exists" is the existing duplicate rule (URL key, else company and job name by `name_key`), and each existing application can satisfy only one record in the file. Passes run over the whole file, strictest first: URL, name and `created_at`; URL and name; URL only; name only. So a loose match cannot take another record's exact partner. `created_at` never matches anything by itself; it only tells identical twins apart, so when one of two twins was deleted, that one comes back and not a copy of the one that was kept. `matching.py` is unchanged: restore uses its `name_key` and the URL key, not `exact_match`, which always answers the oldest application and cannot keep count.
- **Rejected: every record compared with the account on its own** (the first plan). Two twins in the file and one in the account would both count as existing, so the deleted twin could never be restored.
- **Rejected: one pass in file order.** A record that matches only by name could take the application that is another record's exact partner, and that other record would then be created as a duplicate.
- **Rejected: the import's repeat rule,** which skips repeats inside the file. It would drop twins the user made on purpose, and a backup restored into an empty account would not be the same.
- **Format:** still `schema_version` 1. The git history of `app/export/` has three commits (#50, #51, #60) and the JSON keys are the same in all of them; since 2026-12-26 `mode_of_work` can be `null`, which files from before never hold. So one reader covers every file made so far. `tests/imports/fixtures/backup_v1.json` keeps it that way, and a test fails when a column is added to a model but not to the backup. Bump the version only when keys or their meaning change, and keep reading the old one.
- **Accepted:** an application renamed after the backup, with no matching URL, comes back as a new one. Pairing is greedy inside a pass, so in an odd mix of partial matches a record can be created that a cleverer pairing would have placed; a file restored twice always gives 0 new.
- **Limits:** 3.5 MiB (Vercel's documented limit for a request through `proxy.ts` is 4 MB), and the export's caps of 2000 applications and 5000 interviews. The import's rate limits are shared.

---

# Decision: Restore refuses an impossible file before it checks the records
- **Date:** 2026-12-29
- **Problem:** the 3.5 MiB body cap did not bound memory. Pydantic collects every error in a file before the list is cut to 50, and the parsed JSON itself can be 50 times the size of the text. One signed-in user could take the API down for everyone (one worker, 512 MB) with one preview of a file full of `{}`. Caps on records alone would not cover it: one record with 330,000 unknown keys, one interview with as many, or deeply nested lists in one field cost hundreds of MB too.
- **Decision:** in this order: (1) count the opening brackets outside strings and refuse over 20,000 (the largest export has about 9,000); (2) parse, refusing any object with more than 50 keys (an application has 13); (3) refuse more than 2000 applications or 5000 interviews in the file, with the 409 the restore already gives; (4) validate record by record and stop once 50 errors are found. Inside a record only the first bad interview is reported (`FailFast`). One file is parsed at a time, behind a lock, so many requests at once do not add up.
- **Measured** (`_parse` in a fresh process, peak of the whole process, 84 MB of it the idle API; bodies of 3.5 MiB):

| Body | Before | After |
|---|---|---|
| applications: `{}` repeated | over 3500 MB, stopped at 18 s; aborts at a 6 GB limit | 88 MB, 0.01 s |
| one record, interviews: `{}` repeated | over 3500 MB, stopped at 22 s; aborts at a 6 GB limit | 88 MB, 0.01 s |
| one record, interviews: `0` repeated | 2357 MB, 27.4 s | 107 MB, 0.23 s |
| one record, unknown keys | 441 MB, 3.3 s | 134 MB, 0.44 s |
| one interview, unknown keys | 518 MB, 2.1 s | 134 MB, 0.39 s |
| unknown keys at the top | 417 MB, 1.2 s | 134 MB, 0.43 s |
| nested lists in `remarks` | 256 MB, 0.7 s | 88 MB, 0.01 s |
| the largest valid backup (3.2 MiB) | 103 MB, 0.1 s | 102 MB, 0.3 s |

  The worst body found after the fix (one empty key repeated) peaks at 142 MB. Thirty at once, the hourly limit of one user, peak at 323 MB. A test runs seven of these bodies in a child process and fails at 100 MB over the idle API.
- **Accepted:** a file with more than 5000 interviews is refused even when they all belong to applications that would be skipped; no export can write one. While one file is parsed, other restores wait, and each holds a worker thread. JSON must be UTF-8 (the browser always sends that).
- **Rejected:** only the record caps (see Problem), a smaller body cap (real backups need the room, and 150 KB was enough for 600 MB), and `FailFast` on the applications too (one error at a time would make a damaged file slow to repair).

---

# Decision: Restore accepts dates one day outside 1900 to 2200
- **Date:** 2026-12-29
- **Problem:** an interview's year is checked in the offset the client sent, but the export writes UTC. One saved as `1900-01-01T00:00+08:00` is exported as 1899, and because a restore is all or nothing, that one date refused the whole backup.
- **Decision:** the restore accepts 1899-12-31 to 2201-01-01 in UTC, the widest an offset can move an accepted date. The interview routes are unchanged.
- **Rejected:** checking the UTC year when an interview is created. Backups and rows that already exist would still fail.

---

# Decision: Every route has a 64 KiB body limit
- **Date:** 2026-12-29
- **Problem:** FastAPI reads and parses a JSON body before auth and the rate limits run. Only suggestions, import and restore had a limit, so anyone could send `/signup` or any other JSON route a body of any size, to one worker with 512 MB.
- **Decision:** a small ASGI middleware (`app/body_limit.py`) limits every route to 64 KiB, on `Content-Length` and again while streaming. A route that needs more calls `read_body(request, max_bytes)`, which raises the limit for that request only. The suggestions, import and restore limits did not change. A new route gets 64 KiB without doing anything, and a test sends an oversized body to every route that declares one.
- **The number:** the largest valid body the web app or the extension can send is an application with every field full, 42.8 KB in UTF-8. An interview is 31.3 KB, a lookup 8 KB, everything else under 8 KB.
- **When it is checked:** when the route reads the body, not when the request arrives. So import, restore and suggestions still answer 401 first and still count a 413 against their rate limit. On other routes the 413 comes before auth and is not counted, like a 422 for bad JSON.
- **Accepted:** a hand-written client that writes every emoji as `\uXXXX` can turn a valid application into 91 KB and gets a 413. `account_name` and unknown signup fields still have no length rule of their own; this limit is their only bound.
- **Rejected: Starlette's `RequestBodyLimitMiddleware`.** When `Content-Length` is over the limit it replaces any answer with a plain-text 413, so an import without a session would answer 413 instead of 401 and the JSON `detail` would be lost. FastAPI does not expose its per-route setting either.
- **Rejected: an app-wide dependency** (FastAPI parses the body before dependencies run) and a list of paths in the middleware (it can drift from the routes).

---

# Decision: A raised body limit is read into one buffer
- **Date:** 2026-12-29
- **Problem:** `read_body` used Starlette's `request.body()`, which keeps every received chunk as its own object until the end. The limit counts body bytes, not that overhead, so a signed-in user could send a 3.5 MiB restore in 2-byte chunks and use 230 MB of the API's 512 MB.
- **Decision:** `read_body` adds each chunk to one `bytearray`. `BodyLimit` still does the size check.
- **Measured** (traced Python memory, ASGI messages fed straight to `BodyLimit` and a route; uvicorn can join chunks that arrive together, so a real client may do less):

| Body | Before | After |
|---|---|---|
| 3.5 MiB in 2-byte chunks | 229.9 MB | 3.9 MB |
| 3.5 MiB in 16-byte chunks | 35.3 MB | 3.8 MB |
| 3.5 MiB in 64 KiB chunks | 7.4 MB | 3.8 MB |

- **Accepted:** the 64 KiB routes still go through `request.body()`, because FastAPI reads a declared body itself. In 2-byte chunks one such request holds 1.5 MB and peaks at 4.1 MB. Through the whole app it peaks at 21.8 MB, and at 20.4 MB with 16-byte chunks: nearly all of that is garbage the two `http` middlewares leave for each message until Python collects it, not chunks being held.
- **Rejected:** joining chunks inside `BodyLimit` for every route. It would make the middleware read the whole body ahead of the route, for a gain of about 1.5 MB held per request.

---

# Decision: At most 50 validation errors in a response
- **Date:** 2026-12-29
- **Problem:** each unknown key in a body is an error of its own. Anyone could post 58 KB of short keys to `/invite-requests` and get a 657 KB answer, without a login and without being counted, because validation fails before the rate limit runs.
- **Decision:** the 422 handler in `app/main.py` returns the first 50 errors, so every route is covered, new ones too. The per-item `errors` that `POST /suggestions` and `POST /import/preview` return inside a 200 have the same limit for each item. One constant, `MAX_ERRORS`, which the restore already used. The request above now gets 5 KB.
- **What clients see:** a model reports its own fields before unknown keys, so junk cannot push out a real field's error. The forms show one error per field and have far fewer than 50 fields, the extension shows only the first, and the Gmail script logs field names. Only an import commit can really have more than 50, with many bad rows: the browser checks the rows first, and if the server still refuses more than 50, the rest are marked on the next try. Nothing is written until all rows pass.
- **Accepted:** Pydantic still builds every error before the list is cut; the body limit bounds that. The limit is per item, not per response, because a preview row with its errors left out would look valid.
- **Rejected:** counting these requests against the rate limit. FastAPI validates the body before the route runs, so it would need the limiter moved on every route.

---

# Decision: Render's hibernate answers mean asleep
- **Date:** 2026-12-30
- **Problem:** when the free Render service sleeps, Render answers for it. Through Vercel, `GET /api/v1/health` returned `429`, `text/plain`, `x-render-routing: hibernate-rate-limited`. Opened directly in a browser, the same page returned `503`, `x-render-routing: hibernate-pending-wake`, `retry-after: 5`, and then the service woke. `ServerGate` let any 4xx except 408 through as "awake" (2026-12-03), so the app opened too early and showed errors, and `errorMessage()` called every 429 "Too many attempts".
- **Header evidence** (plain GETs to the live site, server awake): `x-render-origin-server`, `rndr-id`, `cf-ray`, `cache-control` and `content-type` pass through Vercel on 200, 401 and 404; `server` is replaced by `Vercel`; `x-render-routing` passes through (from the capture above). Whether `retry-after` passes on a hibernate answer is not confirmed, because the server was awake: the code uses it when present and its own delays when not. Our API's errors are JSON with a `detail`; Render's 429 is plain text.
- **Decision:** `request()` classifies every error once, as `ApiError.origin`: `asleep` (`x-render-routing` starts with `hibernate-`, any status), `api` (a JSON body with a `detail`) or `other` (an HTML page, Vercel's own errors). Both hibernate values are asleep. Only an answer clearly from our API counts as awake, so a deploy-gap 404 (FastAPI JSON) still opens the app and an HTML 404 now waits; Continue anyway remains after 90 s. This narrows the "any 4xx is awake" rule of 2026-12-03, which stays as written.
- **Waking screen:** polls 2, 3, 5 then 10 s, never sooner than `Retry-After`; after 3 failed tries (not offline) it shows a "Wake the server" link and keeps polling; at 90 s it stops with Retry, Continue anyway and the link. The link goes to `/wake`, which `proxy.ts` redirects (307, no cookie, no query read, fixed target) to `BACKEND_URL/api/v1/health`, opened in a new tab with `noopener noreferrer`. Vercel never calls Render here; the visitor's browser does.
- **Visibility check:** when the tab becomes visible again while the gate is up, it checks once at once. A pending wait is dropped (the loop then carries on with one timer chain), a check already running is never doubled, and after the 90 s stop it makes that single check without restarting polling or the clock: a success opens the app, a failure leaves the stopped screen as it is. Why: a hidden tab's timers run late, and after the stop nothing else would ever look again.
- **Mid-session:** a hibernate answer says "The server went to sleep. Try again in about a minute." in forms and toasts, never "Too many attempts". An in-memory flag (set by a hibernate answer, cleared by any answer from our API) makes `Banner` and `LoadError` show the wake link. The page stays mounted, so typed text is kept. No polling mid-session, so a forgotten open tab never keeps Render awake. A real rate limit from our API (429 with a `detail`) reads as before; a 429 that is neither says "isn't responding". An import commit or a restore answered by a hibernate response says asleep, try again: Render answered instead of our app, so nothing was saved.
- **Accepted:** the wake link shows on every `Banner` while the server is flagged asleep, including notices that are not errors (for example the month view's "Showing the first 200 interviews."); toasts get the message but not the link; the Chrome extension keeps "Something went wrong" for a hibernate 429 (own API client, ROADMAP backlog); the Gmail script does not retry a 429 within a run (its docs now name both causes).
- **Rejected:** a keep-alive ping or cron; moving hosting; matching only the two exact header values and treating the rest as awake; a new marker header from the API (needs a backend deploy first, and the JSON `detail` already identifies us); requiring `x-render-origin-server` (absent locally); re-showing the full waking screen mid-session (it would unmount forms and lose typed text); hard-coding the Render URL in the frontend (local and preview builds would point at production).
