# Projects v3 — HANDOFF (checkpoint)

Branch: `projects-kanban` worktree · uncommitted. Replaces the v1 task kanban
entirely (v1 components deleted; v1 tables `project_tasks*` remain in the DB but
dormant — nothing reads or writes them).

## What v3 is

A minimal shared board of **projects** for the two participants (Leo + Pierre,
explicit allowlist in `project_participants` — reused as-is):

- Four fixed columns: À faire / En cours / En pause / Terminé.
- One card = one project; an optional **carrier** ("j'ai pris ce projet").
- Click a card → **centered peek** (Notion-style, Base UI Dialog): todos with
  progress, chronological notes, image/file attachments (private
  `project-files` bucket, signed URLs through the API).
- Sync without realtime: refetch on window focus + 20 s poll + after every
  mutation. Access: `guard.ts` unchanged; non-participants get NoAccessPanel.

## Layout

- Migration: `supabase/migrations/20261212090000_projects_v3_board.sql`
  (project_cards, project_card_todos/notes/files, `project-files` bucket).
- API: `/api/projects/board` (GET/POST), `/api/projects/cards/[id]` (PATCH/DELETE),
  `.../detail`, `.../todos[/todoId]`, `.../notes`, `.../files[/fileId]`.
- UI: `src/modules/projects/components/` (ProjectsClient, ProjectCard,
  ProjectPeek, NoAccessPanel) + `lib/` (useBoard, useCardDetail, board.ts,
  server-data.ts, files.ts, card-touch.ts, relative-time.ts).
- Direction contract: `.impeccable/surfaces/projects.md`.

## Verified (production build, isolated local PostgREST scratch stack)

- tsc 0 errors · vitest 11/11 (module) · lint 0 new · build OK.
- Live end-to-end on `http://localhost:3101` (revive with
  `scripts/local-test-stack/01_roles.sql` + start-test-server.sh; scratch DB
  `operate_projects_test` already carries the v3 migration + seeded accounts,
  passwordless login leo.lecee@gmail.com / pierre@capybaracoffeethailand.com):
  create → take → todos/notes → move via menu → **two-session sync** → delete →
  empty state. Evidence: `/private/var/folders/…/T/projects-v3-review/*.png`
  (desktop, peek, mobile ×2, empty).
- Dark theme verified live in-session.

## Not verified / known limits

- **File upload end-to-end**: the scratch stack has no Storage API
  (PostgREST-only), so the request-upload → PUT → confirm triad was only code
  reviewed (it mirrors the proven employee-docs pattern; upload failures now
  surface as toasts). Test on the hosted project after applying the migration.
- **Hosted project**: the v3 migration is NOT applied yet — apply
  `20261212090000_projects_v3_board.sql` via the normal migration channel.
  Participants are already provisioned there.
- Drag & drop uses pointer sensor + a "Déplacer vers" menu fallback (keyboard
  alternative); touch drag on mobile works but the menu is the intended path.
