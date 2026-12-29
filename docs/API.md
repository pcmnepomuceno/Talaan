# Talaan: API Contract

Contract first. Applications (milestone 3) and interviews (milestone 4) CRUD are built. All routes live under `/api/v1`, except `/health` and `/ping`, which sit at the root (`/health` is also served at `/api/v1/health`). Items marked **Open** need a decision.

## Auth
- Browsers: session cookie (30 days), see Cookie below.
- Non-browser clients must not depend on cookies alone. Personal API tokens (see API tokens below) are sent as `Authorization: Bearer <token>`, but only three routes accept one: `GET /token/self`, `POST /export` and `POST /suggestions`. Every other route that needs a login needs the session cookie and answers 401 to a token alone. Public routes (`/login`, `/signup`, `/logout`, `/auth/reset-password`, `/invite-requests`, `/invite-requests/status`, `/health`, `/api/v1/health`, `/ping`) are unaffected.
- Every `/api/v1` response, errors included, carries `Cache-Control: no-store` (one middleware).

## Routes
| Method | Path | Notes |
|---|---|---|
| POST | `/signup` | requires `invite_code` (M9); currently answers 200, see Signup |
| POST | `/login` | 200; sets cookie |
| POST | `/logout` | 204 |
| GET | `/me` | current user, with `is_admin` |
| POST | `/account/delete` | body `{"password"}`; 204; permanent, see Account deletion |
| GET | `/admin/invites` | admin only; every invite, newest first, not paginated; see Admin invites |
| POST | `/admin/invites` | admin only; body `{note?, expires_in_days, password}`; 201 with the code, shown once |
| DELETE | `/admin/invites/{id}` | admin only; 204; an unused invite only |
| POST | `/admin/password-resets` | admin only; body `{email, admin_password}`; 201 with a reset token, shown once; see Password reset |
| POST | `/auth/reset-password` | no session; body `{token, new_password}`; 204; see Password reset |
| POST | `/invite-requests` | no session; body `{contact, note, website}`; 201 with a status token; see Invite requests |
| POST | `/invite-requests/status` | no session; body `{token}`; the request's state; see Invite requests |
| GET | `/admin/invite-requests` | admin only; every request, newest first, not paginated |
| POST | `/admin/invite-requests/{id}/approve` | admin only; body `{password}`; 201 with the code |
| POST | `/admin/invite-requests/{id}/reject` | admin only; 204; a pending request only |
| DELETE | `/admin/invite-requests/{id}` | admin only; 204; does not revoke the invite |
| GET | `/applications` | paginated; `?status=`, or `?follow_up=true&days=` |
| POST | `/applications` | 201 |
| POST | `/applications/quick` | 201; quick-add |
| POST | `/applications/lookup` | body `{url, exclude_id?}`; the caller's newest application saved from that posting, or null; see Job posting URL |
| GET/PATCH/DELETE | `/applications/{id}` | 200 / 200 / 204 |
| GET | `/applications/{id}/interviews` | paginated |
| POST | `/applications/{id}/interviews` | 201 |
| GET | `/interviews` | agenda: the caller's interviews across all applications; `?when=upcoming\|past` (required), paginated |
| GET | `/interviews/calendar` | month grid: the caller's interviews in a PHT date range; `?from=&to=` (YYYY-MM-DD, both required), not paginated, capped at 200 |
| GET/PATCH/DELETE | `/interviews/{id}` | ownership via parent application |
| POST | `/export` | cookie session or a Bearer token with `export:read`; the caller's own data as Markdown or JSON; `?format=markdown\|json` (required), `active_only`, `include_salary`, `include_contacts`; no body; see Export |
| POST | `/tokens` | cookie session; body `{name, scopes, expires_in_days?, password}`; 201 with the token, shown once; see API tokens |
| GET | `/tokens` | cookie session; `{"items": [...]}`, newest first, never the secret or its hash |
| DELETE | `/tokens/{id}` | cookie session; 204; idempotent; 404 for another user's or a missing id |
| GET | `/token/self` | Bearer token only (any scope); `{name, scopes, expires_at}` |
| POST | `/suggestions` | Bearer token with `suggestions:write` only, never the cookie; body `{"items": [...]}`, at most 50; 200 with one result per item; see Suggestions |
| GET | `/suggestions` | cookie session; `?status=pending\|accepted\|dismissed` (default `pending`); `{items, pending_count}`, newest first, capped at 200, not paginated |
| GET | `/suggestions/count` | cookie session; `{"pending": n}` |
| POST | `/suggestions/{id}/accept` | cookie session; optional body `{application_id}`; the suggestion item; see Suggestions |
| POST | `/suggestions/{id}/dismiss` | cookie session; no body; the suggestion item; idempotent |
| GET | `/health` | root (unversioned); DB check (`SELECT 1`); 503 on DB failure |
| GET | `/ping` | root (unversioned); no DB; for uptime pinger |
| GET | `/api/v1/health` | the same handler as `/health`, for the frontend's waking-up gate (the Next proxy forwards only `/api/*`); `200 {"status":"ok"}`, `503 {"detail":"Database unavailable"}`; no session, no rate limit, writes nothing |

`/health` and `/ping` are unauthenticated and unversioned so pingers and Render checks survive version bumps (DECISIONS.md, 2026-10-20). `/api/v1/health` is an alias for the browser, not a move (DECISIONS.md, 2026-12-03).

## Status codes
200 OK, 201 Created, 204 No Content (delete, logout), 401 not logged in or bad credentials, 404 not found **or not yours** (and every `/admin/invites`, `/admin/invite-requests` and `/admin/password-resets` route for a logged-in non-admin), 409 duplicate email, or on `POST /export` more records than the cap, or on `POST /tokens` 5 tokens already active, or on `/admin/invites` a used invite that cannot be revoked and the 50-unused cap, or on a suggestion accept or dismiss a suggestion already decided, or on `POST /import` more than 2000 applications in total, or on the restore routes more than 2000 applications or 5000 interviews in total, 413 a `POST /suggestions`, `POST /import/preview` or `POST /import` body over 256 KiB, a `POST /restore/preview` or `POST /restore` body over 3.5 MiB, or any other body over 64 KiB (Body size, below), 422 validation, 429 rate limited, 403 wrong password on `/account/delete`, `POST /admin/invites` or `POST /admin/password-resets`, or a blocked cross-site request, 400 invalid invite code on `/signup`, invalid reset link on `/auth/reset-password` or a refused reset target, the invite request routes add 400 (invalid request link), 403 (wrong password on approve) and 409 (requests closed, request already decided, unused-invite cap), 503 `/health` and `/api/v1/health` when the database is unreachable, or `/invite-requests`, `/invite-requests/status`, approve, `/login`, `/signup`, `/account/delete`, `POST /admin/invites`, `POST /admin/password-resets`, `POST /auth/reset-password`, `POST /tokens`, `GET /token/self`, `POST /export`, `POST /import/preview`, `POST /import` and `POST /suggestions` (a good cookie, or any token, good or bad) when the rate limiter cannot reach it (fail closed), and `POST /suggestions`, `POST /import` or a suggestion accept when the user row lock fails. On the token routes, 401 also means a missing, malformed, unknown, expired or revoked token, and 403 a token without the needed scope (or a wrong password on `POST /tokens`).

## Body size
Every route reads at most 64 KiB (65,536 bytes) of body. Over that, or with a `Content-Length` that is not a plain number: `413 {"detail": "Request body is too large."}`, checked on `Content-Length` before reading and again while streaming (the header can be absent or wrong). As with a `422`, this comes before the session check and the rate limit, so a `413` is not counted. A route that takes no body ignores one.

Larger limits: 256 KiB on `POST /suggestions`, `POST /import/preview` and `POST /import`, 3.5 MiB on `POST /restore/preview` and `POST /restore`. Those five check the session or token and the rate limit first. The code is `app/body_limit.py`.

## Errors
FastAPI default: `{"detail": "message"}`. Validation errors (422) use FastAPI's `detail` list. Clients branch on status code, not on message text. The list holds at most 50 errors on every route, a route's own fields before unknown ones; the `errors` of one item in `POST /suggestions` or `POST /import/preview` has the same limit.
Every 422 error has `"input": null`: the submitted value is never returned in `input`. `msg` and `ctx` come from the validator and can quote part of the value (an `EmailStr` error names the invalid characters in both). A NUL or a lone surrogate in a stored text field is a 422 (rejected, never stripped). The login, account-delete, invite-create, request-approve and reset-link-create passwords are only checked, never stored, and are capped at 1024 characters: a lone surrogate there is a 422 and NUL is accepted. A surrogate left in `loc` or `msg` is written as a `\udxxx` escape.

## Cookie
Name `session_token`, or `__Host-session_token` when `COOKIE_SECURE` is true (the default). Attributes: `HttpOnly`, `SameSite=Lax`, `Path=/`, `Max-Age=2592000` (30 days), no `Domain`, and `Secure` only when `COOKIE_SECURE` is true. Never `SameSite=None`. Logout and account deletion send the same name and attributes with `Max-Age=0`. A plain-http client (curl, Safari on `http://localhost`) does not send a Secure cookie back: set `COOKIE_SECURE=false` in local `.env`.

## Cross-site requests
POST/PUT/PATCH/DELETE (login and signup included) return `403 {"detail": "Cross-site request blocked."}` when `Sec-Fetch-Site` is `cross-site`, or when an `Origin` header is present, not listed in `ALLOWED_ORIGINS`, and `Sec-Fetch-Site` is not `same-origin` (a same-origin request, such as Swagger at `/docs`, skips the list). `ALLOWED_ORIGINS` is a comma-separated list of exact origins, each `http(s)://host[:port]` (default `http://localhost:3000`; case, spaces, a trailing slash and the default port are ignored; `*`, a path, query, fragment or user info fails startup). A request with no `Origin` (curl, scripts) is allowed. GET is never checked. There is no CORS: browsers reach the API through the frontend's Next.js proxy, so the API is same-site from the browser's point of view.

## Account deletion
`POST /account/delete` with `{"password": "..."}` and a valid session cookie. Deletes the user and, permanently, all their applications, interviews and sessions, in one transaction, then clears the cookie.
- `204` deleted. `401` no, expired or already-deleted session (also the loser of two simultaneous deletes). `403 {"detail": "Incorrect password."}` wrong password (not 401, so a client does not treat it as an expired session). `429` too many wrong attempts (5 per user and 10 per IP per 15 minutes; `ACCOUNT_DELETE_*` env). `503` database failure; nothing is deleted. `422` password missing or over 1024 characters (any wrong password up to that, including over 72 bytes, is the same 403).
- Used invite codes stay used (`used_by_user_id` becomes NULL). The same email can sign up again, but only with a new invite code; the old account does not come back.

## Admin invites
`GET`, `POST` and `DELETE /admin/invites` need a session whose current email is listed in `ADMIN_EMAILS` (comma separated, case-insensitive; unset or empty means nobody, so every route answers 404). No session is `401`. A logged-in user who is not an admin gets `404 {"detail": "Not Found"}` on every method, the same body as an unknown path. Known leaks: a non-admin sending malformed JSON gets `422` (FastAPI parses the body before the check), anonymous callers get `401`, not 404, and Starlette answers other methods with `405` plus an `Allow` header (for example `PUT /admin/invites`) and 307-redirects a trailing slash (`/admin/invites/`) to anyone, anonymous included, so the routes can be found. Every response, errors included, carries `Cache-Control: no-store`. `is_admin` (boolean, computed from `ADMIN_EMAILS`) is in the `/me` and `/signup` bodies; it only decides whether the UI shows the Admin link, the server checks the email again on every request.

### `GET /admin/invites`
`200 {"items": [{"id", "status", "note", "created_at", "expires_at", "used_at", "used_by_account_name"}]}`, newest first (`id` descending). `status` is `unused`, `used` or `expired`. `used_by_account_name` is the account name of the user who used it, null when unused or when that account was deleted (`used_at` is still set). There is never a code, a hash or an email.

**Pagination exception:** this list is not paginated and has no `total`, `limit` or `offset`. The cap of 50 applies to unused invites only, so used and expired rows can add up, but at friend-trial scale that is a few dozen. Add `limit` and `offset` like `GET /applications` if it grows.

### `POST /admin/invites`
Body (unknown fields are 422):
- `note`: optional string, stripped; blank becomes null; at most 200 characters (code points).
- `expires_in_days`: required, exactly `7`, `14` or `30`.
- `password`: required, the caller's own password, at most 1024 characters.

`201 {"id", "code", "note", "expires_at"}`. `code` (`TLN-XXXX-XXXX-XXXX`) is in this response only; it is stored as a SHA-256 hash, never logged and never in the list. Errors, in the order they are checked:
- `404` not an admin, `401` no session.
- `429` rate limited (`Retry-After`), the same body as the other limits. `503` when the limiter cannot reach the database (fail closed).
- `403 {"detail": "Incorrect password."}` (not 401, so the client does not treat it as an expired session).
- `409 {"detail": "There are already 50 unused invites. Revoke one or wait for one to expire."}` when 50 unused, unexpired invites exist. Used and expired invites do not count. The CLI is not capped.
- `422` validation (bad `expires_in_days`, note over 200 characters, missing password, extra field).

### `DELETE /admin/invites/{id}`
`204` when an unused invite was deleted. `409 {"detail": "This invite has been used and cannot be revoked."}` for a used one (it stays as the record of who joined). `404 {"detail": "Invite not found."}` when it does not exist, for example an invite already revoked.

## Password reset
No email is sent: an admin creates a link and passes it on. The API returns the token only; the web page builds `<origin>/reset#<token>`. Rules and reasons: docs/AUTH.md.

### `POST /admin/password-resets`
Admin gate as for invites. Body (unknown fields are 422): `email` (trimmed, lowercased) and `admin_password` (the caller's own, at most 1024 characters).

`201 {"token", "expires_at"}`, expiring 24 hours after creation. The token is in this response only (stored as a SHA-256 hash). Creating a link voids the account's earlier unused ones. Errors, in the order they are checked:
- `404 {"detail": "Not Found"}` not an admin, `401` no session.
- `422` malformed JSON (FastAPI parses the body before it runs the gate, so a non-admin gets this too). Field validation errors (a missing or bad field, an extra field) come after the gate: a non-admin with a well-formed body gets 404.
- `429` rate limited (10 attempts per admin and 10 per IP per hour, `ADMIN_RESET_USER_*`, `ADMIN_RESET_IP_*`, every attempt counted). `503` when the limiter cannot reach the database.
- `403 {"detail": "Incorrect password."}`.
- `404 {"detail": "No account with that email."}`.
- `404 {"detail": "Not Found"}` when the caller's own account was deleted during the request.
- `400 {"detail": "You can't reset your own password here."}`.
- `400 {"detail": "Admin accounts are reset with the CLI."}`.

### `POST /auth/reset-password`
No session needed. Body: `token` and `new_password` (the signup password rules). `204` on success: the password is changed, every session of the account ends (log in again) and its failed-login count is cleared (after the commit, best effort: if that clear fails the password is still changed and the count ends with its window).
- `429` rate limited (10 attempts per IP per hour, `RESET_PASSWORD_IP_*`, successes and failures counted; a 422 is not counted). `503` when the limiter cannot reach the database.
- `422` a missing field or a `new_password` that breaks the rules. The body never holds the token or password.
- `400 {"detail": "Invalid or expired reset link."}` for every bad token: unknown, expired, used, replaced by a newer one, non-ASCII or over 64 characters, its account deleted, or a link made from `/admin` that no longer qualifies when used (its creator was deleted or is no longer in `ADMIN_EMAILS`, or the account has become an admin since); that link stays unused. Links made by the CLI work for any account.
- `403` blocked cross-site request.

## Invite requests
No email is sent. A requester gets a private status token; the frontend keeps it in a link, `/request#<token>`. DECISIONS.md 2026-11-27, docs/AUTH.md.

### `POST /invite-requests`
No session needed. Body: `contact` (free text, 1 to 200 characters after stripping), `note` (1 to 1000), `website` (a honeypot that people leave empty; any JSON value, never validated or stored; missing, `null` or blank is empty). `201 {"token"}`.
- Order: schema (`422`, including an extra field, a NUL or a lone surrogate), rate limit (`429`, 5 per IP per hour), pending cap (`409 {"detail": "Requests are closed right now."}`, 50 pending by default), honeypot (a non-empty `website` gets a `201` with a token that matches nothing), insert.
- `503` when the limiter cannot reach the database. `403` blocked cross-site request.

### `POST /invite-requests/status`
No session needed. Body `{"token"}` (never in the query string). `200 {"state"}`:
- `pending`, `rejected`.
- `approved`, with `code`: returned on every call while the invite is unused and unexpired.
- `used`: the invite has been used; the stored code is cleared.
- `expired`: the invite expired or was revoked.

`400 {"detail": "Invalid or expired request link."}` for every other token: unknown, fake, deleted, non-ASCII or over 64 characters. `429` (30 per IP per hour, checked first), `422` a missing or non-string token, `503` limiter failure.

### Admin routes
Same gate as Admin invites (401, then 404).
- `GET /admin/invite-requests`: `200 {"items": [{"id", "contact", "note", "status", "created_at", "decided_at", "revealed_at"}]}`, newest first. Never a code or a hash.
- `POST /admin/invite-requests/{id}/approve` with `{"password"}`: `201 {"id", "code", "expires_at"}`, where `id` is the new invite's and `code` is the admin's one-time backup copy. The invite lasts 14 days and its note is `Request #<request id>`. Order: `429` (shared with `POST /admin/invites`), `403 {"detail": "Incorrect password."}`, `404 {"detail": "Request not found."}`, `409 {"detail": "This request has already been decided."}`, `409` unused-invite cap (same body as invite create).
- `POST /admin/invite-requests/{id}/reject`: `204`; `404`, or `409` if not pending.
- `DELETE /admin/invite-requests/{id}`: `204`; `404`. **Deleting an approved request does not revoke its invite**: revoke it with `DELETE /admin/invites/{id}`.

## Signup
`POST /signup` body: `{"email", "password", "account_name", "invite_code"}`. `invite_code` is required (missing is 422). Codes look like `TLN-XXXX-XXXX-XXXX`; case, dashes, spaces and a pasted line ending are ignored. Admins create codes on the `/admin` page (the Admin invites endpoints) or with `python -m app.admin create-invite`. A code works once and expires (default 14 days).

Unknown, expired, already used, malformed and over-length codes all return the same `400 {"detail": "Invalid or expired invite code."}`. The code is checked before the email, so `400 {"detail": "Email already exists."}` is only seen with a valid code. Any failed signup (duplicate email, 422, 429) leaves the code unused. Failed attempts count against the signup per-IP limit.

## Rate limits
`POST /login`: 10 attempts per IP and 5 failed attempts per email, per 15 minutes (a successful login removes only its own attempt from the email count; earlier failures stay counted). `POST /signup`: 5 attempts per IP per hour. Over a limit: `429 {"detail": "Too many attempts. Try again later."}` with a `Retry-After` header in seconds. The body is the same for every limit. Blocked attempts are not counted. Defaults come from env (`LOGIN_IP_LIMIT`, `LOGIN_EMAIL_LIMIT`, `SIGNUP_IP_LIMIT` and the `*_WINDOW_SECONDS` pair for each). `POST /admin/invites` allows 10 attempts per user and 10 per IP per hour (`ADMIN_INVITE_USER_*`, `ADMIN_INVITE_IP_*`), every attempt counted, successful ones too. `POST /admin/password-resets` (10 per user and 10 per IP per hour) and `POST /auth/reset-password` (10 per IP per hour) count the same way (see Password reset). `POST /invite-requests` allows 5 per IP per hour (`INVITE_REQUEST_IP_*`) and `POST /invite-requests/status` 30 per IP per hour (`INVITE_REQUEST_STATUS_IP_*`), every attempt counted; request approve uses the `ADMIN_INVITE_*` keys. `POST /export` allows 10 attempts per user per hour (`EXPORT_USER_LIMIT`, `EXPORT_USER_WINDOW_SECONDS`), every attempt counted, refused ones too (see Export). `POST /tokens` allows 10 per user and 10 per IP per hour (`TOKEN_CREATE_USER_*`, `TOKEN_CREATE_IP_*`), every attempt counted before the password check. A token allows 300 requests per hour (`TOKEN_REQUEST_*`), and failed token authentication is limited to 20 per IP per 15 minutes (`TOKEN_AUTH_IP_*`); see API tokens.

The client IP is, in order: the `X-Talaan-Client-IP` header, but only when `PROXY_SECRET` is configured and the request carries exactly that value in `X-Talaan-Proxy-Secret` (constant-time compare; the Next proxy sends both, see DECISIONS.md 2026-11-09); else, with `TRUST_PROXY=true` (only behind a proxy you control), the right-most `X-Forwarded-For` value; else the socket peer. A wrong or missing secret, or an unusable IP value, silently falls back to the next source (never an error). With `ENVIRONMENT=production` the API serves no `/docs`, `/redoc` or `/openapi.json`. Among authenticated endpoints only `/account/delete`, `POST /admin/invites`, `POST /admin/invite-requests/{id}/approve`, `POST /admin/password-resets`, `POST /tokens`, the token routes (below), `POST /export`, `POST /import/preview`, `POST /import`, `POST /restore/preview` and `POST /restore` are rate limited. `/login` returns the same 401 for an unknown email and a wrong password, including passwords over 72 bytes.

Limits are exact under concurrency (one advisory lock per key; DECISIONS.md). To check by hand, send 20 parallel logins for a fresh email. The result must be exactly 5x 401 and 15x 429:

```bash
EMAIL="burst-$(date +%s)@example.com"
seq 20 | xargs -P20 -I{} curl -s -o /dev/null -w '%{http_code}\n' \
  -X POST http://localhost:8000/api/v1/login \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"password\":\"Wr0ng!pass\"}" | sort | uniq -c
#       5 401
#      15 429
```

Inside Docker Compose (`docker compose up -d`), every request from the host reaches the `api` container from the Docker bridge gateway IP (for example `172.18.0.1`), so all local clients (browser, curl, tests by hand) share one per-IP bucket. For local work, raise `LOGIN_IP_LIMIT` and `SIGNUP_IP_LIMIT` (and `LOGIN_EMAIL_LIMIT` if needed) in `.env`; the `api` service reads `.env` through `env_file` (optional file), and its own `DATABASE_URL` still wins. Recreate the container after editing `.env` (`docker compose up -d api`).

Your IP must also have fewer than 5 login attempts in the last 15 minutes, or the per-IP limit (10) answers first (for example 20x 429). For a fresh IP every run, start the server with `TRUST_PROXY=true` and add `-H "X-Forwarded-For: 198.51.100.$((RANDOM % 250 + 1))"`. The same burst with 20 different emails from one IP must give exactly 10x 401 and 10x 429. Restart the server after pulling, because without `--reload` it keeps running the old code.

## API tokens
A personal token lets a script of the user's own call three routes without a cookie. Tokens are created in Account (the web page calls `POST /tokens`); rules and reasons: docs/AUTH.md, DECISIONS.md 2026-12-02.

**Scripts call the API directly**, not the Vercel site: base URL `https://talaan-0rhm.onrender.com/api/v1`. Send the token only in the `Authorization` header; nothing sends it in a URL or a query string. A token sent to the website (the Vercel host) is dropped by the site's proxy and gets a 401, so always call the API URL directly. Placeholder only, never a real token:

```bash
curl -s -H "Authorization: Bearer tlk_<your-token>" https://talaan-0rhm.onrender.com/api/v1/token/self
curl -s -X POST -H "Authorization: Bearer tlk_<your-token>" "https://talaan-0rhm.onrender.com/api/v1/export?format=json" -o talaan-export.json
```

- Scopes, exactly two: `suggestions:write` (`POST /suggestions` only) and `export:read`. Format `tlk_` + 43 URL-safe characters. Only its SHA-256 is stored.
- Tokens work **only** on `GET /token/self`, `POST /export` and `POST /suggestions`. Reading, counting, accepting and dismissing suggestions need the cookie: a token alone is 401 there. Every other route that needs a login, every `/admin/*` route even for an admin's token, answers 401 to a token alone; public routes are unaffected. The management routes below need the cookie session and the Origin check and are never token-accessible. `POST /logout` with only a token is a `204` that does nothing.
- On `POST /export`, any `Authorization` header at all (even empty or doubled) means the token path only: the session cookie is never read. With no `Authorization` header the cookie path is unchanged. `GET /token/self` and `POST /suggestions` never read the cookie.
- The Origin check is unchanged: a Bearer request with no `Origin` passes; a foreign `Origin` or `Sec-Fetch-Site: cross-site` on a POST is `403 {"detail": "Cross-site request blocked."}`. There is no CORS.

### Token auth errors
- `401 {"detail": "Invalid or missing token."}` with `WWW-Authenticate: Bearer`, the same for a missing header, a malformed one (wrong prefix, extra spaces, lowercase `bearer`, two headers, over-long), an unknown, expired (`expires_at <= now`) or revoked token, and a deleted user.
- `403 {"detail": "This token can't do that."}`: a valid token without the scope the route needs.
- `429` with `Retry-After`: failed attempts from this IP are over 20 per 15 minutes, or this token is over 300 requests per hour. Failed attempts are limited per IP; successes never use the IP bucket, because the IP may be shared on the direct API path. A full bucket does not stop guessing (a wrong token gets 429, a right one gets 200); 256-bit tokens make guessing infeasible.
- `503` when the limiter cannot reach the database (fail closed), for a good token too.

### `POST /tokens`
Cookie session and the Origin check. Body (unknown fields are 422): `name` (1 to 100 characters after stripping; the same name twice is allowed), `scopes` (non-empty list of `suggestions:write` and `export:read`, no repeats), `expires_in_days` (`30`, `90` or `365`, default `90`; there is no "never"), `password` (the caller's own, at most 1024 characters).

`201 {"id", "name", "last4", "scopes", "created_at", "expires_at", "last_used_at", "revoked_at", "status", "token"}`. `token` is in this response only. Errors (`401` no session and `422` validation first; then, in this order):
- `429` rate limited (10 per user and 10 per IP per hour, every attempt counted before bcrypt). `503` limiter failure.
- `403 {"detail": "Incorrect password."}` (counted; not 401, so the client does not treat it as an expired session).
- `401` if a password reset landed between the password check and the lock (the password hash changed).
- `409 {"detail": "You already have 5 active tokens. Revoke one first."}` when 5 tokens are active (not revoked and not expired).

### `GET /tokens`
Cookie session. `200 {"items": [{"id", "name", "last4", "scopes", "created_at", "expires_at", "last_used_at", "revoked_at", "status"}]}`, newest first (`id` descending), `status` is `active`, `expired` or `revoked`. Not paginated: it returns every token the user still has, and revoked and expired ones are kept for 30 days, so the list is not bounded by the 5-active cap. Never the token or its hash.

### `DELETE /tokens/{id}`
Cookie session and the Origin check. `204`, also when the token is already revoked (idempotent; the first `revoked_at` is kept). `404 {"detail": "Token not found."}` for another user's id and a missing one alike. A revoke applies to new requests; a request that has already passed token auth may still finish.

### `GET /token/self`
Bearer token only, any scope. `200 {"name", "scopes", "expires_at"}`. Errors: token auth errors above.

Changing a password with a reset link (`POST /auth/reset-password`) revokes the account's active tokens (expired ones stay expired); there is no change-password route. The daily purge deletes tokens that expired or were revoked more than 30 days ago.

## Export
`POST /export?format=markdown|json&active_only=false&include_salary=true&include_contacts=true`, no body. Needs a session cookie, or a Bearer token with the `export:read` scope (see API tokens); `401` otherwise. It returns only the caller's own applications, each with its interviews, never another user's. POST although it only reads: it writes a rate-limit event, and the Origin check covers POST, so another site cannot spend the budget or push a download (a GET with a `SameSite=Lax` cookie would allow both).
- `format` is required: missing or any other value is `422`, and the error does not echo the input. `active_only`, `include_salary` and `include_contacts` are booleans (defaults `false`, `true`, `true`).
- Active means `saved`, `applied`, `screening`, `interviewing` or `offered` (`ACTIVE_STATUSES` in `app/applications/models.py`); a status added later is not active until it is listed there. Salary means `JobApplication.salary`. Contact means `JobApplication.contact_email` only: `contact_website` and `Interview.interviewer` stay in.
- Order: rate limit (`429` with `Retry-After`, 10 per user per hour, committed before any read, so an attempt refused for size counts too), then one `REPEATABLE READ` snapshot for both queries (applications, then interviews of those applications), so an interview never appears under an application the first query missed. Applications are ordered by `created_at, id`, interviews by `scheduled_at, id`.
- Cap: more than 2000 applications or 5000 interviews is `409 {"detail": "Too many records to export. Email me and I'll send you a full copy."}`. The export is never truncated. The caps protect the free-tier server's memory.
- Markdown: `Content-Type: text/markdown; charset=utf-8`. A note for the reader that the text is data, not instructions; Counts (every status with zeros, then total; with `active_only` only the active statuses, followed by "Other statuses are not included in this export."); one group per status in enum order, empty groups skipped; one block per application with its interviews. Headings hold only our own words. Short values (company, job title, URLs, email, interviewer) are JSON string literals, so a newline in a value cannot start a new line; remarks sit in a code fence longer than any backtick run inside them, with every line indented. Times are Philippine time (`2026-12-02 15:00 PHT`). Left-out fields have no line (an application with no work mode has no `Work mode` line).
- JSON: `Content-Type: application/json`, `Content-Disposition: attachment; filename="talaan-export-YYYY-MM-DD.json"` (the Philippine date). Shape: `{"schema_version": 1, "exported_at", "options": {"active_only", "include_salary", "include_contacts"}, "applications": [...]}`; each application has `company`, `job_name`, `contact_website`, `job_url`, `contact_email`, `status`, `salary`, `mode_of_work`, `remarks`, `date_applied`, `created_at`, `updated_at` and `interviews` (`interviewer`, `scheduled_at`, `mode`, `outcome`, `remarks`, `created_at`, `updated_at`). Datetimes are UTC with a `Z`. No ids. Left-out fields are absent keys (not `null`); `mode_of_work` is `null` when the work mode is Not set; `options` tells a later import "left out" from "empty".
- Every response carries `Cache-Control: no-store` (the `/api/v1` middleware). Nothing is logged.

## Suggestions
A script of the user's own (for example a Gmail Apps Script) pushes job events it extracted with a `suggestions:write` token. The user reviews them in the inbox and accepts or dismisses each one. Nothing touches the user's applications until an accept. Rules and reasons: docs/AUTH.md, DECISIONS.md 2026-12-04.
Setting up the Gmail script that does this: [GMAIL_SCRIPT.md](GMAIL_SCRIPT.md).

### `POST /suggestions`
Bearer token with the `suggestions:write` scope only. The session cookie is never read, so a cookie-only request is `401 {"detail": "Invalid or missing token."}` and a token without the scope (for example an `export:read`-only token) is `403 {"detail": "This token can't do that."}`; the other token auth errors (above) apply too. Token auth runs before the body is read, so an unauthenticated body is never read. Each call counts once against the token's 300 requests per hour (`token:<id>`), whatever the number of items. The Origin check applies (a script sends no `Origin`).

Body: exactly `{"items": [...]}`. Checked in this order, before any item:
- `413 {"detail": "Request body is too large."}` when `Content-Length` is over 256 KiB (262,144 bytes) or is not a plain number, before reading; and again while streaming, if the body grows past 256 KiB (the header can be absent or wrong).
- `422` (FastAPI's `detail` list, `loc` `["body"]`, no input echoed) for invalid JSON (`Body must be valid JSON.`), a top level that is not exactly `{"items": list}` (`Body must be {"items": [...]}.`), or more than 50 items (`At most 50 items per request.`; the whole batch is refused).

Send **20 items or fewer per call**. The caps are limits, not a target: smaller batches keep each request short and a retry cheap.

Item fields (unknown fields are rejected, so there is no `subject`, `body` or email-address field):
- `type`: required; `new_application`, `status_change` or `discovered_job`.
- `company`, `job_title`: required; trimmed, 1 to 200 characters (the same rules as an application's `company` and `job_name`).
- `proposed_status`: an application status. Required for `status_change`, not allowed for `discovered_job`, optional for `new_application` (an accept then uses `applied`).
- `event_date`: optional `YYYY-MM-DD`, from 2000-01-01 to tomorrow in Philippine time.
- `job_url`: optional; the rules of an application's `job_url` (see Job posting URL): `http` or `https`, at most 2,000 characters, trimmed, stored as sent; blank means none.
- `source`: required; `gmail_script`, `job_alert`, `discord` or `api`.
- `source_key`: the client's id for the event (for example a message id plus a rule), trimmed, 1 to 200 characters. Optional when `job_url` is present: the server then derives `url:<type>:<proposed_status or empty>:<sha256 hex of the normalized URL>` (the normalization under Job posting URL; the status is included only for `status_change`), so the same posting with other tracking parameters or a fragment gets the same key, while different events for one job (another type, or another status for a `status_change`) do not collide. The event date is not part of the key, so the same type, status and URL re-sent on another date is a duplicate by design. With neither, the item is rejected.
- `rule_label`: optional; trimmed, 1 to 60 characters.
- `from_domain`: optional; the sender's domain, trimmed and lowercased, at most 100 characters, a hostname such as `jobstreet.com`.

Every text field rejects a NUL or a lone surrogate (never stripped). The server stores only the SHA-256 hex of `source_key` and never returns it.

`200 {"results": [{"index", "status", "id"?, "errors"?}]}`: one result per item, in input order (`index` counts from 0). For each item the first rule that applies decides its `status`:
1. `rejected`, with `errors: [{"field", "reason"}]`: the item failed validation. `field` is the field name, or `null` when the item is not a JSON object or carries an unknown field (an unknown field's name is never echoed). `reason` is the validator's fixed message and never contains the submitted value.
2. `duplicate`: this user already has a suggestion with the same `source_key`, in any status (an accepted or dismissed one is kept 90 days, so it cannot come back in that time; a pending one is purged 60 days after it arrived, so a script's search window must be 60 days or shorter, otherwise an event whose pending row was purged comes back as a new card), or an earlier item in the same batch with that key was stored.
3. `already_tracked` (`new_application` and `discovered_job` only): the user already has an application with the same URL key, or with the same company and job title (compared as under Same company and job title below). Nothing is stored.
4. `inbox_full`: the user already has 200 pending suggestions. Nothing is stored. **Retry later, and do not mark the source as processed**: the event is not in Talaan.
5. `created`, with `id`: stored as pending.

A later copy of an item answered `already_tracked` or `inbox_full` in the same batch gets the same answer again. The whole batch is one transaction, committed at the end.

Matching (`status_change` only, always among the caller's own applications): first the applications whose URL key equals the item's. Exactly one attaches it; two or more attach nothing, with no fallback, because the URL is the stronger signal. When the URL matches nothing, or the item has no URL: company and job title (compared as under Same company and job title below); exactly one match attaches it, otherwise nothing is attached and the user picks the application on accept. A `status_change` is never `already_tracked`.

`401 {"detail": "Invalid or missing token."}` also when the account was deleted after the token check. `503` when the user row lock cannot reach the database.

### Inbox routes
`GET /suggestions`, `GET /suggestions/count`, `POST /suggestions/{id}/accept` and `POST /suggestions/{id}/dismiss` need the cookie session (`get_current_user`, which never reads `Authorization`), so a token alone, even with `suggestions:write`, is `401 {"detail": "Not authenticated"}`. A request with both a cookie and a token is decided by the cookie. Another user's or a missing suggestion is 404. Accept and dismiss go through the Origin check.

**Same company and job title.** Every "already tracked" decision (`already_tracked`, the status change match, the inbox `exact` flag, the accept link, import `tracked` and `repeat_of`) uses one rule, in one place in the server: company and job title compared ignoring letter case, commas (read as a space), a period at the end of a word ("Inc." is "Inc") and extra, leading or trailing spaces; nothing else changes, so "C++", "C#" and "C", ".NET" and "NET", "Corp" and "Corporation", and "J.P. Morgan" and "JP Morgan" are different. The URL key is still checked first. Several applications can match (for example "X, Inc" and "X, Inc." both already saved): an accept links the oldest that still exists, and a status change attaches nothing when more than one exists, so the user picks. Accept reads the applications after it takes the user-row lock, so two accepts of "X, Inc" and "X, Inc." at once create one application.

A suggestion item: `{"id", "type", "status", "company", "job_title", "proposed_status", "event_date", "job_url", "source", "rule_label", "from_domain", "created_at", "decided_at", "accepted_application_id", "application", "near"}`. `application` is the matched application as it is now while the item is pending, and the application the accept acted on (created, changed or chosen) once it is accepted, `{"id", "company", "job_name", "status"}`, or `null` (no match, deleted, or not the caller's). `accepted_application_id` is the application an accept created or changed (`null` until then, and again if that application is deleted). Never `user_id`, `source_key` or `job_url_key`. `near` is `{"id", "company", "job_name", "kind"}` of one of the caller's applications, or `null`. `kind` is `"exact"` when it is the application an accept would link to (the same rule as `already_tracked`: the stored job URL key first, then company and job name as under Same company and job title, the oldest first), else `"near"`: it might be the same job (the rule under `POST /import/preview`). An exact match is looked for first, so an older near match never hides it. Only `GET /suggestions` fills it, and only for pending `new_application` and `discovered_job` items; accept and dismiss responses and decided items always have `null`. It is read at list time, is not stored, and changes nothing about what an accept does.

- `GET /suggestions?status=pending|accepted|dismissed` (default `pending`; anything else is 422): `200 {"items": [...], "pending_count": n}`, newest first (`created_at`, then `id`, descending), at most 200 items, not paginated. `pending_count` is always the pending count, whatever `status` is.
- `GET /suggestions/count`: `200 {"pending": n}`.
- `POST /suggestions/{id}/dismiss`, no body: a pending suggestion becomes `dismissed` with `decided_at`; one already dismissed is a 200 that changes nothing (`decided_at` kept). `404 {"detail": "Suggestion not found."}`, `409 {"detail": "Already decided."}` when it was accepted. `200` with the item.

### `POST /suggestions/{id}/accept`
Optional body `{"application_id": integer | null}` (unknown fields, or a value that is not a JSON integer, are 422). Applies the suggestion and marks it accepted, in one transaction, through the same create and update path (and validators) as `POST` and `PATCH /applications`:
- `new_application`: creates an application with `company`, `job_name` from `job_title`, `job_url`, `status` = `proposed_status` or `applied`, `date_applied` = `event_date` (filled with today when empty, as on create) and no `mode_of_work` (NULL, Not set).
- `discovered_job`: the same, with `status` `saved` and no `date_applied` (`event_date` is ignored).
- For `new_application` and `discovered_job`, when the caller already has the job (an application with the same URL key first, otherwise the same company and job title as under Same company and job title; the oldest wins), nothing is created: the suggestion is accepted and linked to that application, which is left as it is (a `saved` one is not moved to `applied`), and `already_tracked` is `true`.
- `status_change`: sets the application's `status` to `proposed_status`. The target is `application_id` from the body when given, otherwise the matched one. A proposed status equal to the current one changes nothing on the application; the suggestion is still accepted.

`200` with the item (`status` `accepted`, `decided_at` and `accepted_application_id` set) plus `already_tracked` (boolean; `true` only when a creating accept linked to an existing application). The list and dismiss responses do not have `already_tracked`. Errors, in the order they are checked:
- `404 {"detail": "Suggestion not found."}`: missing, another user's, or an id out of range.
- `401 {"detail": "Not authenticated"}`: the account was deleted after the cookie check. `503` when the user row lock cannot reach the database.
- `422 {"detail": "Choose an application."}`: a `status_change` with no `application_id` and no match.
- `404 {"detail": "Application not found."}`: the chosen or matched application is missing, deleted or not the caller's; nothing changes.
- `422 {"detail": "Only a status change takes an application."}`: `application_id` on another type.
- `404 {"detail": "Suggestion not found."}`: the suggestion was removed (for example purged) during the request.
- `409 {"detail": "Already decided."}`: it is no longer pending. Of two accepts of the same suggestion, one gets 200 and the other 409, and only one application is created. Two accepts of different suggestions for the same job also create one application: creating accepts take the user row `FOR NO KEY UPDATE`, so they run one at a time and the second finds the first's row.
- `422 {"detail": "This suggestion cannot be accepted."}`: the stored values fail the application validators.

These 422s carry a plain string `detail`, unlike FastAPI's list (a bad body or path id still gives the list).

The daily purge deletes accepted and dismissed suggestions 90 days after `decided_at` and pending ones 60 days after `created_at` (so stale rows cannot hold the 200 cap). Account deletion removes them all.

## Import
A user pastes a table (their own AI chat's, or from Sheets or Excel), checks every row in a preview, and turns the ticked rows into applications. The browser reads the paste (comma, tab or Markdown pipe), maps the columns and status words with the user's confirmation, and sends normalized rows; the server receives only those rows (the preview only their company, job name and link) and re-validates every field. Imported rows go straight into the applications (not the inbox). Reasons: DECISIONS.md 2026-12-06. Both routes need the cookie session (`get_current_user`, which never reads `Authorization`), so a Bearer token alone is `401 {"detail": "Not authenticated"}`. Both go through the Origin check.

Order, for both routes: session (`401`, before the body is read and before anything is counted), rate limit (`429` with `Retry-After`, committed before the body is read, so an attempt refused for size or shape counts too), then the body. The body is `{"items": [...]}` with 1 to 200 items: `413 {"detail": "Request body is too large."}` over 256 KiB (checked on `Content-Length` before reading and again while streaming), and `422` (`loc` `["body"]` or `["body", "items"]`, no input echoed) for invalid JSON, a top level that is not exactly `{"items": list}`, no items or more than 200. Limits per user, every attempt counted: 30 previews per hour (`IMPORT_PREVIEW_USER_LIMIT`, `IMPORT_PREVIEW_USER_WINDOW_SECONDS`) and 10 commits per hour (`IMPORT_USER_LIMIT`, `IMPORT_USER_WINDOW_SECONDS`). `503` when the limiter cannot reach the database, or (commit only) when the user row lock fails.

### `POST /import/preview`
Writes nothing (apart from its rate-limit event) and takes no row lock. Each item is `{"company", "job_name", "job_url"}` only (`job_url` optional): remarks, status and dates stay in the browser until the commit. Unknown fields are an error on that row.

`200 {"results": [{"index", "tracked", "repeat_of", "errors", "near"}]}`, one per item in input order (`index` counts from 0). A row that fails validation is reported on its own row and never as a `422`: `errors` is `[{"field", "reason"}]`, with `field` one of `company`, `job_name`, `job_url`, or `null` for a non-object item or an unknown field (its name is never echoed); `reason` is fixed text and never contains the submitted value. `company` and `job_name` are trimmed, 1 to 200 characters, with no NUL or lone surrogate; `job_url` follows the rules under Job posting URL. A row with errors has `tracked: false` and `repeat_of: null`. For a valid row, `tracked` is true when the user already has the job (the same check as `already_tracked` under Suggestions: the URL key, else company and job name as under Same company and job title), and `repeat_of` is the index of the first earlier valid row in the same paste with the same URL key, else the same company and job name as under Same company and job title.

`near` is `{"id", "company", "job_name"}` of one of the caller's applications that might be the same job, as stored, or `null`. It is a flag only: it is always `null` for a row that is tracked, repeated or has errors, and `POST /import` never computes it, so it never skips a row. The rule: company and job name are compared as sets of words (NFKC, case folded, `.` and the straight or curly apostrophe removed, other punctuation read as a space). The job name words must be equal (order ignored, every word counts), and the company words, without `inc`, `incorporated`, `corp`, `corporation`, `co`, `company`, `ltd`, `limited`, `llc`, `pte`, `plc` and `the`, must be equal or one a subset of the other. A company or job name with no words left matches nothing. An application with the same company and job name as under Same company and job title (the tracked check) is never `near`. The import preview `near` has no `kind`. A different job URL is not a signal: the same posting has different URLs on different boards. When several qualify, the oldest (lowest id) is returned.

### `POST /import`
The commit. Each item is `{"company", "job_name", "status", "mode_of_work", "job_url", "date_applied", "remarks", "allow_duplicate"}`; unknown fields are rejected.
- `company`, `job_name`, `job_url`, `remarks`: the rules of an application's fields.
- `status`: required, an application status. `mode_of_work`: the key is required, a work mode or `null` (Not set); `""` or an unknown word is 422. The browser sends `null` for a blank cell or no mode column.
- `date_applied`: `YYYY-MM-DD`, from 2000-01-01 to tomorrow in Philippine time (the same window as a suggestion's `event_date`, one validator). A row whose status is not `saved` must have a date, so the server's "fill in today" step never fires on an import; a `saved` row may have none (`null`).
- `allow_duplicate`: boolean, default `false`.

All or nothing for validation: if any item is invalid, nothing is written and the answer is `422 {"detail": [{"loc": ["body", "items", i, field], "msg", "type", "input": null}]}`, where `i` is the item's index, `field` is our own field name or omitted (a non-object item, an unknown field: its name is never echoed), and `msg` is fixed text.

Then the server locks the user row (below), classifies every row against the applications as they are at that moment, and skips a row that is tracked or repeated in the paste unless it has `allow_duplicate: true`. If the user's application count plus the rows to create is over 2000, the answer is `409 {"detail": "You can have at most 2000 applications. Import fewer rows."}` and nothing is written. Skipped rows do not count towards the cap, and an import that creates nothing is never refused with it, even for a user who is already over 2000 (by hand or by accepting suggestions). The cap applies to import only; creating an application by hand or accepting a suggestion is not capped. Otherwise each remaining row goes through the same create step as `POST /applications`, in one transaction.

`200 {"results": [{"index", "status": "created", "id"} | {"index", "status": "skipped", "reason": "tracked" | "repeat"}], "created": n}`. `401` when the account was deleted after the cookie check.

Lock order: the rate limit commits first, then the user row `FOR NO KEY UPDATE`, then reads and inserts, the order `POST /suggestions` and a creating accept use (docs/AUTH.md), so two imports of one user serialize: the same rows sent twice without `allow_duplicate` are created once, and two imports near the cap cannot both pass it. Nothing in this section logs a cell value.

## Restore
`POST /restore/preview` and `POST /restore` take the file of `POST /export?format=json` as the body, unchanged. Session cookie only; a token alone is `401`. Restore adds applications that are missing, with their interviews and original timestamps, skips the ones that exist and never changes or deletes anything. Rows get new ids and always belong to the caller.

Order, for both: session (`401`), rate limit (`429`; the import's own buckets, 30 previews and 10 commits per hour shared with CSV import), body size (`413` over 3.5 MiB, on `Content-Length` and again while streaming), then the file. `503` as for import. The restore then locks the user row (as `POST /import` does) and works everything out again, so an old preview cannot create a duplicate.

**The file.** `schema_version` must be the integer 1. `422` with `loc` `["body"]` and one of: "This file is not valid JSON. It may be cut off.", "This is not a Talaan backup." or "This backup was made by a newer version of Talaan." Any bad record refuses the whole file and nothing is written: `422 {"detail": [{"loc": ["body", "applications", i, "interviews", j, field], "msg", "type", "input": null}]}`, at most 50 errors, no value and no unknown key name echoed. A record with several bad interviews names the first one only. A file that no export could write (more than 20,000 objects and lists, or more than 50 keys in one object) is "This is not a Talaan backup.", and a file with more than 2000 applications or 5000 interviews is the `409` below; both are decided before any record is checked. Every key the export writes is required (`mode_of_work: null` is Not set; the key missing is an error) and any other key is refused, `id` and `created_by` included. `salary` and `contact_email` may be absent only when the file's `options` say they were left out; they are then stored empty. Values follow the rules of an application's and an interview's fields. A null `date_applied` stays null.

**What exists.** The rule of `already_tracked` (URL key, else Same company and job title), one to one: each existing application satisfies at most one record. Records are paired in four passes over the whole file, the oldest application first: URL, name and `created_at`; URL and name; URL; name. Repeats inside the file are not skipped. A record that is paired is skipped whole, its interviews too.

`200 {"exported_at", "options", "new_applications", "new_interviews", "existing_applications", "interviews_not_added", "items": [{"index", "match": {"id", "company", "job_name"} | null}]}`, the same from both routes. `interviews_not_added` counts interviews of skipped records at a time the matched application has no interview. `409` when the account would go over 2000 applications or 5000 interviews (the export's caps, so a restored account can be backed up again).

## Ownership
Another user's application or interview returns **404, never 403**, so IDs cannot be probed. Ownership checks live in shared dependencies.

## Pagination and filtering
Every list is paginated: `?limit=20&offset=0` (default 20, max 100). The one exception is `GET /admin/invites` (see Admin invites). Response:
```json
{"items": [], "total": 0, "limit": 20, "offset": 0}
```
Interviews list oldest first: `scheduled_at` ascending, ties by `id` ascending (decided 2026-10-21). Applications filter with `?status=applied` (one of the enum values). Applications are sorted by the server with `?sort=` (`date_applied`, `updated_at`, `company` or `status`) and `?order=` (`asc` or `desc`), each optional; the defaults are `date_applied` and `desc` (decided 2026-12-07; before that the order was newest `created_at` first). `company` ignores case. `status` is the pipeline order of the enum (`saved`, `applied`, `screening`, `interviewing`, `offered`, `accepted`, `rejected`, `withdrawn`, `ghosted`), not alphabetical. Rows without a date are last in both directions. Ties: `date_applied` and `updated_at` break by `id` in the chosen direction; `company` and `status` break by `date_applied` newest first (undated last) in both directions, then by `id` in the chosen direction. Any other `sort` or `order` value is 422, and so is `sort` or `order` with `follow_up=true`, which keeps its own order. A bad `status`, `limit` outside 1-100, or a negative or out-of-range `offset` gives 422, and so does `follow_up=true` together with `status`, or `days` without `follow_up=true` (alone, or with `follow_up=false`; see the follow-up list below).

### Follow-up list: `GET /applications?follow_up=true&days=7`
Applications that have gone quiet. Let `now` be the server clock and `today` the date of `now` in Asia/Manila (PHT, computed in Python, so the server's time zone never matters). An application is in the list when all of these hold:
1. Its `status` is exactly `applied`. `saved` and the other eight statuses are never listed.
2. It has no interview with `scheduled_at >= now`. An interview exactly at `now`, or later today, counts as upcoming, the same boundary as the agenda.
3. `today` minus its last activity day is at least `days`. The last activity day is the later of two days: `date_applied` (or, when it is null, the PHT date of `created_at`; through the API an `applied` row always has `date_applied`) and the PHT date of its latest interview with `scheduled_at < now`. `updated_at` is never used, so editing a note does not reset the clock.

A `date_applied` in the future gives a negative idle count, so that row is not listed.

- `days` defaults to 7 and must be an integer from 1 to 90. It is never clamped: 0, 91 and a non-integer are 422.
- `follow_up=true` with `status` is 422. `days` is only valid with `follow_up=true`: `days` alone, or `follow_up=false` with `days`, is 422. Without `days`, `follow_up=false` or no `follow_up` behaves exactly like the normal list. `limit` and `offset` work as usual.
- Order: last activity day ascending (quietest first), then `id` ascending.
- Body: `{"items", "total", "limit", "offset"}`. Each item has every field of `GET /applications/{id}` plus `idle_days` (integer, `today` minus the last activity day, always at least `days`) and `last_activity` (`"applied"` or `"interview"`; `"interview"` when the interview day is the same as or later than the applied day). Items of the normal list gain no new keys.
- There is no `as_of`. Through the clock alone, a row joins the list only at the end of the order (its last activity is exactly `today - days`, the newest allowed), so a clock crossing PHT midnight between two pages appends rows and never shifts an earlier offset. Writes (a status set back to applied, a deleted upcoming interview, an edited `date_applied`) can add a row anywhere, and the client never patches its cached follow-up list: interview writes and status changes mark it stale (it stays on screen and is refetched), while application create, edit and delete and login, logout and account deletion still drop it. A page fetched after midnight shows `idle_days` one higher than page 1; that is accepted.
- No migration: the existing `created_by` and `job_application_id` indexes serve the query (DECISIONS.md, F10).

## PATCH semantics
Partial update. An omitted field is unchanged. `null` clears a nullable field; `null` on a NOT NULL field is 422. Server-managed fields (`id`, `created_by`, `created_at`, `updated_at`) are rejected with 422 (`extra=forbid`, also on POST). `company`, `job_name`, `status` cannot be null; `mode_of_work`, `salary`, `remarks`, `contact_*`, `job_url` and `date_applied` can.

## Job posting URL
`job_url` is an optional field on applications: create, PATCH, and every read (a list item has it like the detail).
- Rules: trimmed; empty or whitespace-only means `null` (create and PATCH); at most 2,000 code points; only `http` or `https` (any case) with a host; no username or password; no whitespace or control characters; a bad port is invalid. Anything else is 422 with `loc` ending in `job_url`. The value is stored exactly as typed (trimmed), never fetched or rewritten. Non-ASCII hosts are accepted unconverted.
- The server also stores a hidden `job_url_key`, never in any request or response. It is the SHA-256 hex of the normalized URL, recomputed whenever `job_url` is sent and set to null when it is cleared. A PATCH without `job_url` leaves both alone.
- Normalization (used for the key and the lookup only): lowercase scheme and host; drop the default port (`:80` for http, `:443` for https) and keep any other; drop the fragment; drop the trailing slash of the path; drop query parameters starting with `utm_` (any case) and `fbclid`, `gclid`, `mc_cid`, `mc_eid`; sort the remaining parameters. Percent-encoding and path case are never changed, `www.` is kept (no match with the bare host), and a different `jobId` is a different posting.

### `POST /applications/lookup`
Requires a session. Body: `{"url": string, "exclude_id": integer | null}`; unknown fields are 422 (`extra=forbid`). `url` goes through the same rules as `job_url`; missing, null, empty or invalid is 422 (`loc` ends in `url`). `exclude_id` is optional and must be a JSON integer (a string, float or boolean is 422, `loc` ends in `exclude_id`): the row with that id is skipped, so the edit form can ask whether another application shares the posting without matching itself. An id that is not the caller's skips nothing and leaks nothing. A 422 here never contains the submitted value (invalid JSON gives `"input": {}` and a parser-only `ctx.error`). The URL is in the body and never in the query string because query strings reach access logs and proxies; the server never logs it. This route is a POST, so the origin check applies (docs/AUTH.md): the web form's same-origin POST through the Next proxy passes it, and the E2 extension, which calls from its own origin, will need that origin in `EXTENSION_ORIGINS`. Response 200: `{"match": {"id", "job_name", "company"}}` or `{"match": null}`. The match is the caller's own newest application (`created_at`, then `id`, descending) with the same key. Another user's rows are never matched or returned. A GET on this path is not this route: it reaches `GET /applications/{id}` and answers 422. The response is `Cache-Control: no-store` like every `/api/v1` response.

## Interviews
`POST` and `GET` are nested under the application; `GET/PATCH/DELETE` are flat at `/interviews/{id}`. Ownership runs through the parent application: another user's or a missing application or interview is 404. An interview cannot move to another application (`job_application_id` is rejected with 422).
- `scheduled_at` must carry a timezone offset (naive is 422), years 1900-2200; past dates are allowed. Postgres stores the instant, not the sent offset, so the response shows the same instant in UTC (`...Z`).
- `interviewer`: trimmed, 1-200 chars, nullable; a whitespace-only value is 422 (send `null` for none). `remarks`: max 5000, nullable. `outcome` defaults to `pending`.
- PATCH: `null` clears `interviewer` and `remarks` only; `null` on `scheduled_at`, `mode` or `outcome` is 422.

### Agenda: `GET /interviews?when=upcoming|past&limit=&offset=&as_of=`
Every interview under the caller's applications (another user's never appear, in rows or in `total`). `when` is required; a missing or unknown value is 422, as are `limit` outside 1-100 and a negative or out-of-range `offset` (defaults 20 and 0, like `GET /applications`). `upcoming` is `scheduled_at >= now`, ordered `scheduled_at` ascending then `id` ascending; `past` is `scheduled_at < now`, ordered `scheduled_at` descending then `id` descending. `now` is the optional `as_of` (ISO 8601 date-time with a `Z` or `±HH:MM` offset, percent-encoded in the query string since `+` decodes to a space); without it the server clock is used. An `as_of` without an offset, or one that does not parse, is 422. The response echoes `as_of`; a client paging one list sends page 1's `as_of` with every later page so a row crossing the boundary between pages cannot shift the offsets (no skipped or repeated row). Body: `{"items", "total", "limit", "offset", "as_of"}` where each item has the interview fields of `GET /interviews/{id}` plus `company` and `job_name` of its application, so the client needs no per-row request. No migration: the query uses the existing `created_by` and `job_application_id` indexes (DECISIONS.md, F8).

### Calendar: `GET /interviews/calendar?from=YYYY-MM-DD&to=YYYY-MM-DD`
The caller's interviews whose Philippine calendar day (Asia/Manila, UTC+08:00, no DST) falls from `from` to `to`, both days included. The server converts the range to the UTC instants `[from 00:00 PHT, to + 1 day 00:00 PHT)`, so an interview at 23:30 PHT and one at 00:30 PHT the next day land on different days. Ordered `scheduled_at` ascending then `id` ascending. Another user's interviews never appear, in rows or in `total`.
- It is a separate path from the agenda because its answer has another shape (a cap and a `truncated` flag instead of paging and `as_of`). The two modes do not mix: any of `when`, `limit`, `offset` or `as_of` on this route is 422, and `from` or `to` missing is 422.
- `from` and `to` are real calendar dates in exactly the form `YYYY-MM-DD` (`20261101`, `2026-02-30` and `2026-13-01` are 422), years 1900-2200 (like the interview form). `from` must not be after `to`, and the range is at most 62 days (inclusive). Anything else is 422 with FastAPI's `detail` list.
- Body: `{"items", "total", "truncated", "from", "to"}`. `items` has at most 200 rows with the same shape as an agenda item (interview fields plus `company` and `job_name`). `total` counts every match in the range; `truncated` is `total > 200`, in which case the later rows are missing and the client says so. `from` and `to` echo the request as dates.
- No migration: same join and indexes as the agenda (DECISIONS.md, F9).

## Saved jobs
New `application_status` value `saved` (first in order) and nullable `date_applied`, via a new migration (DECISIONS.md, 2026-10-20). When a row is not `saved` and `date_applied` is empty (create or PATCH), the server sets it to today in Asia/Manila; a client-sent date always wins. Moving back to `saved` keeps the date. Quick-add and the browser extension create `saved` rows.

## Quick-add
`POST /applications/quick` takes `{"url": "...", "company": "..."?}`. It creates a `saved` application with `contact_website=url`. Because `job_name` is NOT NULL, **Open**: placeholder (the URL's hostname) vs making `job_name` nullable for `saved` rows. Duplicate URLs for the same user: **Open** (409 vs allow).

## Open questions
1. Quick-add `job_name` placeholder and duplicate-URL behavior.
2. Should `status` accept several values (`?status=applied&status=screening`)?
