# Projects — HANDOFF (checkpoint)

Branch: `v2/loyverse` · last commit of the module: see `git log --oneline` under
"Projects module:" — no push, no merge, no deploy performed.

## 1. What is done

- Full `/projects` module (board + list + drawer + filters + archive +
  dnd-kit drag & drop + keyboard alternatives + Move-to menu), module keys
  registered (`ModuleKey`, Admin grant lists, activity tracking, sidebar).
- Additive migration `supabase/migrations/20261110120000_projects_module.sql`
  (tables, indexes, RLS, `project_task_move` RPC, `user_module_access` CHECK
  extension) — verified on an isolated local database only.
- Local PostgREST QA stack + HTTP integration suite + Playwright evidence.
- Docs: this file, `README.md` (architecture), `VERIFICATION.md` (results).

## 2. Run locally

```bash
npm install
npm run build && PORT=3009 npx next start   # or npm run dev
```

Login with the app's normal credentials flow. The login page honours the
existing `PREVIEW_AUTH_PASSWORD`/`NEXT_PUBLIC_PREVIEW_MODE` conventions.

### Local QA stack (isolated — never touches hosted data)

```bash
psql -d <scratch-db> -f scripts/local-test-stack/01_roles.sql
psql -d <scratch-db> -f scripts/local-test-stack/02_seed_test_accounts.sql
/opt/homebrew/bin/postgrest scripts/local-test-stack/postgrest.conf &
node scripts/local-test-stack/proxy.mjs &                      # :3002 → :3003
SUPABASE_URL=http://127.0.0.1:3002 \
SUPABASE_SERVICE_ROLE_KEY="$(node scripts/local-test-stack/jwts.mjs service)" \
PORT=3101 npx next start -p 3101
node scripts/local-test-stack/integration.mjs                  # 26 scenarios
node scripts/local-test-stack/seed_demo_tasks.mjs | seed_perf_tasks.mjs
python3 scripts/local-test-stack/browser_evidence.py | perf_measure.py
```

The stack expects a scratch DB prepared from the migration (see
`VERIFICATION.md` §2). Docker is unavailable on this machine, which is why the
QA stack uses plain Postgres 16 + PostgREST instead of `supabase start`.

## 3. Migration procedure (the only blocking release step)

**Nothing has been applied to the hosted project.** Before go-live:

1. `supabase/migrations/20261110120000_projects_module.sql` must be applied to
   the hosted database through the normal migration channel
   (`npx supabase migration up` on the linked project or the team's usual SQL
   runner). It is additive: new tables + policies + RPC + one CHECK-constraint
   extension on `user_module_access`; it touches nothing else.
2. Provision the two participants (below).
3. Nothing else — no env var changes, no cron, no schema backfills.

## 4. Access provisioning (explicit, required)

Access is **only** the `project_participants` allowlist (deliberately separate
from the owner/admin bypass):

```sql
-- idempotent provisioning for the two named users
INSERT INTO project_participants (user_id, added_by)
SELECT id, id FROM users WHERE email IN ('leo.lecee@gmail.com',
                                        'pierre@capybaracoffeethailand.com')
ON CONFLICT (user_id) DO NOTHING;
```

Recommended companion (Admin UI visibility only — *not* an access grant, but it
lets the Admin module list show it):

```sql
INSERT INTO user_module_access (user_id, module_key, can_read, can_write, granted_by, granted_at)
SELECT id, 'projects', true, true, id, now() FROM users
 WHERE email IN ('leo.lecee@gmail.com','pierre@capybaracoffeethailand.com')
ON CONFLICT (user_id, module_key) DO NOTHING;
```

Optionally run the "Demo ·" seeded tasks are **only in the local scratch DB** —
the hosted database starts completely empty. Anyone not listed sees the module
redirect (`/projects` → `/home`) and every API call returns 401/403.

One prerequisite for live use: both named users must have rows in the `users`
table of the hosted DB (they log in through the existing credentials/Google
flow, so this is normally already true).

## 5. Outstanding release checklist

1. Apply the migration remotely (see §3).
2. Insert the two `project_participants` rows (+ optional visibility grants).
3. Verify `/projects` as each participant; spot-check one create/move/comment.
4. Decide nothing else — polling interval (12 s), board cursor limits
   (1000 tasks on a full load) and the 240-char title / 50 checklist /
   10 links caps are runtime defaults that can be tuned later without
   schema changes.
5. The synthetic datasets ("Demo ·", "Perf QA ·") exist **only in the local
   scratch DB** — the hosted database starts completely empty.

## 6. Non-goals (standing)

V1 deliberately excludes: multiple boards, custom workflows, project
hierarchy, rich-text editor, permanent delete, analytics, notifications beyond
the in-tab shared-data polling.
