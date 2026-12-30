# GO SPAce API

Express + `pg` + TypeScript over the local PostGIS database `"GO SPAce"`.
It is the app's only data source: every page reads its areas, results, OPS
and analysis from here.

Two connection pools:

- the **read-only pool** (`pool`) serves every spatial endpoint and the
  lookups; its sessions run with `default_transaction_read_only=on`, so they
  can never modify data;
- the **app pool** (`appPool`) is used only by the auth/account routes and
  writes only to schema `app` (users, profiles, activity log). Schema
  `spatial` is never written.

## Run

```sh
cp server/.env.example server/.env   # first time only; set JWT_SECRET (see below)
npm install                          # client dependencies (repo root)
npm --prefix server install          # server dependencies
npm --prefix server run browsers:install  # headless Chromium for PDF reports (≈213 MB, into server/.playwright)
npm --prefix server run migrate      # schema app migrations (idempotent)
npm run dev                          # API on :3001 + web app on :5173
```

Open http://localhost:5173. Vite proxies `/api` to `http://localhost:3001`.
`npm run dev:api` / `npm run dev:web` start just one side.

If the API is not reachable the app shows an error (EN + TH) with a retry
button; there is no fallback data.

## Endpoints

**Every endpoint needs a session** (the `gospace_session` cookie) except the
public list in `src/auth.ts` (`PUBLIC_API_ROUTES`): `GET /api/health`,
`GET /api/auth/me`, `POST /api/auth/login`, `POST /api/auth/logout`,
`POST /api/auth/register` with its lookups `GET /api/departments` and
`GET /api/positions`, `POST /api/auth/forgot-password` and
`POST /api/auth/reset-password`. One middleware (`requireApiSession`) is
mounted on `/api` before every router, so a route added later is locked
unless it is added to that list; `test/apiAuth.test.ts` walks every
registered route and checks it. Without a session: 401 `UNAUTHENTICATED`
(unknown paths too). The web app sends the user to `/login` on any such 401.

Years are limited to `MIN_YEAR`–`MAX_YEAR` (2017–2025, `src/yearRange.ts`). Any
`year=` outside that range returns 400. Later analysis rows stay in the database
but are never served. A year inside the range without results is a data error (500).

| Endpoint | Notes |
|---|---|
| `GET /api/health` | 200 if the database answers, 503 otherwise |
| `GET /api/years` | analysis years in the range, ascending; `default_year` (the UI's starting year) |
| `GET /api/ops-types` | lookup with the front end's type keys |
| `GET /api/results?year=&level=subdistrict\|district\|bangkok[&district=]` | district/Bangkok = SUM of raw sub-district values, then divided |
| `GET /api/results/series?area=` | every year for one area (`bangkok`, district or sub-district code) |
| `GET /api/ops?year=&bbox=[&type=]` | OPS with `opened_year <= year`, as `ST_PointOnSurface` markers |
| `GET /api/ops/:ops_id?year=` | polygon, entrances, network (+ length), service area, population covered (per OPS only) |
| `GET /api/service-areas?year=&bbox=[&type=]` | simplified (~10 m) service areas |
| `GET /api/ops/nearby?area=&year=` | OPS within 400 m of a district/sub-district |
| `GET /api/search?q=` | parameterized `ILIKE` over Thai/English names, 8 per group |
| `GET /api/roads?bbox=&zoom=` | zoom ≥ 15; walkable road network (`road_networks`) in the viewport, simplified by zoom, ≤ 25,000 rows (`truncated`) |
| `GET /api/population-grid?year=&bbox=&zoom=` | zoom ≥ 15; `population_grids.adjusted_population` cells, ≤ 20,000 rows |
| `GET /api/ops-polygons?year=&bbox=&zoom=` | zoom ≥ 15; OPS polygons open in the year, simplified by zoom, ≤ 3,000 rows |
| `GET /api/departments`, `GET /api/positions` | lookup rows (`app` schema) for the register and account forms; positions are the four in the report, in dropdown order (Urban Planner, Urban Planning Analyst, Spatial Data Analyst, Other last; ordered by name in SQL, not by id) |

### Auth and account

| Endpoint | Notes |
|---|---|
| `POST /api/auth/register` | names (TH + EN), email, password, `department_id`, `position_id` (an existing position); 201, active immediately (no approval); 409 `EMAIL_TAKEN` (case-insensitive) |
| `POST /api/auth/login` | sets the session cookie; any failure is the same 401 `INVALID_CREDENTIALS`; 429 `RATE_LIMITED` after 10 failures per IP per 15 min |
| `POST /api/auth/logout` | clears the cookie |
| `GET /api/auth/me` | the signed-in user, or 401 |
| `PATCH /api/account/profile` | names, `department_id` (session required) |
| `POST /api/account/password` | `current_password`, `new_password`; 400 `WRONG_CURRENT_PASSWORD`; ends the user's other sessions and renews this one |
| `POST /api/auth/forgot-password` | `email`, `language` (`en`/`th`); always the same 200 after ≥ 0.7 s, whether or not the account exists; 429 `RATE_LIMITED` (10 per IP and 3 per email per 15 min) |
| `POST /api/auth/reset-password` | `token`, `new_password`; 400 `INVALID_RESET_TOKEN` for a wrong, used or expired token; ends every session of the user; 429 after 20 attempts per IP per 15 min |

Sessions are a JWT (HS256, 8 h) in the httpOnly cookie `gospace_session`
(`SameSite=Lax`, `Secure` when `NODE_ENV=production`); the client never
stores a token. Passwords are bcrypt (cost 12): at least 10 characters with
a number and a symbol. Validation errors are 400 with `code` and a `fields`
map of per-field codes, which the client translates (EN + TH). Register,
login, failed login, logout, profile and password changes, and password
reset requests / completions are written to `app.user_activity_logs`
(a reset request for an unknown email: `attempted_email`, no user).

A password change or reset ends every existing session: each JWT carries the
user's `users.updated_at` at issue (claim `pwc`), and a session whose `pwc`
no longer matches the database is rejected (401). `users.updated_at` is only
written when the password changes.

`JWT_SECRET` (server/.env, at least 32 characters, unique per deployment):

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

### Password reset (FR-03)

`/forgot-password` → emailed link `APP_BASE_URL/reset-password?token=…`
(32 random bytes; only its SHA-256 hash is stored in
`app.password_reset_tokens`, valid 30 minutes, one use; requesting a new link
expires the older unused ones). The link is always built from
`APP_BASE_URL`, never from the request's Host header. The email (plain text +
simple HTML) is in the language selected in the app, or in English and Thai
when the request does not say; it says the link works once and expires in 30
minutes, and is signed by GO SPAce (Senior Project, Faculty of ICT, Mahidol
University).

Email settings in `server/.env` (see `.env.example`): `SMTP_HOST`,
`SMTP_PORT`, `SMTP_SECURE` (`true` for 465, `false` for 587; empty = from the
port), `SMTP_USER`, `SMTP_PASS` (Gmail: an App Password), `MAIL_FROM`,
`APP_BASE_URL`. Check them with

```sh
npm --prefix server run mail:test -- you@example.com
```

which sends one test email with the same mailer and prints only `SENT` or
`FAILED: <code>` (e.g. `EAUTH (535)`), never a setting's value. Without
`SMTP_HOST`/`MAIL_FROM`/`APP_BASE_URL` the startup log says which names are
missing, and only with `NODE_ENV=development` (set by `npm run dev`) the link
is printed to the server console instead; never in production. Tests never
send mail (a fake transport captures it).

### Decision support (signed in)

Sub-district level by default; every function also works for the 50
districts (sums of their sub-districts, then divided; `src/dssDistrict.ts`).

| Endpoint | Notes |
|---|---|
| `GET /api/dss/priority?year=[&level=district]` | sub-districts (or districts) ranked by people without access, with the cause label (median share of the 180 sub-districts, or of the 50 districts) and, for a district, how many of its sub-districts carry each label |
| `GET /api/dss/gap-grid?year=&subdistrict=` or `&district=` | a sub-district's cells, or a district's cells dissolved by distance class and critical flag (cached in memory); people per class add up to people without access |
| `GET /api/dss/recommendations?scope=citywide\|subdistrict\|district[&subdistrict=\|&district=]` | 2025 only: the citywide top 20, a sub-district's top 5, or a district's top 5 (`spatial.dss_district_recommendations`, picked for people gained inside the district) |
| `GET /api/dss/targets?year=&area=&target=` | gap to the access target; Bangkok also lists the 50 districts; a sub-district or district in 2025 gets the path to the target through its own sites |
| `GET /api/dss/alerts?year=[&level=district]` | people without access rose by ≥ 500 (sub-districts) or ≥ 1,000 (districts) |
| `GET /api/dss/change?year=&subdistrict=` or `&district=` | the change from the previous year split into OPS and population (a district: from summed people) |

### Reports (PDF)

| Endpoint | Notes |
|---|---|
| `GET /api/reports/aggregates?area=&year=` | signed in; the report's area figures: Gap Grid classes summed over the area, people without access, and the change from the previous year split into OPS and population (summed people of `dss_access_change`, access recomputed from the sums; a sub-district gives the same split as `/api/dss/change`; its alert is at 500 people, a district's at 1,000) |
| `POST /api/reports/pdf` | signed in; body `{ scope: subdistrict\|district\|bangkok, code, year, lang: en\|th }` (Bangkok's code is `bangkok`); returns `application/pdf` named `GO-SPAce_<scope>_<code>_<year>_<lang>.pdf`; 429 `RATE_LIMITED` after 5 per minute or 30 per hour per user; 503 `BUSY` while 2 reports are rendering; 504 after 45 s |

The PDF is the web app's print route (`/reports/print?scope=&code=&year=&lang=`,
also the `/reports` preview) rendered by headless Chromium (`playwright-core`;
the browser is installed by `npm --prefix server run browsers:install` into
`server/.playwright`, gitignored). The page runs at an origin that never
resolves (`http://report.gospace.invalid`), and the renderer answers every
request itself (`src/report/requestPolicy.ts`): `GET /api/*` is forwarded to
this API with the requesting user's session cookie, added on the server (the
page never holds it, and `/api/auth/*` other than `/api/auth/me` is refused);
the app's files come from the built `dist/` (or, in development, the Vite
server: `REPORT_WEB_ORIGIN`, default `http://localhost:5173` when
`NODE_ENV=development`); every other request (other hosts, non-GET) is
aborted. No token is created or stored. One shared browser, launched on first
use and closed after 5 idle minutes; a fresh context per report. Each report
writes one `app.user_activity_logs` row (`report_pdf`, user id only).

Tests: `npm --prefix server test` (Vitest + supertest, against the local
database; each test file creates `gospace-test-…@example.test` accounts and
deletes them and their log rows afterwards). `test/reportPdf.test.ts` renders
real PDFs from `dist/` (run `npm run build` first) and is skipped, with the
reason, when the browser or the build is missing; `REPORT_PDF_OUT=<dir>` keeps
the PDFs.

Bad parameters (year not an integer or not an analysis year, unknown level
or type, malformed bbox) return 400 with a message. `bbox` is
`minLon,minLat,maxLon,maxLat` in WGS 84; it is transformed to EPSG:32647
(the geometry column is never transformed, so spatial indexes are used).

Queries slower than 1 s are logged as `[slow query]`. Responses are gzip-compressed.
The viewport layers reject a missing or oversized bbox (> 0.25° a side) and a zoom below their minimum with 400.

`PGPASSWORD` is empty for local development only — set it before any
deployment.

## Migrations

`server/migrations/NNN_*.sql`, applied in order by `npm --prefix server run migrate`.
Each file is a transaction and idempotent (safe to re-run); the runner
refuses any file that mentions schema `spatial`.
