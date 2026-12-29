# Talaan — Job Application Tracker

Personal job-application tracker (log applications, status changes, interview rounds). Built in **build mode**: Claude Code implements, I specify and review (see Working Agreement). Learning-mode history: `docs/learning-mode.md`.

Scope: `docs/ROADMAP.md`; read its **Current milestone** before a task. Reference lives in docs/ and is read on demand (no @-imports):
- Schema: docs/ARCHITECTURE.md. Auth decisions: docs/AUTH.md. Frontend reference: docs/FRONTEND.md.
- Roadmap and backlog: docs/ROADMAP.md. Design: docs/DESIGN.md. Deploy: docs/DEPLOY.md. API contract (before CRUD): docs/API.md.

## Stack
- FastAPI (Python), SQLAlchemy, PostgreSQL 16 (Docker)
- Password hashing: `bcrypt` directly (`passlib` dropped: unmaintained, broken on bcrypt 5.x)
- Docker: set `COOKIE_SECURE=false` in `.env` first (plain http), then `docker compose up -d` (db + api on :8000), then `docker compose run --rm api python -m alembic upgrade head` (never auto-run).
  The `api` service reads `.env` via `env_file` (`required: false`); its own `DATABASE_URL` wins. Inside Compose every host request comes from the bridge gateway IP, so all local clients share one rate-limit bucket: raise the `LOGIN_*`/`SIGNUP_*` limits in `.env` for local work.
- Invites (admin CLI, uses `DATABASE_URL`): `python -m app.admin create-invite [--note TEXT] [--expires-in 14d]` (prints the code once), `list-invites`, `revoke-invite ID` (unused only), `create-reset-link EMAIL` (prints `/reset#<token>` once; any account), `purge` (old `rate_limit_events`, expired `sessions`, old used or expired `password_reset_tokens`, `invite_requests` (dead `code_plain` cleared, rows over 30 days deleted), `api_tokens` expired or revoked over 30 days ago, and `suggestions` (accepted or dismissed after 90 days, pending after 60), batched, `SKIP LOCKED`; daily via `.github/workflows/purge.yml`). In Docker: `docker compose run --rm api python -m app.admin ...`.
- Run: `cp .env.example .env` (then set `COOKIE_SECURE=false` in `.env` for plain http; the default true is for production), `docker compose up -d db`, `pip install -r requirements-dev.txt`,
  `alembic upgrade head`, `uvicorn app.main:app --reload --no-proxy-headers`
  (`--no-proxy-headers` keeps uvicorn from rewriting the client address from `X-Forwarded-For`;
  `TRUST_PROXY` in `.env` is the only trust switch, default false)
- Migrations: `alembic revision --autogenerate -m slug` (review the output), `alembic upgrade head`,
  `alembic check` (models match migrations)
- Tests: one-time `docker compose exec db createdb -U talaan talaan_test`, then `pytest`
  from the repo root with the venv active. Uses `TEST_DATABASE_URL` (else `DATABASE_URL` + `_test`);
  aborts unless the DB name ends in `_test`. Schema via `alembic upgrade head`; each test rolls back.

## Schema
Tables, columns and ENUMs: docs/ARCHITECTURE.md (Schema section). FKs live on the "many" side only: query `created_by`, never store lists on Users. Schema changes go through Alembic only.

## Security rules
Auth decisions (sessions, cookies, invites, rate limits, origin check, account deletion): docs/AUTH.md. Rules that always apply:
- Every application and interview route scopes to the caller through `get_current_user` (`created_by`; interviews via their parent application).
- Every route reads at most 64 KiB of body (`app/body_limit.py`). A route that needs more calls `read_body` with its own limit in a dependency, after auth and the rate limit.
- Never log or return a plaintext invite code (only the one-time CLI print, the `POST /admin/invites` response, and the invite-request approve response and status-link answer; DECISIONS.md 2026-11-27). Admin routes return 404 to non-admins (`ADMIN_EMAILS`, docs/AUTH.md). Never use `SameSite=None`.
- API tokens are accepted only on `GET /token/self`, `POST /export` and `POST /suggestions`, never on `/admin` or any other route. A token is never logged or returned except once, in the `POST /tokens` response (docs/AUTH.md).
- The session cookie's name and attributes live only in `app/auth/cookies.py`. Tokens never go in the response body or in web storage.
- `BCRYPT_ROUNDS` stays fixed after launch; never lower it outside tests.
- Production refuses to start with insecure config (`production_problems()` in `app/config.py`).
- Read docs/AUTH.md before changing `app/auth/`, `app/security.py`, `app/users/router.py` or `app/config.py`.

## Working Agreement (build mode)
1. **Claude Code implements**: models, schemas, routes, validation, auth,
   tests, Docker, deploy config. I describe the milestone; you build it.
2. **Plan first** for anything touching multiple files. Keep steps small,
   testable, and commit-sized. Ask before adding dependencies.
3. **Explain non-trivial decisions** (security, data model, concurrency,
   tradeoffs) in a few lines: what you chose, why, and the alternative. I may
   ask "walk me through X"; answer at interview level.
4. **Verify, don't assert**: run the tests/app and report what you actually
   ran. Tell me how to check it myself.
5. **Secrets stay out of git**: real config in `.env` (gitignored); only
   `.env.example` with placeholders is committed.
6. **If I approve something I clearly can't explain**, flag it once, briefly,
   and offer an explanation. Don't block progress.

Decision changes get a new dated entry in DECISIONS.md (append; never rewrite old entries).

## Standing rules
- No AI attribution in commits or PRs: no co-author trailers, no "generated by" lines, no session links.
- Never run alembic, tests or scripts against the dev database; alembic only against `talaan_test`, and print the target URL first. One exception: the e2e wrapper (`frontend/scripts/local-env.cjs`) may read row counts from the dev database, read-only, to prove it was not written to. Nothing else may touch it.
- Never put the Neon connection string in `.env` (docs/DEPLOY.md).

## Conventions
- Sync routes and sync SQLAlchemy (no `async def` unless every call inside is non-blocking).
- DB-backed checks (ownership, existence) live in dependencies, reused across routes.
- Schema changes go through Alembic migrations only (reversible, `YYYY-MM-DD_slug.py`); never `create_all`.
- Datetime columns are tz-aware and end in `_at`.
- Lint/format with `ruff`; tests in `tests/` mirroring `app/`.
- Ask before adding dependencies.

## Structure
Domain packages (`app/`). Applications and interviews have CRUD. A middleware in `main.py` sets `Cache-Control: no-store` on every `/api/v1` response.

    app/main.py, config.py, database.py, health.py, security.py (Origin check), body_limit.py
    app/auth/          router, schemas, models [Session, RateLimitEvent, InviteCode, PasswordResetToken, InviteRequest, ApiToken], dependencies, security, cookies, rate_limit, invites, admin_invites, password_resets, invite_requests, api_tokens
    app/admin.py       CLI: python -m app.admin {create-invite,list-invites,revoke-invite,create-reset-link,purge}
    app/users/         router (/me, /account/delete), schemas, models
    app/applications/  models, schemas, router, dependencies (service planned)
    app/interviews/    models, schemas, router (incl. `GET /interviews` agenda, `_now()` is the clock tests pin), dependencies (service planned)
    app/export/        router (`POST /export`), render (Markdown and JSON, no DB)
    app/suggestions/   models, schemas, router (POST by token; list/count/accept/dismiss by cookie), matching
    app/imports/       router (`POST /import/preview`, `POST /import`, both by cookie), schemas, restore (`POST /restore/preview`, `POST /restore`, both by cookie)
    tests/             mirrors app/
    gmail-script/      the Gmail Apps Script: src/, build.mjs -> committed Talaan.gs, `npm test`, `npm run build` (docs/GMAIL_SCRIPT.md)

Routers mount under `/api/v1` (`/api/v1/signup`, `/login`, `/logout`, `/me`, `/export`, `/tokens`, `/token/self`, `/suggestions`, `/import`, `/import/preview`, `/restore`, `/restore/preview`).
`/health` (SELECT 1, 503 on DB failure) and `/ping` (no DB) are unversioned at the root (`/health` also at `/api/v1/health` for the frontend gate).
`alembic/env.py` imports each domain's `models` module; add new domains there.

## Frontend

Frontend reference (components, lib, routes, cache rules, auth wiring, e2e details): docs/FRONTEND.md. Look: docs/DESIGN.md.
Next.js (App Router, TypeScript, Tailwind v4, npm) in `frontend/`; deploys to Vercel (root directory `frontend`).
- Commands (run in `frontend/`): `npm run dev`, `npm run lint`, `npm run typecheck`, `npm test` (Vitest), `npm run build`. Node 24.
- Rules: tokens only; no hex outside `tokens.css` (and `app/icon.svg`, enforced by `tests/no-hex.test.ts`); dark mode comes from the variables (`light-dark()` + `color-scheme`), never `dark:` variants; sentence case, no `uppercase`; IBM Plex Sans only (400/500/600), no mono or serif; no component library, CSS-in-JS or animation library; no new dependencies without asking.
- Forms: every form uses `noValidate` and shows our own inline errors; no native validation popups.
- Next.js here is newer than common training data; check `frontend/node_modules/next/dist/docs/` before using an unfamiliar API. `agentRules: false` stops `next dev` re-creating `frontend/AGENTS.md`.
- Components: every control at least 44 x 44; status/outcome values equal the API enums; icons are inline SVG paths in `icon.tsx`; transitions at most 100ms; DOM tests start with `// @vitest-environment jsdom`. Component list and rules: docs/FRONTEND.md.
- Auth: the browser only calls `/api/...` on the Next origin; all fetches go through `request` in `src/lib/http.ts`; `?next=` always goes through `safeNext`; never put tokens or user data in web storage.
- Local e2e: `node frontend/scripts/e2e-<name>.cjs` (Playwright via `NODE_PATH`, chromium via `PW_CHROMIUM`). Every `e2e-*`, `screens-*` and `seed-*` script uses `scripts/local-env.cjs` (API on the `_test` DB, `next dev` on free ports; `E2E_API_PORT=8100` and `E2E_WEB_PORT=3100` keep the API off :8000 and `next dev` off :3000; it sets `HIDE_DEV_INDICATOR` itself, so do not start `npm run dev` for screenshots; shots go to gitignored `frontend/.screenshots/`).
