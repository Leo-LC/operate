# Projects — VERIFICATION

All runs on the `v2/loyverse` branch with the **production build** (`next
start`, Next 14.2.35), against an **isolated local Postgres scratch database**
(`operate_projects_test`, PostgREST 16.5 + `/rest/v1` proxy behind the app) and
**dedicated test accounts** seeded only there. Never the hosted project, never
real users impersonated, no auth relaxed.

Automated drivers: `scripts/local-test-stack/` (postgres SQL seeds, proxy,
JWTs, HTTP integration suite, Playwright evidence/perf scripts).

## 1. Gate results (final state)

| Gate | Result |
|---|---|
| `npx tsc --noEmit` | 0 errors |
| `npm run test` (vitest) | 43 files · **292 passed / 0 failed** (271 pre-existing + 21 new Projects tests) |
| `npm run lint` | **0 new failures** — the 7 files that error (reports/loyverse/animals pre-existing) failed identically before this branch's work |
| `npm run build` | ✓ compiles; `/projects` + 5 `/api/projects/*` routes emitted |
| SQL migration (`projects_module.sql`) | applies cleanly, **idempotent re-apply OK** |
| RPC semantics (`scripts/test_projects_migration.sql`) | ALL CHECKS PASSED (below) |

## 2. SQL-level verification (local Postgres)

`scripts/test_projects_migration.sql` asserts, on real data:

- `project_task_move` outcomes: `actor_not_allowed` (third user), `unknown_task`,
  stale-`version` → `conflict` **without mutating the row**, cross-column
  `append`, within-column `after` reordering, `top` into an empty column,
  moving an archived task → `invalid`.
- CHECK shapes: `is_cross_shop` with shop list is rejected; unknown status
  rejected.
- Re-applying the migration twice successively (idempotency).
- RLS (with the `auth.uid()` shim over JWT claims via PostgREST): participant
  selects/inserts pass; non-participant and anon are rejected (42501) / see
  nothing; the service role (BYPASSRLS) mirrors the hosted client.

## 3. API / two-session integration (26 scenarios, all PASS)

`node scripts/local-test-stack/integration.mjs` — real HTTP against `next
start`; Leo + Pierre are two independent NextAuth sessions; Third + Stranger
are dedicated unauthorized accounts:

- T1 unauthenticated read/create → 401 · T2 third-user read/create → 403
- T3 both participants load board + participants + 8 locations
- T4 create → second session sees it; the **delta endpoint** (`?since=cursor`)
  returns exactly the new row
- T5 assignee must be a participant (400) · shop scope must exist (400)
- T6 participant edit OK + version bump; unknown fields dropped (allowlist);
  **stale version → 409 with the current row** (no silent overwrite)
- T7 `before` reorder → canonical order verified server-side; stale move →
  409; **empty-column drop** OK; **append move keeps hidden canonical order**
- T8 comments persist, attributed to author; history includes
  created/comment/edits
- T9 archive → archived rows cannot be moved (`invalid`) and restore works
- T10 checklist + named Google-Drive link persist through the edit path

## 4. Browser evidence (Playwright, checkable assertions)

`python3 scripts/local-test-stack/browser_evidence.py` — all PASS:

- board + list render; drawer opens, comments/history load, **Escape closes**
- shops + overdue filters chip-visible; **Clear all filters resets**;
  no-match empty state shows with reset
- second session sees the newly created task **within the polling window**
- **“Move to…” menu works without dragging**
- mobile (390px) first visit **defaults to List**, board accessible; **no
  document-level horizontal overflow** (board scrolls in-container, overflow 0)
- tablet (1180px) readable, deterministic dark theme via the app's own theme
  toggle for `desktop-board-dark.png`

Screenshots in `docs/v2/projects/evidence/` (desktop light/dark board, list,
drawer top/history, filters active, empty filter match, after move, mobile
first-visit/board/drawer, tablet board). Videos in
`docs/v2/projects/evidence/video/`: `leo-session-create-and-move.webm`,
`pierre-session-two-session-update.webm` (the created task appearing in the
independent second session), `mobile-session.webm`.

## 5. Performance (production build, 202 labelled synthetic tasks — "Perf QA · task #nnn")

`python3 scripts/local-test-stack/perf_measure.py`:

| Metric | Measured |
|---|---|
| Initial usable board (≥180 cards rendered) | **0.37 s** (local prod build, no network throttling) |
| `/api/projects` calls on load + 3 s settle + one filter + one view switch | **2** (full board + one delta poll) — polling pauses while hidden |
| Total transferred payload | **159 kB** (compressed, includes 202 tasks) |
| First board call server-side duration | **65 ms** (local callback) |
| Drawer comments/history | fetched **only** on drawer open (not shipped with the board) |
| Filter interaction (typing) applied | 0.28 s incl. render @202 tasks |

Module-level collision scan at 390/430/744/768/900/1024/1180/1280/1440/1600 px:
**document x-overflow 0 and module element overlaps 0 at every width**
(remaining overlaps reported on the page live inside the pre-existing
app-sidebar's hover panels and are unrelated to this module).

No performance-improvement claims are made; numbers are this build's actuals.

## 6. Pre-existing failures (not regressions)

- Lint: `DailyProfitView.tsx`, `ReportsClient.tsx` (reports), `LoyverseDashboard.tsx`,
  `AnimalsListClient.tsx`, `stat.tsx` — identical error lists on the branch
  before any Projects change (verified via `git stash` comparison).
- No unit test was failing before; no existing test was modified except adding
  `projects` to module-key lists in shared code (covered by existing suites).

## 7. Known limitations / not in V1 (by design)

- No multiple boards, customizable workflows, project hierarchy, analytics,
  permanent delete, rich text. No notification mechanism beyond the in-tab
  polling (documented expected delay ≤ ~12 s while a tab is visible).
- `user_module_access` grants for `projects` only affect visibility in the
  Admin UI; **access is decided solely by `project_participants`**.
