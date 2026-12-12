# Surface brief — Challenges / Overview tab / Team view

Target: `src/modules/challenges/components/TeamLocationDashboard.tsx` (rendered by
`ChallengesOverview.tsx` when `viewMode === "team"`; the internal view and the owner
card grid are out of scope).

## Scope & mode

Operate. Audience: shop teams (non-initiated) — the page is handed to them as-is.
Job: see where this month's bonus stands and what to do next week. Light mode is the
reference environment; dark must stay coherent. French brief, English UI (existing copy).

## Approved direction (comp-led reference, code-led build)

The user supplied a design proposal screenshot ("Capybara Coffee — Chiang Mai Team —
November challenges") as the approved comp. Operate surface → code-led; the comp is the
critique reference, adapted into the Operate token world, not copied pixel-for-pixel.

## Direction contract

THESIS: a team payslip with a plan — money state first, one challenge table, three
actions. It refuses the incumbent arrangement that shows the same numbers three times
(3 KPI cards + full metric table + full advice-card grid).

OWN-WORLD: Operate tokens (warm canvas, white panels, 1px lines, mono figures) plus one
module-scoped deep-green hero card (`--ch-hero` bridge on `.challenges`): eyebrow → big
฿ figure → two lines of plain talk. Statuses live in pills + a condition line, never in
color alone.

STORY: "Here is what we've built (bonus waiting/earned), here is the one gate (shop
sales target), here is each challenge's number and status, here is what to do this
week. Nothing here is a confirmed payment until month-end."

FIRST VIEWPORT: page band (eyebrow shop · "November challenges" · "Your progress. Your
next steps." · right: month state + updated date) → hero row of two cards (state green
money card | white sales-target card with pill %, bar, remaining line, visitors note)
→ "Your N challenges" table header with "X met · Y in progress" → table.

FORM: comp-derived single-shop dashboard, stacked per shop when "All shops" is selected.
seed: none (pinned) — "Inspire toi de cela, en l'améliorant si besoin / possible".

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish
review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Month-gating (must survive the redesign)

`runningCostsApply(month)` / `newRulesApply(month)` — old months keep running costs and
flat animal food; Dec 2026+ has snack tiers and no running-costs row. All figures come
from `buildTeamMetrics` / `buildTeamRowStates`; no new computation, no copy claims
changed beyond plain-language status wording.

## Unresolved

None.
