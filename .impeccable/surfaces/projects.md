---
version: 1
slug: "projects"
primary_target: "projects"
related_targets: []
---

# Surface brief — /projects (v3 « Tableau de relais »)

- **Mode:** Operate. Audience: exactly two people, Leo and Pierre (explicit allowlist, existing `project_participants`).
- **Job:** note shared side-projects (not daily ops), hand one to the other (« j'ai pris ce projet, je suis dessus »), track where each stands, keep small material (todos, notes, images, files) in one place.
- **Success:** opening the board answers "who has what, what's moving, what's parked" in one look; putting a project on someone's name or picking it up is one gesture; nothing gets forgotten because parked work has a visible place.

## Direction contract

- **THESIS:** The board answers one question — « où on en est, et qui porte quoi ». It refuses the ops-grade task machine of v1 (filters, sort modes, cross-shop semantics): a project is a card you hand to each other, not a ticket with metadata.
- **OWN-WORLD:** Inherited Operate world unchanged — canvas #f7f6f2 panels, 1px `--ui-line` borders, accent #2c6f4c ≤10% for "the hand is here", Inter + JetBrains Mono numerals. Signature move: the nominative chip — the carrier's name is the loudest small element on a card, and taking a project visibly reassigns it.
- **STORY:** I glance at four columns (À faire / En cours / En pause / Terminé); I see which projects are mine, what Pierre picked up, what we parked. I click a card, a centered peek opens with the project's todos (progress), notes (chronological, authored), images and files; I add what I did; I close it. The other person sees the same board change.
- **FIRST VIEWPORT:** Full-bleed board under the module header: composer row on top ("Ajouter un projet…" → creates an À faire card), then four equal columns each with its count; cards sorted by recent activity; one card mid-board carries the demo truth (assignee chip, todo progress 2/5, note count). Primary action is the composer, top-left of the board area.
- **FORM:** seed: none (pinned) — pinned by the user's own words: « fais vraiment simple. Style mini kanban, éventuellement avec assignation genre "j'ai pris ce projet, je suis dessus", au clic sur un projet, on peut mettre des notes, des todo, un avancement, images, fichiers ». Detail surface: Notion-style centered peek (chosen by the designer for width + calm; full-screen sheet on mobile). Four columns: À faire / En cours / En pause / Terminé.
- **FINISH:** "unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance"

## Constraints

- Data starts empty; v1 `project_tasks` tables stay dormant in the DB (additive migration only).
- Reuse `guard.ts` access control and `NoAccessPanel`; do not touch permissions semantics.
- Attachments follow the existing `employee-docs` two-step upload + signed-url pattern into a new `project-files` bucket.
- No multi-tenant, no notifications, no cross-shop filters. v1 components deleted (git keeps history).
- French UI copy (matches the two users).
