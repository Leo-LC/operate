import { isLoyverseConfiguredAsync } from "@/lib/loyverse/accounts-server";
import { errorMessage } from "@/lib/utils";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { withServerCache } from "@/lib/server-cache";
import { requireLoyverseAccess } from "@/modules/loyverse/lib/guard";
import { bangkokToday } from "@/lib/dates";

/** Cache TTL: the snapshots only change on sync (invalidated in /api/loyverse/sync),
 *  so a long TTL is safe — most loads hit the in-process cache and skip the
 *  query entirely. */
const DASHBOARD_CACHE_TTL_MS = 5 * 60_000;

/** Only the columns consumed server-side (aggregation) and client-side
 *  (snapshots are shipped as-is). The old `select *` pulled every numeric +
 *  metadata column of the table for up to 1500 rows on every cold load. */
const SNAPSHOT_COLUMNS = [
  "date", "store_id", "account_key", "location_id",
  "revenue_total", "vat_amount",
  "tickets_sold", "sale_count", "refund_count", "receipt_count",
  "snacks_sold", "drinks_sold",
  "sales_drinks_ttc", "sales_ticket_ttc", "sales_snack_ttc", "sales_merchandise_ttc", "sales_card_surcharge",
  "payment_cash", "payment_qr", "payment_credit_card",
  "unmapped_line_items", "unmapped_payments",
].join(", ");

/** Shape of the narrowed snapshot rows (see SNAPSHOT_COLUMNS). */
interface SnapshotRow {
  date: string;
  store_id: string;
  account_key: string;
  location_id: string | null;
  revenue_total?: number;
  vat_amount?: number;
  tickets_sold?: number;
  sale_count?: number;
  refund_count?: number;
  receipt_count?: number;
  snacks_sold?: number;
  drinks_sold?: number;
  sales_drinks_ttc?: number;
  sales_ticket_ttc?: number;
  sales_snack_ttc?: number;
  sales_merchandise_ttc?: number;
  sales_card_surcharge?: number;
  payment_cash?: number;
  payment_qr?: number;
  payment_credit_card?: number;
  unmapped_line_items?: number;
  unmapped_payments?: number;
}

export async function GET(request: Request) {
  const guard = await requireLoyverseAccess();
  if (!guard.ok) return guard.response;

  if (!(await isLoyverseConfiguredAsync())) {
    return Response.json({ error: "Loyverse not configured" }, { status: 503 });
  }

  const url = new URL(request.url);
  const date = url.searchParams.get("date");
  const daysParam = url.searchParams.get("days");
  const days = Math.min(30, Math.max(1, Number(daysParam ?? "7")));

  const supabase = getSupabaseServerClient();

  // Compute date range ending at `date` or today (Bangkok)
  const bangkokEnd = bangkokToday();
  const effectiveEnd = date ?? bangkokEnd;
  const end = new Date(effectiveEnd + "T00:00:00Z");
  const start = new Date(end);
  start.setUTCDate(end.getUTCDate() - (days - 1));
  const startStr = start.toISOString().slice(0, 10);
  // Previous period of same length for delta: [prevStart, prevEnd] = [start - days, start -1]
  const prevEnd = new Date(start);
  prevEnd.setUTCDate(start.getUTCDate() - 1);
  const prevStart = new Date(prevEnd);
  prevStart.setUTCDate(prevEnd.getUTCDate() - (days - 1));
  const prevStartStr = prevStart.toISOString().slice(0, 10);
  const prevEndStr = prevEnd.toISOString().slice(0, 10);

  try {
    // Restricted users with no location access see nothing
    if (guard.allowedLocationIds !== null && guard.allowedLocationIds.length === 0) {
      return Response.json({
        date_range: { start: startStr, end: effectiveEnd, days },
        kpis: { revenue_total: 0, vat_amount: 0, ticket_count: 0, receipt_count: 0, snacks_sold: 0, drinks_sold: 0, store_count: 0, avg_ticket: 0, delta_vs_week_ago_pct: null },
        per_store: [],
        snapshots: [],
      });
    }

    // The payload depends on the period AND on the location scope (restricted
    // users get a filtered query) — both belong in the cache key.
    const scopeKey = guard.allowedLocationIds === null ? "all" : guard.allowedLocationIds.slice().sort().join(",");
    const payload = await withServerCache(
      `loyverse:dashboard:${startStr}:${effectiveEnd}:${days}:${scopeKey}`,
      DASHBOARD_CACHE_TTL_MS,
      async () => {
        // Fetch current period + previous period for delta (single query)
        let query = supabase
          .from("loyverse_daily_snapshots")
          .select(SNAPSHOT_COLUMNS)
          .gte("date", prevStartStr)
          .lte("date", effectiveEnd)
          .order("date", { ascending: false })
          .order("store_id", { ascending: true })
          .limit(1500);

        if (guard.allowedLocationIds !== null) {
          query = query.in("location_id", guard.allowedLocationIds);
        }

        const { data: snapshots, error } = await query;

        if (error) throw error;

        const rows = (snapshots ?? []) as unknown as SnapshotRow[];

    // Separate current period vs previous period
    const currentRows = rows.filter((r) => r.date >= startStr && r.date <= effectiveEnd);
    const prevRows = rows.filter((r) => r.date >= prevStartStr && r.date <= prevEndStr);

    const ticketsSoldForRow = (r: SnapshotRow): number => {
      const ts = Number(r.tickets_sold ?? 0);
      // Fallback for rows before migration: use sale_count - refund_count
      if (ts > 0) return ts;
      const sc = Number(r.sale_count ?? 0);
      const rc = Number(r.refund_count ?? 0);
      return Math.max(0, sc - rc);
    };

    // Aggregate KPIs over current period (sum across all days in [start, end])
    const kpis = {
      revenue_total: currentRows.reduce((s, r) => s + Number(r.revenue_total ?? 0), 0),
      vat_amount: currentRows.reduce((s, r) => s + Number(r.vat_amount ?? 0), 0),
      ticket_count: currentRows.reduce((s, r) => s + ticketsSoldForRow(r), 0),
      receipt_count: currentRows.reduce((s, r) => s + Number(r.receipt_count ?? 0), 0),
      snacks_sold: currentRows.reduce((s, r) => s + Number(r.snacks_sold ?? 0), 0),
      drinks_sold: currentRows.reduce((s, r) => s + Number(r.drinks_sold ?? 0), 0),
      store_count: new Set(currentRows.map((r) => r.store_id)).size,
    };
    const avgTicket = kpis.ticket_count > 0 ? kpis.revenue_total / kpis.ticket_count : 0;

    // Per-store aggregated over current period
    type PerStoreAgg = {
      account_key: string;
      store_id: string;
      location_id: string | null;
      date: string;
      revenue_total: number;
      ticket_count: number;
      receipt_count: number;
      snacks_sold: number;
      drinks_sold: number;
      avg_ticket: number;
      buckets: { drinks: number; ticket: number; snack: number; goodies: number; surcharge: number };
      payments: { cash: number; scan: number; credit_card: number };
      unmapped: { line_items: number; payments: number };
    };
    const agg = new Map<string, PerStoreAgg>();
    for (const r of currentRows) {
      const key = r.store_id as string;
      const existing = agg.get(key);
      const rev = Number(r.revenue_total ?? 0);
      const tc = ticketsSoldForRow(r);
      const rc = Number(r.receipt_count ?? 0);
      const ss = Number(r.snacks_sold ?? 0);
      const ds = Number(r.drinks_sold ?? 0);
      const buckets = {
        drinks: Number(r.sales_drinks_ttc ?? 0),
        ticket: Number(r.sales_ticket_ttc ?? 0),
        snack: Number(r.sales_snack_ttc ?? 0),
        goodies: Number(r.sales_merchandise_ttc ?? 0),
        surcharge: Number(r.sales_card_surcharge ?? 0),
      };
      const payments = {
        cash: Number(r.payment_cash ?? 0),
        scan: Number(r.payment_qr ?? 0),
        credit_card: Number(r.payment_credit_card ?? 0),
      };
      const unmapped = {
        line_items: Number(r.unmapped_line_items ?? 0),
        payments: Number(r.unmapped_payments ?? 0),
      };
      if (!existing) {
        agg.set(key, {
          account_key: r.account_key as string,
          store_id: r.store_id as string,
          location_id: (r.location_id as string | null) ?? null,
          date: effectiveEnd,
          revenue_total: rev,
          ticket_count: tc,
          receipt_count: rc,
          snacks_sold: ss,
          drinks_sold: ds,
          avg_ticket: 0,
          buckets: { ...buckets },
          payments: { ...payments },
          unmapped: { ...unmapped },
        });
      } else {
        existing.revenue_total += rev;
        existing.ticket_count += tc;
        existing.receipt_count += rc;
        existing.snacks_sold += ss;
        existing.drinks_sold += ds;
        existing.buckets.drinks += buckets.drinks;
        existing.buckets.ticket += buckets.ticket;
        existing.buckets.snack += buckets.snack;
        existing.buckets.goodies += buckets.goodies;
        existing.buckets.surcharge += buckets.surcharge;
        existing.payments.cash += payments.cash;
        existing.payments.scan += payments.scan;
        existing.payments.credit_card += payments.credit_card;
        existing.unmapped.line_items += unmapped.line_items;
        existing.unmapped.payments += unmapped.payments;
      }
    }
    for (const v of Array.from(agg.values())) v.avg_ticket = v.ticket_count > 0 ? v.revenue_total / v.ticket_count : 0;
    const perStore = Array.from(agg.values());

    // Delta vs previous period (same duration, immediately preceding)
    const prevRevenue = prevRows.reduce((s, r) => s + Number(r.revenue_total ?? 0), 0);
    const deltaVsPrev = prevRevenue > 0 ? ((kpis.revenue_total - prevRevenue) / prevRevenue) * 100 : null;

    return {
      date_range: { start: startStr, end: effectiveEnd, days, prev_start: prevStartStr, prev_end: prevEndStr },
      kpis: { ...kpis, avg_ticket: avgTicket, delta_vs_week_ago_pct: deltaVsPrev, delta_vs_prev_period_pct: deltaVsPrev, prev_revenue_total: prevRevenue, prev_vat_7: prevRows.reduce((s, r) => s + Number(r.vat_amount ?? 0), 0) },
      per_store: perStore,
      snapshots: rows,
      prev_snapshots: prevRows,
    };
    });

    return Response.json(payload);
  } catch (err) {
    const message = errorMessage(err);
    return Response.json({ error: message }, { status: 500 });
  }
}
