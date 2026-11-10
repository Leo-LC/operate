# Projects — shared Kanban (V2, on a real shared backend)

Scope-doc for the `/projects` module: one shared board for cross-shop projects,
improvements and follow-ups, private to an explicit two-participant allowlist.
Built on the current `v2/loyverse` branch, additive to every existing module.

## What it is (V1 functional scope)

- **One shared board** at `/projects` with the five fixed columns
  Ideas / Planned / In progress / Waiting / Done.
- Create, edit, **archive / restore** (no permanent-delete UI in V1), move
  between columns, reorder, and open every task in a detail drawer.
- Task fields: title (required); description (plain text, keeps line breaks);
  one accountable **assignee** (either participant or unassigned); **scope**
  (one or several existing shops, or explicitly Cross-shop); **importance** and
  **urgency** kept separate (Low/Medium/High, no computed priority); **horizon**
  (This month / This quarter / Later); **next action**; **due date** kept
  strictly separate from **follow-up date** (chase ≠ deadline); checklist;
  comments; named reference links (Google Drive links included).
- Cards stay scannable only: title, assignee, shop scope, compact
  urgency/importance tags when set, nearest due/follow-up date with a textual
  indicator, small checklist progress. Details live in the drawer.
- **Board and List** are two views of the same records (pill-tab anatomy).
  Filters: text search (title/description/next action), shops + explicit
  Cross-shop toggle, assignee (Mine / Unassigned / participant), urgency,
  importance, horizon, overdue-only, plus clear-all. List sorting: manual order,
  due date, most recently updated.
- Drag & drop with **dnd-kit** (`@dnd-kit/core` + `@dnd-kit/sortable`, the only
  drag engine in the app), plus an accessible **“Move to…”** menu and
  keyboard-operable actions for everything (no hover or drag reliance).
- Personal filter/view/sort preferences persist per account in the app's
  established `localStorage` mechanism (`capybara-projects-prefs:v1:{email}`),
  separately from the shared task data. Mobile defaults to List on first visit
  when no explicit preference exists.

## Access model

Deliberately **not** the generic owner/admin bypass: membership lives in an
explicit allowlist table `project_participants` (the two named users — currently
`leo.lecee@gmail.com` and `pierre@capybaracoffeethailand.com`). Every read and
mutation re-checks it server-side (`src/modules/projects/lib/guard.ts`); the
user-facing sidebar entry being hidden is never treated as authorization.
Assignees are validated against the two participants; scope against the
organization's active `locations`.

## Architecture at a glance

```
src/app/(dashboard)/projects/page.tsx        page (server guard + token bridge import)
src/app/(dashboard)/projects/projects.css    additive page-scoped token bridge (.proj/.proj-portal)
src/app/api/projects/tasks/route.ts          GET board / ?since= delta·  POST create (allowlisted fields)
src/app/api/projects/tasks/[id]/route.ts     PATCH edit/archive with version check (409 + current row)
src/app/api/projects/tasks/[id]/move/route.ts POST move → atomic RPC (single sanctioned ordering path)
src/app/api/projects/tasks/[id]/detail/route.ts GET comments + history (drawer-only)
src/app/api/projects/tasks/[id]/comments/route.ts POST comment (attributed)
src/modules/projects/types.ts               domain + API payload types
src/modules/projects/lib/guard.ts           participant allowlist, user resolution, meta
src/modules/projects/lib/adapter.ts         row↔DTO mappers, strict input validation
src/modules/projects/lib/activity.ts        history writer (actor snapshot)
src/modules/projects/lib/time.ts            Bangkok calendar-date + overdue helpers
src/modules/projects/lib/board.ts           pure filtering/grouping/sorting (unit-tested)
src/modules/projects/lib/useProjects.ts     client store: delta polling, optimistic mutations, conflicts
src/modules/projects/components/*           BoardGrid, TaskCard, ListView, TaskDrawer, FiltersBar, ProjectsClient
src/modules/projects/projects.module.css    module layout (surfaces come from the shared --ui-* tokens)
supabase/migrations/20261110120000_projects_module.sql   everything additive: tables, RLS, RPC
```

- Visual language = the accepted Loyverse V2 direction via the same page-scoped
  token bridge pattern as the `.lv2` page: neutral charcoal dark mode, clear
  light mode, restrained orange for primary actions/focus, independent
  good/warn/bad semantics. The global shell and other modules are untouched.
  Drawer and portalled calendars get the same tokens through `.proj-portal`.
- Motion: one subtle entrance on first load, smooth drawer choreography via the
  shared Drawer primitive, everything gated behind
  `prefers-reduced-motion` (`useReducedMotion`); no repeated stagger on
  polling/filtering/other-user updates.

## Sharing & concurrency model

- **Updates propagate via lightweight delta polling** (`GET
  /api/projects/tasks?since=<cursor>`): every 12 s while the tab is visible,
  plus an immediate delta on focus/visibility change. There is no separate
  realtime service. Expected delay for the other user's changes is up to ~12 s
  (the delta endpoint only ships rows whose `updated_at` moved).
- **Optimistic concurrency**: each row carries `version`. Edits, moves and
  ordering send the version they read; a mismatch is rejected with HTTP 409 and
  the current row, so the UI can offer "load their version / retry with my
  changes" while preserving the user's unsaved input.
- **Ordering safety**: order changes are computed server-side from stored
  canonical positions (`project_task_move` RPC in one transaction). With
  filters active the client only appends to the destination column's canonical
  bottom — hidden tasks are never affected, and no reordered *subset* is ever
  persisted. Midpoint gaps are renormalized inside the same transaction when
  they get tight.
- **Compact activity history** per task (creation, status/assignment moves,
  field changes, comments) — fetched only when a drawer opens, no separate
  audit/analytics surface.

- Dates are calendar dates in the operating timezone (Asia/Bangkok); Done and
  archived tasks never surface as overdue, and overdue state always has a
  textual indicator ("Due 2d late"), never colour-alone.

## Local development & QA stack

See `HANDOFF.md` for the exact startup, test-stack (local Postgres +
PostgREST), test accounts and verification instructions.

Related: `VERIFICATION.md` (results & measurements) · `HANDOFF.md`
(checkpoint, migration, provisioning, release steps).
