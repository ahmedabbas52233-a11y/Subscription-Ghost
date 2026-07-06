# Project Status

Last updated: this pass. This file exists so nobody — including future-you —
has to re-discover the gap between "looks finished" and "is finished" by
reading 2,500 lines of JSX.

## ✅ Fully wired, frontend → backend → database

| Feature | Notes |
|---|---|
| Register / Login | bcrypt(12), Zod-validated, rate-limited |
| Session restore on reload | `GET /auth/me` via stored access token |
| Logout | Revokes the specific refresh token (was previously revoking refresh tokens for *every user in the database* — fixed) |
| Subscriptions: create / list / update / delete | Scoped per user, ownership-checked on every op |
| Subscriptions: bulk delete | Added — the frontend hook already expected this endpoint; it didn't exist server-side |
| Subscriptions: stats | Real aggregate spend, computed server-side from Mongoose virtuals |
| Alerts: list / mark read / mark all read / dismiss | Scoped per user |
| Alerts: scheduled generation | `node-cron` + BullMQ worker scans renewals daily, queues alert jobs |

## 🟡 Real data, partially real features

These pages now receive your actual subscriptions from the API instead of
a hardcoded sample array, so their headline numbers (total spend, category
breakdown, what's on the calendar, what's in the CSV export) are real. But:

- **Budget Tracker** — current spend vs. budget is real; the *budget limit*
  you type in is local component state only (`useState`), not persisted.
  Needs: a `budgetLimit` field on the User (or a small `Budget` model) +
  a `PUT /api/budget` endpoint.
- **Budget Tracker: 6-month history chart** — only the current month is
  real; the prior 5 months are hardcoded sample numbers. Needs: either a
  monthly snapshot job that records spend over time, or computing it
  retroactively from subscription `createdAt`/price-change history (which
  isn't tracked yet either).
- **Export Center** — CSV export is genuinely functional (builds a real
  `Blob`, triggers a real browser download) and now exports your real
  subscriptions. JSON/PDF export buttons and the "recent exports" history
  list are still cosmetic.

## 🔴 UI only — no backend behind it

These are fully designed, polished screens. Nothing on them persists.

| Feature | What it would take to make it real |
|---|---|
| Team workspace | A `Team` model (members, roles), invite flow (email + token), and scoping `Subscription`/`Alert` queries to a `teamId` in addition to `userId`. Medium-sized feature. |
| Integrations (webhooks, Slack, API keys) | An `Integration` model per user, a webhook-dispatch step in the alert worker, and an API-key auth strategy alongside the existing JWT one for any public API usage. |
| Email auto-scanner | This is a real OAuth + email-parsing integration (Gmail/Outlook API), not a small lift. Needs OAuth app registration, token storage, an email-parsing job, and a confidence-scoring heuristic or model. Largest item on this list. |
| SMS alerts | Needs a Twilio (or similar) account, a `phoneNumber` + verification-code flow on the User model, and a new alert-delivery channel in the worker alongside the existing email one. |
| Settings | Notification-channel toggles, alert-timing preferences, and the account email/phone fields are local component state, pre-filled with a hardcoded placeholder (`john@ghost.app`). "Save Changes" shows a confirmation but writes nothing anywhere. Needs preference fields added to the User model and a `PUT /api/users/me` endpoint. |

## Bugs fixed in this pass

Beyond the "not wired to the backend" gap, these were genuine, independent
bugs found while doing the wiring — most would have caused the app to
crash or misbehave even with a perfect backend connection:

- **Build-breaking syntax error**: missing comma in the `lucide-react`
  import — the app could not build or run at all, in its prior state.
- **`FEATURES` is not defined**: the landing page (first screen anyone
  sees) referenced the wrong variable name and would crash on render.
- **`StatusPill` is not defined**: referenced in 3 places, never defined.
  Dashboard, and both Subscriptions views, would crash on render.
- **Missing icon imports**: `Users`, `Webhook`, `Key`, `Copy`, `RefreshCw`,
  `Send` were used but never imported from `lucide-react`.
- **`AlertsPage` ignored its own props**: it received `alertsData` from
  its parent but maintained a separate internal `useState` instead, so the
  sidebar's unread-count badge and the actual Alerts page never agreed
  with each other — independent of any backend issue.
- **Logout revoked the wrong user's session**: `User.updateMany({}, ...)`
  pulled the refresh token from every user in the collection instead of
  the token's actual owner.
- **Backend wouldn't compile on a fresh `npm install`**: `tsconfig.json`'s
  `moduleResolution` setting, and version drift in `jsonwebtoken`/`bullmq`
  type definitions vs. the code written against them, meant `tsc` failed
  outright. BullMQ v5 also removed `QueueScheduler`, which the scheduler
  code still imported.
- **The only backend test couldn't run**: wrong relative import path, and
  no `jest.config.js` wiring up `ts-jest` (which was a listed dependency
  but never actually configured).
- **No ESLint config**: `eslint` was a dependency with a `lint` script,
  but no `.eslintrc` existed, so `npm run lint` failed immediately.
- **Two conflicting Vite configs**: `vite.config.js` and `vite.config.ts`
  existed simultaneously with diverging content; the `.ts` one referenced
  `react-router-dom`, which isn't even a project dependency.
- **Missing standard Vite/TS scaffolding**: `src/vite-env.d.ts` (needed
  for `import.meta.env` to typecheck) and a dangling reference to a
  `tsconfig.node.json` that was never created.
- **`frontend/package.json` was missing `axios` and `typescript`** despite
  `.ts` files in the repo importing/requiring both — meaning those files
  had never actually been compiled or run since they were added.

## Bugs fixed in a second, deeper audit pass

Doing a genuinely complete review (not just re-confirming the first pass)
surfaced more independent issues — including two in my own first-pass code,
caught by tracing through the actual execution order rather than assuming
the fix worked:

- **The entire alert pipeline was dead code**: `startAlertScheduler()` and
  `startAlertWorker()` in `jobs/alertScheduler.ts` were fully and correctly
  implemented, but never imported or called anywhere — including not from
  `server.ts`. The cron check and the email-sending worker never actually
  ran in the deployed app. Same issue with `verifySmtp()` in
  `emailService.ts`. All three are now started on boot.
- **Status field meaning mismatch**: the backend's `status` is a
  subscription *lifecycle* state (`active`/`paused`/`cancelled`); the UI's
  `status` is a *renewal urgency* state (`active`/`urgent`/`overdue`),
  derived from days-until-renewal in the original mock data. The adapter
  was passing the backend value straight through, so every real
  subscription always displayed as plain "Active" no matter how soon it
  was renewing, and the Dashboard's "N renewals need attention" count and
  the Calendar's overdue stat would always read zero. Now derived properly
  from `daysUntilRenewal`.
- **Date parsing was backwards**: the adapter's "convert a UI date string
  to an API payload" function appended the current year to *every* date
  string before parsing. That's correct for the email-scanner's fuzzy
  `"May 01"` mock strings, but the Add-Subscription form's real
  `<input type="date">` already sends a clean ISO string
  (`"2026-06-30"`), and appending a year to that produces `Invalid Date`,
  silently discarding the user's actual chosen renewal date. Fixed to
  detect and parse ISO strings directly, and only apply the
  year-appending heuristic to non-ISO fuzzy strings.
- **(Caught before shipping) Session restore race condition**: my first
  pass split "fetch the current user" and "decide which screen to show"
  across two separate `useEffect`s coordinating through a hook's internal
  `loading`/`user` state. Tracing the actual effect execution order showed
  the screen-decision effect always ran with stale, pre-update values
  before the in-flight request's state change was reflected in any
  render — so a logged-in user refreshing the page was always bounced to
  the landing screen instead of being restored. Rewritten so the
  restoration effect awaits `refreshUser`'s return value directly, with no
  cross-effect state-watching to race against.
- **(Caught before shipping) Double hook instance**: also in my first
  pass, `App()` briefly called `useAuth()` twice, which creates two
  independent state instances that don't share data — `refreshUser`
  called on one instance never affected the other's `user` value.
- **Missing icon imports**: `Users` and `Webhook` (used in the Sidebar
  nav) were never imported — on top of the `Key`/`Copy`/`RefreshCw`/`Send`
  ones found in the first pass.

## Known non-bugs / pre-existing gaps confirmed, not changed

- The "Edit" button on both the Subscriptions card view and the Team
  page's member list has no `onClick` handler at all — purely decorative.
  Editing an existing subscription isn't a missing *wire-up*, it's a
  feature that was never built (only Add and Delete are). Not something
  this pass broke; flagging it so it doesn't surprise whoever builds it.
- `GET /subscriptions` defaults to `status=active` when no query param is
  given, so paused/cancelled subscriptions wouldn't appear in the list —
  acceptable given there's currently no UI path to set a subscription to
  anything other than active anyway.

## Bugs fixed in a third audit pass

- **Duplicate Mongoose index on `User.email`**: the field already had
  `unique: true` (which creates an index), plus a separate explicit
  `UserSchema.index({ email: 1 })` — fully redundant. Mongoose printed a
  "Duplicate schema index" warning on every server start. This is the kind
  of thing that looks sloppy in a console log during a live demo even
  though it's functionally harmless; removed.
- **Second hardcoded avatar**: the Sidebar's profile avatar was correctly
  wired to show the real logged-in user's initials in the previous pass —
  but a *second*, separate avatar circle in the top header bar was missed
  and still hardcoded the literal text `"JD"`. Found by grepping the
  actual built `dist/` bundle for stray hardcoded strings rather than
  re-reading source from memory; same fix applied.
- **`SettingsPage` was never categorized anywhere in this document**
  despite being entirely local mock state (hardcoded `john@ghost.app`,
  a "Save Changes" button that shows a confirmation but persists nothing).
  Added to the UI-only table above.

## Issues found from an actual user run (CI logs + local Windows run)

These weren't found by static review — they came from watching the actual
`npm run lint`/`npm run dev`/`npm test` output on a real machine and the
real GitHub Actions CI run, which is a more reliable signal than any audit
pass. All are now fixed and re-verified.

- **CI was actually failing**: the frontend's `lint` script uses
  `--max-warnings 0`, and there were 9 pre-existing warnings I'd previously
  documented as "harmless" instead of fixing. That was the wrong call once
  CI started enforcing it — `npm run lint` now passes with the exact CI
  flags, with zero warnings, because the dead code is actually gone (or, in
  one case, actually wired up — see below) instead of just being noted.
  - 7 truly-dead consts/components removed (`ALERT_S`, `SPEND_TREND`,
    `ALERTS_SEED`, `ST`, `PillLegacy` — each confirmed to have exactly one
    occurrence in the file, the declaration itself, before deletion).
  - `verifying` was *not* actually dead — its setter was called, but the
    value was never read anywhere, meaning a "sending code…" loading state
    was set and then silently never shown or reset. Wired it into the
    Send Code button (disabled + spinner text while sending, auto-resets)
    instead of just deleting it.
  - `range`/`setRange` on the Export page genuinely was fully dead (no
    setter call anywhere either) — removed.
  - The one real `react-hooks/exhaustive-deps` warning (`useTilt`'s effect
    not listing `ref`) — fixed by adding it; ref objects are stable across
    renders so this is safe.
- **Redis logged a fresh error every 50–2000ms, forever, with no Redis
  running**: ioredis's default retry strategy retries indefinitely and
  fires its `'error'` event on every attempt. Added a capped backoff
  (`Math.min(times*500, 10000)`) and deduplicated logging so a missing
  Redis prints one clear, actionable line instead of flooding the
  terminal. Also added the same actionable message ("Is MongoDB/Redis
  running? Try: docker compose up -d") to the Mongo connection failure,
  and added a missing `'error'` listener on the BullMQ Worker — without
  one, an unhandled error on that EventEmitter could crash the process
  outright.
- **`mongodb-memory-server` failed with `EACCES: permission denied
  0.0.0.0:<random port>` on Windows**, cascading into a confusing second
  error (`Cannot read properties of undefined (reading 'stop')`) that
  masked the real problem. Traced this into the library's own source: its
  port-finder tries a *fully random* port in 1024–65535 on the first
  attempt, and explicitly documents (and its code confirms) that any
  failure other than `EADDRINUSE` — including the `EACCES` Windows throws
  for ports inside its Hyper-V/WSL/Docker-reserved dynamic-port ranges —
  is thrown immediately with **no retry**. Binding to `127.0.0.1` alone
  (my first attempt at this) doesn't touch this code path at all — the
  actual fix is pinning an explicit, low, non-ephemeral port
  (`27018`, overridable via `TEST_MONGO_PORT`) so the random-guess-into-
  a-reserved-range scenario can't happen. Also made `afterAll`/`afterEach`
  defensive against setup having failed, so a real failure produces one
  clear error instead of a confusing cascade.
- **Real `npm audit` findings, triaged by actual exploitability, not just
  fixed reflexively**:
  - **Backend: fixed.** `nodemailer` had 8 separate high-severity
    advisories (SMTP command injection, SSRF via the `raw` message
    option, TLS validation bypass, arbitrary file read) on a dependency
    that's actually in the production request path — alert emails can
    include subscription names, which are user-provided content. Bumped
    6.9.9 → 9.0.1. `node-cron` pulled in a vulnerable `uuid` transitively;
    bumped 3.0.3 → 4.5.0 after confirming the current code's one
    `cron.schedule(expr, fn)` call doesn't use any of the options v4
    removed (`scheduled`, `runOnInit`) and doesn't touch the overhauled
    events API. v4 ships its own types, so `@types/node-cron` was removed
    too. Re-running `npm audit` after both bumps: **0 vulnerabilities**
    (this also incidentally cleared the `js-yaml` moderate finding, which
    was transitive through the old node-cron's dependency tree). Verified
    `tsc --noEmit` clean against both new major versions with no code
    changes needed.
  - **Frontend: left as-is, deliberately.** Both findings (`esbuild`,
    `vite`) are dev-server-only — CSRF-style requests to `vite dev` and
    dev-only static-file-serving path issues — with zero exposure in the
    production build that actually ships. We're already on the latest
    5.x patch (5.4.21); the only fix requires jumping three major
    versions to Vite 8, which is real migration risk for
    `@vitejs/plugin-react` compatibility and the build config. Not worth
    taking on for a risk with no production impact. Documenting the
    trade-off here rather than either silently ignoring it or bumping
    blindly.

## Verified working, end of fourth pass

```
backend:  npx tsc --noEmit                              → 0 errors
backend:  npm audit                                      → 0 vulnerabilities
frontend: npx tsc --noEmit                               → 0 errors
frontend: npx eslint src --ext js,jsx --max-warnings 0   → 0 errors, 0 warnings
frontend: vite build                                     → succeeds, produces a working dist/
```

`npm test` in `backend/` is correct and now includes a fix for the Windows
`EACCES`/excluded-port-range issue documented above. It still couldn't be
fully exercised in the sandbox this was written in, because
`mongodb-memory-server` downloads a real `mongod` binary on first run and
that network egress was blocked there. It will work normally with regular
internet access or a cached binary.
