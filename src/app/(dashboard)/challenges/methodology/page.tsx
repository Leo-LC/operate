import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";

import { CHALLENGE_LABELS } from "@/modules/challenges/labels";

export const metadata = { title: "Methodology — Challenges" };

/** Where a metric's raw values come from. Highlighted as a badge on each card. */
type MetricSource = "loyverse" | "sheets" | "google";

const SOURCE_BADGES: Record<MetricSource, { label: string; dot: string }> = {
  loyverse: { label: "Loyverse", dot: "var(--warn)" },
  sheets: { label: "Google Sheets", dot: "var(--info)" },
  google: { label: "Google reviews", dot: "var(--accent)" },
};

function SourceBadge({ source }: { source: MetricSource }) {
  const badge = SOURCE_BADGES[source];
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[var(--line)] bg-[var(--bg-2)] px-2 py-0.5 text-[10px] font-semibold text-[var(--fg-2)]"
      title={`Data source: ${badge.label}`}
    >
      <span className="size-1.5 shrink-0 rounded-full" style={{ background: badge.dot }} aria-hidden />
      {badge.label}
    </span>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-semibold text-[var(--fg)]">{title}</h2>
      {children}
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-x-4 gap-y-0.5 items-baseline">
      <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-4)]">{label}</span>
      <span className="text-xs text-[var(--fg-2)]">{children}</span>
    </div>
  );
}

function MetricCard({
  title,
  sources,
  gated,
  bonus,
  children,
}: {
  title: string;
  sources: MetricSource[];
  gated: boolean;
  bonus: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[var(--r-md)] border border-[var(--line)] bg-[var(--surface)] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-b border-[var(--line)] px-4 py-2.5">
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <span className="text-sm font-medium text-[var(--fg)]">{title}</span>
          {sources.map((s) => (
            <SourceBadge key={s} source={s} />
          ))}
        </div>
        <div className="flex items-center gap-2">
          {gated && (
            <span className="rounded-[var(--r-sm)] bg-[var(--bronze-soft)] px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-[var(--bronze-2)]">
              {CHALLENGE_LABELS.gatedBadge}
            </span>
          )}
          <span className="font-mono text-xs tabular-nums text-[var(--good)]">{bonus}</span>
        </div>
      </div>
      <div className="flex flex-col gap-2.5 px-4 py-3">{children}</div>
    </div>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return (
    <code className="rounded bg-[var(--bg-2)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--fg)]">
      {children}
    </code>
  );
}

export default async function MethodologyPage() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "owner") redirect("/challenges/overview");

  return (
    <div className="flex flex-col gap-8 max-w-3xl">
      <p className="text-sm text-[var(--fg-3)]">
        How each metric is computed — the source, the formula, and the threshold. Each card carries a
        badge for its data source: Loyverse (POS), Google Sheets (accounting import), or Google reviews
        (Business Profile).
      </p>

      {/* Sales target */}
      <Section title={CHALLENGE_LABELS.salesTarget}>
        <MetricCard title="Monthly sales (net incl. VAT)" sources={["loyverse"]} gated={false} bonus="Gate only — no direct bonus">
          <Field label="Formula">
            <Code>
              sales_drinks_net + sales_ticket_net + sales_snack_net + sales_goodies_net + sales_card_surcharge
            </Code>
            {" "}— VAT-inclusive, summed over the month (do not add vat_7).
          </Field>
          <Field label="Thresholds">
            <span className="font-mono text-xs text-[var(--fg-2)]">
              Samui / Ekkamai / Silom / Laguna: 1,200,000 ฿ &nbsp;|&nbsp;
              Pattaya / Chiang Mai: 900,000 ฿ &nbsp;|&nbsp;
              Karon: 1,000,000 ฿ &nbsp;|&nbsp;
              Phangan: 700,000 ฿
            </span>
          </Field>
          <Field label="Effect">
            Unlocks the gated bonuses. The merch bonus is also scaled by sales-target achievement — from
            Nov 2026 it needs at least 50% of the target to pay anything. Owner edits via the pencil
            button on each shop card.
          </Field>
        </MetricCard>
      </Section>

      {/* Metrics */}
      <Section title="Metrics">
        <MetricCard title={CHALLENGE_LABELS.productsPct} sources={["loyverse"]} gated={false} bonus="up to 5,000 ฿ × sales target">
          <Field label="Formula">
            <Code>sales_goodies_net / total sales</Code>
          </Field>
          <Field label="Tiers">
            <span className="font-mono text-xs text-[var(--fg-2)]">
              ≥ 7% → 1,500 ฿ &nbsp;|&nbsp; ≥ 8% → 3,000 ฿ &nbsp;|&nbsp; ≥ 9% → 5,000 ฿
            </span>
          </Field>
          <Field label="Gate">
            Scaled by sales-target achievement (from Nov 2026): CA &lt; 50% of target → no bonus ·
            50–75% → half · ≥ 75% → full. Before Nov 2026 the tier bonus was paid in full.
          </Field>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.snacks} sources={["loyverse"]} gated bonus="1,250 ฿">
          <Field label="Formula">
            <Code>snacks_sold / entry_count ≥ 0.45</Code>
          </Field>
          <Field label="Detail">
            Counters are recomputed from Loyverse at every daily sync, over the full month
            (one monthly total per shop). Owner override via the card&apos;s ••• menu if
            Loyverse is misconfigured.
          </Field>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.spendPerVisit} sources={["loyverse"]} gated bonus="1,250 ฿">
          <Field label="Formula">
            <Code>(total sales − ticket sales) / entry_count ≥ 190 ฿</Code>
          </Field>
          <Field label="Detail">
            Product revenue per visitor — ticket sales are excluded; visitors come from the Loyverse
            counters.
          </Field>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.runningCostsPct} sources={["sheets"]} gated bonus="1,250 ฿">
          <Field label="Formula">
            <Code>(exp_drinks_cash + exp_animals_cash + exp_makro_bank) / total sales &lt; 9.5%</Code>
          </Field>
          <Field label="Detail">
            Expenses come from the Google Sheets accounting import (synced nightly). Lower is better —
            the bonus is paid when the ratio stays under the threshold.
          </Field>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.reviewCount} sources={["google", "loyverse"]} gated bonus="625 ฿">
          <Field label="Formula">
            <Code>google reviews this month / entry_count ≥ 4%</Code>
          </Field>
          <Field label="Detail">
            Every Google review dated in the month, divided by the Loyverse visitor count (must be &gt; 0).
          </Field>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.reviewRating} sources={["google"]} gated bonus="625 ฿">
          <Field label="Target">
            <Code>MIN(4.5, live Google rating + 0.1)</Code>
          </Field>
          <Field label="Detail">
            Monthly average star rating must beat the live Google rating by 0.1★. At least 10 reviews
            are required during the month — otherwise the metric shows &quot;No data&quot;.
          </Field>
        </MetricCard>
      </Section>

      {/* Display adjust (print-only overrides) */}
      <Section title="Display adjust — print values (owner only)">
        <div className="rounded-[var(--r-md)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 flex flex-col gap-2.5">
          <Field label="Effect">
            Replaces the displayed Current values on cards and printed PDFs. Statuses and bonuses are
            recomputed from the adjusted values with the same thresholds — including sales-target gating.
          </Field>
          <Field label="Sources">
            Loyverse, <Code>daily_entries</Code>, <Code>challenge_counters</Code> and review tables are
            never modified. Reverting an override restores the real value. Owner-only, audit-logged.
          </Field>
          <Field label="UI">
            Sliders button on the shop card; adjusted cards carry an “Adjusted” badge, printed PDFs tag
            adjusted shops.
          </Field>
        </div>
      </Section>

      {/* Location ID resolution */}
      <Section title="Location ID resolution">
        <div className="rounded-[var(--r-md)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 flex flex-col gap-2.5">
          <p className="text-xs text-[var(--fg-2)]">
            Accounting rows store an internal UUID; reviews and ratings use the GBP path (e.g.{" "}
            <Code>accounts/123/locations/456</Code>). The <Code>locations</Code> table bridges the two
            via <Code>external_id</Code>, so every source joins on one canonical key at query time.
            Display names come from <Code>locations.name</Code>, falling back to the GBP title.
          </p>
        </div>
      </Section>
    </div>
  );
}
