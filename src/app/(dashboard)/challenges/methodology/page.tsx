import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";

import { CHALLENGE_LABELS } from "@/modules/challenges/labels";
import { CHALLENGES_RULE_START_MONTH } from "@/modules/challenges/constants";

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

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h2 className="text-sm font-semibold text-[var(--fg)]">{title}</h2>
        {subtitle && <p className="mt-0.5 text-xs text-[var(--fg-4)]">{subtitle}</p>}
      </div>
      {children}
    </div>
  );
}

/** One plain-language bullet inside a metric card. */
function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-baseline gap-2.5">
      <span className="w-28 shrink-0 text-[10px] font-semibold uppercase tracking-wide text-[var(--fg-4)]">{label}</span>
      <span className="min-w-0 flex-1 text-xs leading-relaxed text-[var(--fg-2)]">{children}</span>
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

/** Muted note at the bottom of a card — exceptions, history, edge cases. */
function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-[var(--r-sm)] bg-[var(--bg-2)]/60 px-3 py-2 text-[11px] leading-relaxed text-[var(--fg-3)]">
      {children}
    </p>
  );
}

export default async function MethodologyPage() {
  const session = await getServerSession(authOptions);
  if (session?.user?.role !== "owner") redirect("/challenges/overview");

  return (
    <div className="flex flex-col gap-8 max-w-3xl">
      <p className="text-sm leading-relaxed text-[var(--fg-3)]">
        How every bonus is computed. Each card shows where the data comes from, the target to hit and
        what happens to the bonus. Rules below apply from{" "}
        <span className="font-semibold text-[var(--fg-2)]">December 2026</span> — differences for
        earlier months are marked under each card.
      </p>

      {/* Sales target */}
      <Section
        title={CHALLENGE_LABELS.salesTarget}
        subtitle="The one target that unlocks everything else."
      >
        <MetricCard title="Monthly sales (net incl. VAT)" sources={["loyverse"]} gated={false} bonus="Gate only — no direct bonus">
          <Line label="How it's measured">
            <Code>
              sales_drinks_net + sales_ticket_net + sales_snack_net + sales_goodies_net + sales_card_surcharge
            </Code>
            {" "}— the shop&apos;s full revenue for the month, VAT included (the VAT field is never added again).
          </Line>
          <Line label="Targets per shop">
            <span className="font-mono text-xs text-[var(--fg-2)]">
              Samui / Ekkamai / Silom / Laguna: 1,200,000 ฿ &nbsp;·&nbsp;
              Pattaya / Chiang Mai: 900,000 ฿ &nbsp;·&nbsp;
              Karon: 1,000,000 ฿ &nbsp;·&nbsp;
              Phangan: 700,000 ฿
            </span>
          </Line>
          <Line label="What it changes">
            Reaching the target pays every other bonus the shop earned (except Merchandise, see below).
            It also scales the merch bonus: from Nov 2026, under 50% of the target pays nothing.
            Owners can edit a shop&apos;s target with the pencil button on its card.
          </Line>
          <Note>
            The formula above reads the daily entries table, but its sales columns are not
            manual data: they are overwritten every day by the Loyverse sync (receipts →
            snapshots → write-back). The numbers are therefore 100% Loyverse — the raw column
            names are shown only for transparency.
          </Note>
        </MetricCard>
      </Section>

      {/* Metrics */}
      <Section title="The challenges" subtitle="One target per card. Hit it and the bonus is earned — then the sales target decides if it is paid.">
        <MetricCard title={CHALLENGE_LABELS.productsPct} sources={["loyverse"]} gated={false} bonus="up to 5,000 ฿ × sales target">
          <Line label="Target">
            Merchandise share of sales: <Code>sales_goodies_net / total sales</Code>
          </Line>
          <Line label="Bonus tiers">
            <span className="font-mono text-xs text-[var(--fg-2)]">
              ≥ 7% → 1,500 ฿ &nbsp;·&nbsp; ≥ 8% → 3,000 ฿ &nbsp;·&nbsp; ≥ 9% → 5,000 ฿
            </span>
          </Line>
          <Line label="Payment rule">
            The tier bonus is scaled by the sales target: under 50% → nothing · 50–75% → half ·
            75% or more → full. This is the only bonus paid even when the sales target is missed.
          </Line>
          <Note>
            Before Nov 2026 the tier bonus was paid in full, whatever the sales target.
          </Note>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.snacks} sources={["loyverse"]} gated bonus="up to 2,500 ฿">
          <Line label="Target">
            Animal food sold per 100 visitors, counted over the whole month from the Loyverse counters.
          </Line>
          <Line label="Bonus tiers">
            <span className="font-mono text-xs text-[var(--fg-2)]">
              45 per 100 → 1,000 ฿ &nbsp;·&nbsp; 55 per 100 → 1,750 ฿ &nbsp;·&nbsp; 65 per 100 → 2,500 ฿
            </span>
            {" "}— the best tier reached sets the bonus (no stacking).
          </Line>
          <Line label="Payment rule">
            Paid only if the shop also reaches its sales target.
          </Line>
          <Note>
            Before {CHALLENGES_RULE_START_MONTH === "2026-12" ? "Dec 2026" : CHALLENGES_RULE_START_MONTH} the challenge was
            flat: 0.45 snack per visitor paid 1,250 ฿, with no tiers.
          </Note>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.spendPerVisit} sources={["loyverse"]} gated bonus="1,250 ฿">
          <Line label="Target">
            Average spend per visitor of at least 190 ฿:{" "}
            <Code>(total sales − ticket sales) / entry_count</Code>. Ticket sales are excluded on
            purpose — a ticket alone shouldn&apos;t inflate the spend.
          </Line>
          <Line label="Payment rule">
            Paid only if the shop also reaches its sales target.
          </Line>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.reviewCount} sources={["google", "loyverse"]} gated bonus="625 ฿">
          <Line label="Target">
            At least 4 Google reviews for every 100 visitors this month:{" "}
            <Code>reviews this month / entry_count</Code>.
          </Line>
          <Line label="Payment rule">
            Paid only if the shop also reaches its sales target. Visitors must be counted (&gt; 0).
          </Line>
        </MetricCard>

        <MetricCard title={CHALLENGE_LABELS.reviewRating} sources={["google"]} gated bonus="625 ฿">
          <Line label="Target">
            The month&apos;s average star rating must beat the shop&apos;s live Google rating by 0.1★
            (capped at 4.5★). At least 10 reviews in the month are required — otherwise it shows
            &quot;No data&quot;.
          </Line>
          <Line label="Payment rule">
            Paid only if the shop also reaches its sales target.
          </Line>
        </MetricCard>
      </Section>

      {/* Display adjust (print-only overrides) */}
      <Section
        title="Display adjustments — print only"
        subtitle="Owner-only. Fix a wrong number for the printed PDF without touching any real data."
      >
        <div className="rounded-[var(--r-md)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 flex flex-col gap-2.5">
          <Line label="What it does">
            Replaces the displayed value on the card and the printed PDF. Statuses and bonuses are
            then recomputed from the adjusted value with the same rules — including sales-target gating.
          </Line>
          <Line label="What stays safe">
            Loyverse, the accounting import and the review tables are never modified. Reverting an
            adjustment restores the real value. Owner-only, and every change is audit-logged.
          </Line>
          <Line label="Where">
            Sliders button on each shop card. Adjusted cards carry an “Adjusted” badge and printed
            PDFs flag adjusted shops.
          </Line>
        </div>
      </Section>

      {/* Linking shops across sources */}
      <Section
        title="How shops are matched across systems"
        subtitle="Loyverse, accounting and Google reviews each name shops differently — one table bridges them."
      >
        <div className="rounded-[var(--r-md)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 flex flex-col gap-2.5">
          <Line label="The problem">
            The accounting import stores an internal shop ID (a UUID), while Google reviews use a
            Business Profile path such as <Code>accounts/123/locations/456</Code>. A shop has a
            different key in each system.
          </Line>
          <Line label="The fix">
            The <Code>locations</Code> table links each internal ID to its Business Profile via{" "}
            <Code>external_id</Code>, so every source is joined on one key at query time. Reviews
            resolve through this mapping (see <Code>lib/review-location.ts</Code>) and fall back to
            the raw ID when a shop has no mapping. Shop names are never fuzzy-matched — only
            explicit mappings are used.
          </Line>
        </div>
      </Section>

      {/* Rules history */}
      <Section title="Rules history" subtitle="Older months are always computed with the rules that applied at the time.">
        <div className="rounded-[var(--r-md)] border border-[var(--line)] bg-[var(--surface)] px-4 py-3 flex flex-col gap-2.5">
          <Line label="From Nov 2026">
            Merch bonus scaled by sales-target achievement (see above).
          </Line>
          <Line label="From Dec 2026">
            Animal Food pays in tiers (45 / 55 / 65 per 100 visitors → 1,000 / 1,750 / 2,500 ฿) and
            the Running costs challenge is dropped — it no longer appears on cards or in totals.
          </Line>
          <Line label="Through Nov 2026">
            Animal Food was flat: 0.45 per visitor → 1,250 ฿. Running costs (expenses under 9.5% of
            sales, from the Google Sheets import) paid 1,250 ฿ and still shows on those months.
          </Line>
        </div>
      </Section>
    </div>
  );
}
