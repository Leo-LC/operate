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

## 3. Migration procedure

**Applied to the hosted project on 2026-11-10** (project `ssopezpkwzuwttzhxtmt`)
with `npx supabase db push --remote --yes`, excluding the pre-existing
Loyverse migration (still deliberately unapplied — its own HANDOFF decision).
Applied via the migration file only; the hosted DB keeps its history intact.
For other environments, apply `supabase/migrations/20261110120000_projects_module.sql`
through the normal migration channel.

## 4. Access provisioning — done (2026-11-10)

`project_participants` holds exactly three rows — Leo's two own addresses (same
person) and Pierre:

- leo.lecee@gmail.com (39db3360…-a86a-4af3-ae51-0a04a41c0c61)
- leo@capybaracoffeethailand.com (c04b1290-…-2df16861f19f)
- pierre@capybaracoffeethailand.com (a7bfa67b-…-4b54-8464-f00bb8473ffd)

`bookings@…` stays excluded (functional mailbox). `bookings@` and any other
account bounce politely; the API returns 401/403. The hosted run also seeded
`user_module_access` visibility rows for Leo + Pierre (Admin UI list only —
not an access grant).

End-to-end verified against the hosted DB through `npm run dev`: unauth → 401,
Leo & Pierre → board, create/edit shared, stale write → 409, stranger → rejected.

## 5. Outstanding release checklist

1. ~~Apply the migration remotely~~ — done 2026-11-10.
2. ~~Provision participants~~ — done 2026-11-10 (§4).
3. Spot-check `/projects` as each participant; spot-check one create/move/comment
   — done via the hosted session (one task created then shared/edited).
4. Decide nothing else — polling interval (12 s), board cursor limits
   (1000 tasks on a full load) and the 240-char title / 50 checklist /
   10 links caps are runtime defaults that can be tuned later without
   schema changes.
5. The synthetic datasets ("Demo ·", "Perf QA ·") exist **only in the local
   scratch DB** — the hosted database contains just the single real first task
   ("Premier test réel · accueil du module"), archive it from the UI if unwanted.

## 6. Non-goals (standing)

V1 deliberately excludes: multiple boards, custom workflows, project
hierarchy, rich-text editor, permanent delete, analytics, notifications beyond
the in-tab shared-data polling.
