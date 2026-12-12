# AGENTS.md — challenges

## Keep the methodology page in sync with the code

`/challenges/methodology` (`src/app/(dashboard)/challenges/methodology/page.tsx`)
documents every metric: DB tables, formulas, thresholds, bonuses, and gating. It must
always match what `overview-data.ts` actually computes — never document a formula the code
doesn't run.

Source of truth for numbers:

- `constants.ts` — every threshold and bonus, and the rules versioning:
  `CHALLENGES_RULE_START_MONTH` gates the Dec 2026 rules (tiered animal food,
  running costs dropped). Earlier months keep the old rules via
  `newRulesApply(month)` / `runningCostsApply(month)`.
- `overview-data.ts` — the real computation (reads `daily_entries`, `challenge_counters`,
  `reviews_cache`, `location_gbp_ratings`, `locations`).
- `settings.ts` — revenue threshold overrides editable on the Overview page.

When you change a metric: update `constants.ts` first, then the methodology page, then any
hardcoded display strings (watch `labels.ts`, `spotlight.ts` — `MERCH_TIER_THRESHOLDS`
duplicates the merch tiers; prefer `constants.ts`).

Rules to keep accurate:

- Rules are month-gated: Dec 2026+ uses `SNACKS_TIERS` (45/55/65 per 100 visitors →
  1,000/1,750/2,500 ฿) and has **no running-costs challenge** (opex passes/bonus stay null/0,
  hidden from cards, team views, exports and the adjust modal). Before Dec 2026: flat animal
  food 0.45/visitor → 1,250 ฿ and running costs (< 9.5% of sales → 1,250 ฿) still apply.
- Revenue = `sales_drinks_net + sales_ticket_net + sales_snack_net + sales_goodies_net +
  sales_card_surcharge`. The `sales_*_net` fields are already VAT-inclusive — do **not**
  add `vat_7`.
- Merch % (`sales_goodies_net / revenue`) picks the tier bonus (7/8/9% → 1,500/3,000/5,000 ฿),
  which is then scaled by sales-target achievement: from Nov 2026
  (`MERCH_CA_RULE_START_MONTH` in `constants.ts`) CA < 50% of target → no bonus,
  50–75% → half, ≥ 75% → full (`merchCaMultiplier`). Animal Food, Spend per visit,
  Review count and Review rating are only awarded when the shop clears its sales target
  (Running costs too, for pre-Dec 2026 months). Display label is "Animal Food"
  (POS rename, Sept 2026); DB columns stay `snacks_sold` / `sales_snack_net`.
  `loc.snacks.tier` (0–3) carries the reached tier; `plannedBonus` is the tier bonus
  before the sales-target gate.
- The Labo tab (drinks-rate) was removed in Dec 2026 — do not reintroduce it.
- `entry_count` / `snacks_sold` come from `challenge_counters` — one monthly row per
  shop, recomputed from `loyverse_daily_snapshots` at every sync (100% Loyverse, force=true;
  the sync runs when the owner clicks "Refresh all data" — no daily cron since Dec 2026 —
  or via the cron route with a bearer token). Manual override = owner only
  (PUT /api/challenges/entries, red button, audited) — monthly totals, no periods.
- Review rating target = `MIN(4.5, ROUND(currentGBPRating + 0.1, 1))`, needs ≥ 10 reviews
  in the month, using the monthly average star rating vs the live Google rating snapshot.
- Location IDs: `daily_entries.location_id` (UUID) ↔ GBP path via `locations.external_id`;
  fall back to the UUID when no mapping exists. Review tables join on
  `location_uuid` (written by `sync-reviews.ts`, backfilled for history) with
  GBP TEXT fallback — see `lib/review-location.ts`. Never fuzzy-match shop
  names to resolve an id; use the maps in `review-location.ts` or `@/lib/shops`.
