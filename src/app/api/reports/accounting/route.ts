import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { hasAllLocationsAccess, hasModuleAccess } from "@/core/permissions/guards";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { salesNetTotal, expTotal, hrTotal, DAILY_ENTRY_SUMMARY_COLUMNS } from "@/modules/accounting/types";
import type { DailyEntry } from "@/modules/accounting/types";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { bangkokOffsetDate, bangkokYesterday } from "@/lib/dates";
import { REAL_ENTRY_FIELDS, lastRealEntryByShop } from "@/modules/direction/lib/freshness";

function agg(entries: DailyEntry[]) {
  const revenue = entries.reduce((s, e) => s + salesNetTotal(e), 0);
  const expenses = entries.reduce((s, e) => s + expTotal(e), 0);
  const hrCosts = entries.reduce((s, e) => s + hrTotal(e), 0);
  const netProfit = revenue - expenses - hrCosts;
  const margin = revenue > 0 ? (netProfit / revenue) * 100 : 0;
  const drinks = entries.reduce((s, e) => s + e.sales_drinks_ttc, 0);
  const tickets = entries.reduce((s, e) => s + e.sales_ticket_ttc, 0);
  const snacks = entries.reduce((s, e) => s + e.sales_snack_ttc, 0);
  const goodies = entries.reduce((s, e) => s + e.sales_merchandise_ttc, 0);
  const surcharge = entries.reduce((s, e) => s + e.sales_card_surcharge, 0);
  const cash = entries.reduce((s, e) => s + e.payment_cash, 0);
  const scan = entries.reduce((s, e) => s + e.payment_qr, 0);
  const creditCard = entries.reduce((s, e) => s + e.payment_credit_card, 0);

  // Cost driver line items
  const expStaffFoodCash = entries.reduce((s, e) => s + e.exp_staff_meals_cash, 0);
  const expDrinksCash = entries.reduce((s, e) => s + e.exp_fnb_cash, 0);
  const expGoodiesCash = entries.reduce((s, e) => s + e.exp_merchandise_cash, 0);
  const expAnimalsCash = entries.reduce((s, e) => s + e.exp_animal_care_cash, 0);
  const expSupplyCash = entries.reduce((s, e) => s + e.exp_supplies_maintenance_cash, 0);
  const expOtherCash = entries.reduce((s, e) => s + e.exp_other_cash + e.exp_boss_fees_cash, 0);
  const expBankExpenses = entries.reduce((s, e) => s + e.exp_bank_expenses, 0);

  // HR line items
  const hrSalaryCash = entries.reduce((s, e) => s + e.hr_salary_cash + e.hr_salary_bank + e.hr_advance_cash, 0);
  const hrServiceChargeCash = entries.reduce((s, e) => s + e.hr_service_charge_cash + e.hr_service_charge_bank, 0);
  const hrChallengeCash = entries.reduce((s, e) => s + e.hr_challenge_cash + e.hr_challenge_bank, 0);

  const vat = entries.reduce((s, e) => s + e.vat_amount, 0);
  const cashToBoss = entries.reduce((s, e) => s + e.cash_deposits, 0);

  // Closing cash safe: use the value from the latest dated entry in the period
  const sortedByDate = [...entries].sort((a, b) => a.entry_date.localeCompare(b.entry_date));
  const closingCashSafe = sortedByDate.length > 0 ? sortedByDate[sortedByDate.length - 1].cash_safe : 0;

  return {
    revenue, expenses, hrCosts, netProfit, margin,
    drinks, tickets, snacks, goodies, surcharge,
    cash, scan, creditCard,
    expStaffFoodCash, expDrinksCash, expGoodiesCash, expAnimalsCash, expSupplyCash, expOtherCash, expBankExpenses,
    hrSalaryCash, hrServiceChargeCash, hrChallengeCash,
    vat, cashToBoss, closingCashSafe,
  };
}

function countDaysInRange(fromStr: string, toStr: string): number {
  const d1 = new Date(fromStr);
  const d2 = new Date(toStr);
  return Math.max(0, Math.round((d2.getTime() - d1.getTime()) / 86400000) + 1);
}

function previousPeriod(fromStr: string, toStr: string): { from: string; to: string } {
  const days = countDaysInRange(fromStr, toStr);
  const d1 = new Date(fromStr);
  const prevTo = new Date(d1.getTime() - 86400000);
  const prevFrom = new Date(prevTo.getTime() - (days - 1) * 86400000);
  return { from: prevFrom.toISOString().slice(0, 10), to: prevTo.toISOString().slice(0, 10) };
}

/** Every (year, month) pair whose calendar month overlaps [fromStr, toStr]. */
function monthsInRange(fromStr: string, toStr: string): { year: number; month: number }[] {
  const out: { year: number; month: number }[] = [];
  const d1 = new Date(fromStr);
  const d2 = new Date(toStr);
  const cursor = new Date(d1.getFullYear(), d1.getMonth(), 1);
  const end = new Date(d2.getFullYear(), d2.getMonth(), 1);
  while (cursor <= end) {
    out.push({ year: cursor.getFullYear(), month: cursor.getMonth() + 1 });
    cursor.setMonth(cursor.getMonth() + 1);
  }
  return out;
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  const perms = await getUserPermissionsFromSession(session);
  if (!hasModuleAccess(perms, "accounting") && !hasModuleAccess(perms, "reports") && !hasModuleAccess(perms, "direction")) {
    return Response.json({ error: "Forbidden" }, { status: 403 });
  }

  const { searchParams } = new URL(request.url);
  const now = new Date();
  const defaultFrom = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-01`;
  const defaultTo = now.toISOString().split("T")[0];

  const from = searchParams.get("from") ?? defaultFrom;
  const to = searchParams.get("to") ?? defaultTo;
  const locationsParam = searchParams.get("locations") ?? "all";

  const supabase = getSupabaseServerClient();

  const prev = previousPeriod(from, to);
  const monthKeys = monthsInRange(from, to);

  const [
    { data: locsData },
    { data: entriesData },
    { data: prevEntriesData },
    // Source unique (F) : recurring_costs + overrides mensuels (remplace monthly_fixed_*).
    { data: costRulesData },
    { data: costOverridesData },
    { data: costCatsData },
    // Fraîcheur des saisies + coffre : fenêtre glissante se terminant à la veille
    // (les sheets sont remplis à J+1 — jamais la journée en cours).
    { data: statusEntriesData },
  ] = await Promise.all([
    supabase
      .from("locations")
      .select("id, name")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("is_active", true)
      .order("name"),
    supabase
      .from("daily_entries")
      .select([
        ...DAILY_ENTRY_SUMMARY_COLUMNS,
        "location_id", "entry_date",
        "payment_cash", "payment_qr", "payment_credit_card",
        "cash_safe", "cash_deposits", "vat_amount",
      ].join(", "))
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("entry_date", from)
      .lte("entry_date", to),
    supabase
      .from("daily_entries")
      .select([
        ...DAILY_ENTRY_SUMMARY_COLUMNS,
        "location_id", "entry_date",
        "payment_cash", "payment_qr", "payment_credit_card",
        "cash_safe", "cash_deposits", "vat_amount",
      ].join(", "))
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("entry_date", prev.from)
      .lte("entry_date", prev.to),
    supabase
      .from("recurring_costs")
      .select("id, location_id, category, label, estimated_amount, scope_type")
      .eq("organization_id", DEFAULT_ORG_ID)
      .eq("is_active", true)
      .neq("category", "legacy_fixed_expenses"),
    supabase
      .from("recurring_cost_overrides")
      .select("cost_rule_id, service_from, amount")
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("service_from", `${monthKeys[0].year}-${String(monthKeys[0].month).padStart(2, "0")}-01`)
      .lt("service_from", (() => {
        const last = monthKeys[monthKeys.length - 1];
        const nm = last.month === 12 ? 1 : last.month + 1;
        const ny = last.month === 12 ? last.year + 1 : last.year;
        return `${ny}-${String(nm).padStart(2, "0")}-01`;
      })()),
    supabase
      .from("recurring_cost_categories")
      .select("slug, label")
      .eq("organization_id", DEFAULT_ORG_ID)
      .order("label"),
    // Fenêtre de 90 jours ≤ veille : sert à la fois à la fraîcheur par boutique
    // (dernière vraie saisie) et au dernier coffre connu. Colonnes réduites aux
    // seuls champs consommés par lastRealEntryByShop (Disk IO — cette fenêtre
    // couvre toutes les boutiques et tirait ~40 colonnes à chaque ouverture du
    // rapport). Filtrée sur les boutiques sélectionnées côté serveur.
    supabase
      .from("daily_entries")
      .select([
        "location_id", "entry_date", "updated_at",
        ...REAL_ENTRY_FIELDS,
      ].join(", "))
      .eq("organization_id", DEFAULT_ORG_ID)
      .gte("entry_date", bangkokOffsetDate(-90))
      .lte("entry_date", bangkokYesterday()),
  ]);

  const rawAllLocations = (locsData ?? []) as { id: string; name: string }[];
  // Enforce location access: if not all_locations, restrict to granted IDs
  const allLocations = hasAllLocationsAccess(perms)
    ? rawAllLocations
    : rawAllLocations.filter((l) => perms.location_access.some((a) => a.location_id === l.id));
  const requestedIds = locationsParam === "all"
    ? allLocations.map((l) => l.id)
    : locationsParam.split(",").filter(Boolean);
  // Intersect requested with allowed (prevents escalation via ?locations=)
  const selectedIds = hasAllLocationsAccess(perms)
    ? requestedIds
    : requestedIds.filter((id) => perms.location_access.some((a) => a.location_id === id));

  const allEntries = (entriesData ?? []) as unknown as DailyEntry[];
  const filtered = allEntries.filter((e) => selectedIds.includes(e.location_id));

  const allPrevEntries = (prevEntriesData ?? []) as unknown as DailyEntry[];
  const filteredPrev = allPrevEntries.filter((e) => selectedIds.includes(e.location_id));

  const overview = agg(filtered);
  const prevOverview = agg(filteredPrev);

  const byShop = allLocations
    .filter((l) => selectedIds.includes(l.id))
    .map((loc) => {
      const shopEntries = filtered.filter((e) => e.location_id === loc.id);
      return { locationId: loc.id, locationName: loc.name, ...agg(shopEntries) };
    });

  // Daily series for "Daily Rhythm" — revenue and entered expenses (operating + HR)
  // per day, summed across selected locations. Monthly fixed costs are not in
  // daily_entries — they surface in the "par poste" breakdown instead.
  const dailyMap = new Map<string, { revenue: number; expenses: number }>();
  for (const e of filtered) {
    const day = dailyMap.get(e.entry_date) ?? { revenue: 0, expenses: 0 };
    dailyMap.set(e.entry_date, {
      revenue: day.revenue + salesNetTotal(e),
      expenses: day.expenses + expTotal(e) + hrTotal(e),
    });
  }
  const dailyTotals = Array.from(dailyMap.entries())
    .map(([date, v]) => ({ date, revenue: v.revenue, expenses: v.expenses }))
    .sort((a, b) => a.date.localeCompare(b.date));

  // ── Fraîcheur des saisies + dernier coffre connu (règle dans lib/freshness) ──
  // Une vraie saisie = au moins un champ comptable non nul (une ligne write-back
  // Loyverse ne contient que ventes/paiements). Horizon = la veille, jamais la
  // journée en cours ; les provisions à dates futures sont ignorées.
  const statusHorizon = bangkokYesterday();
  const statusByShop = lastRealEntryByShop(
    ((statusEntriesData ?? []) as unknown as DailyEntry[])
      .filter((e) => selectedIds.includes(e.location_id)),
    statusHorizon,
  );
  const perShopStatus = allLocations
    .filter((l) => selectedIds.includes(l.id))
    .map((loc) => {
      const status = statusByShop.get(loc.id);
      return {
        locationId: loc.id,
        lastRealDate: status?.lastRealDate ?? null,
        lastUpdatedAt: status?.lastUpdatedAt ?? null,
        cashSafe: status?.cashSafe ?? null,
        cashSafeDate: status?.cashSafeDate ?? null,
      };
    });

  // Recurring costs — somme par catégorie sur les mois de la période (override mensuel
  // prioritaire sur l'estimé). Scope location direct ; les règles multi-shops sont ventilées à parts égales.
  type CostRule = { id: string; location_id: string | null; category: string; label: string; estimated_amount: number; scope_type: string };
  const costRules = ((costRulesData ?? []) as CostRule[]).filter((r) => r.scope_type === "location" && selectedIds.includes(r.location_id as string));
  const multiShopRules = ((costRulesData ?? []) as CostRule[]).filter((r) => r.scope_type !== "location");
  const overrideByRuleMonth = new Map<string, number>();
  for (const o of (costOverridesData ?? []) as Array<{ cost_rule_id: string; service_from: string; amount: number }>) {
    overrideByRuleMonth.set(`${o.cost_rule_id}|${String(o.service_from).slice(0, 7)}`, Number(o.amount ?? 0));
  }
  const catLabels = new Map<string, string>(((costCatsData ?? []) as Array<{ slug: string; label: string }>).map((c) => [c.slug, c.label]));
  const fixedExpenseTotals: Record<string, number> = {};
  const fixedExpenseCategories: { key: string; label: string }[] = [];
  const seenCats = new Set<string>();
  const pushCat = (key: string, label: string, amount: number) => {
    if (!seenCats.has(key)) { seenCats.add(key); fixedExpenseCategories.push({ key, label }); }
    fixedExpenseTotals[key] = (fixedExpenseTotals[key] ?? 0) + amount;
  };
  for (const r of costRules) {
    const label = catLabels.get(r.category) ?? r.label ?? r.category;
    let total = 0;
    for (const m of monthKeys) {
      const ym = `${m.year}-${String(m.month).padStart(2, "0")}`;
      total += overrideByRuleMonth.get(`${r.id}|${ym}`) ?? Number(r.estimated_amount ?? 0);
    }
    pushCat(r.category, label, total);
  }
  // Règles multi-shops : ventilation à parts égales sur les shops sélectionnés (simple et lisible).
  if (multiShopRules.length > 0 && selectedIds.length > 0) {
    for (const r of multiShopRules) {
      const label = catLabels.get(r.category) ?? r.label ?? r.category;
      let total = 0;
      for (const m of monthKeys) {
        const ym = `${m.year}-${String(m.month).padStart(2, "0")}`;
        total += overrideByRuleMonth.get(`${r.id}|${ym}`) ?? Number(r.estimated_amount ?? 0);
      }
      pushCat(r.category, label, total / selectedIds.length);
    }
  }
  const monthlyExpensesEntered = costRules.length > 0 || multiShopRules.length > 0;

  // Data completeness: how many calendar days in range vs. how many have entries
  const totalDaysInRange = countDaysInRange(from, to);
  const selectedShopCount = selectedIds.length;
  const expectedEntries = totalDaysInRange * selectedShopCount;
  const actualEntries = filtered.length;
  const completenessPercent = expectedEntries > 0 ? Math.round((actualEntries / expectedEntries) * 100) : 100;

  const shopsWithMissingData = byShop
    .filter((s) => {
      const shopEntries = filtered.filter((e) => e.location_id === s.locationId);
      return shopEntries.length < totalDaysInRange;
    })
    .map((s) => s.locationName.replace(/^Capybara Coffee\s*/i, "").trim());

  return Response.json({
    period: { from, to },
    locations: allLocations,
    overview,
    byShop,
    previousPeriod: { period: prev, overview: prevOverview },
    dailyTotals,
    // Dernière vraie saisie + dernier coffre connu par boutique (voir lib/freshness).
    perShopStatus,
    monthlyExpenses: {
      categories: fixedExpenseCategories.map((c) => ({ key: c.key, label: c.label })),
      totals: fixedExpenseTotals,
      entered: monthlyExpensesEntered,
    },
    completeness: {
      totalExpected: expectedEntries,
      totalFilled: actualEntries,
      percent: completenessPercent,
      shopsIncomplete: shopsWithMissingData,
    },
  });
}
