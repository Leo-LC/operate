"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { LayoutDashboardIcon, LayersIcon, CalculatorIcon, BarChart3Icon, PlugIcon, CalendarClockIcon, VaultIcon } from "lucide-react";
import { ControlledTabs, type ControlledTab } from "@/components/ui/module-tabs";
import { TableScrollAffordance } from "@/components/ui/table-scroll-affordance";
import { useUiVisibility } from "@/components/visibility";
import { trackVisit } from "@/lib/track-visit";
import { LoyverseDashboard } from "@/modules/loyverse/components/LoyverseDashboard";
import { DirectionOverview } from "./DirectionOverview";
import { DirectionCashSafes } from "./DirectionCashSafes";
import { DirectionDeposits } from "./DirectionDeposits";
import { DirectionSourceBanner } from "./DirectionSourceBanner";
import { DirectionComparaison } from "./DirectionComparaison";
import { DirectionDetails } from "./DirectionDetails";
import { DirectionDaily } from "./DirectionDaily";
import { DirectionEndOfMonth } from "./DirectionEndOfMonth";

type TabKey = "overview" | "coffre" | "loyverse" | "comparaison" | "daily" | "details" | "end_of_month";
type TabDef = { value: TabKey; label: string; icon: React.ElementType };

const ALL_TABS: TabDef[] = [
  { value: "loyverse", label: "Dashboard", icon: PlugIcon },
  // Cash & Dépôts : soldes de coffre par boutique + dépôts aux boss & associés.
  { value: "coffre", label: "Cash & Dépôts", icon: VaultIcon },
  // La Vue d'ensemble a absorbé l'ancien onglet Dashboard (une seule lecture,
  // chiffres saisis des accounting sheets).
  { value: "overview", label: "Vue d'ensemble", icon: LayoutDashboardIcon },
  { value: "comparaison", label: "Comparaison", icon: BarChart3Icon },
  { value: "daily", label: "Résultat quotidien", icon: CalculatorIcon },
  { value: "details", label: "Détails", icon: LayersIcon },
  { value: "end_of_month", label: "Fin de mois", icon: CalendarClockIcon },
];

/**
 * Tab visibility uses the unified eye-toggle system (`tab:direction.<key>` in
 * module_visibility): masked tabs disappear for non-privileged roles, render
 * dimmed with an eye for owner/admin, and only the owner gets the eye toggle.
 * The Cash & dépôts tab is additionally gated per user via the
 * `direction.coffre` sub-permission (Admin › Users › Module Access).
 */
export function DirectionClient({
  canSync = true,
  userRole = "",
  canSeeCoffre = false,
}: {
  canSync?: boolean;
  userRole?: string;
  canSeeCoffre?: boolean;
}) {
  const { isVisible, canSeeHidden } = useUiVisibility();

  // Loyverse est le premier onglet : c'est là que le module s'ouvre.
  const [active, setActive] = useState<TabKey>("loyverse");

  // Tabs that exist for this user: the Cash & dépôts tab requires its
  // sub-permission; the global eye mask then hides/dims what remains.
  const existingTabs = ALL_TABS.filter((t) => t.value !== "coffre" || canSeeCoffre);
  const tabsForUser = existingTabs.filter((t) => canSeeHidden || isVisible(`tab:direction.${t.value}`));

  // Ensure active is visible; if not, switch to first visible
  useEffect(() => {
    if (!tabsForUser.some((t) => t.value === active)) {
      setActive(tabsForUser[0]?.value ?? "overview");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSeeHidden, isVisible, canSeeCoffre]);

  // Onglets ouverts réellement (Admin › Activity, détail par utilisateur) :
  // l'onglet n'est jamais dans l'URL, on le signale donc ici à chaque changement.
  const trackedTab = useRef<TabKey | null>(null);
  useEffect(() => {
    if (trackedTab.current === active) return;
    trackedTab.current = active;
    trackVisit("direction", active);
  }, [active]);

  const controlledTabs: ControlledTab[] = existingTabs.map((tab) => ({
    value: tab.value,
    label: tab.label,
    icon: tab.icon,
    visibilityKey: `tab:direction.${tab.value}`,
  }));

  const activeTabLabel = ALL_TABS.find((tab) => tab.value === active)?.label ?? "Direction";

  return (
    <div className="dir-shell">
      <TableScrollAffordance />
      <div className="dir dir-head">
        <div className="ui-module-header">
          <nav aria-label="Breadcrumb">
            <ol className="ui-breadcrumb">
              <li>
                <Link href="/direction">Direction</Link>
                <span className="ui-breadcrumb-sep" aria-hidden> / </span>
              </li>
              <li>
                <span aria-current="page">{activeTabLabel}</span>
              </li>
            </ol>
          </nav>
          {/* Pas de titre : le breadcrumb suffit. */}
          {/* Tab bar with eye toggle per tab for privileged users */}
          <ControlledTabs
            tabs={controlledTabs}
            value={active}
            onChange={(v) => setActive(v as TabKey)}
            ariaLabel="Direction"
          />
          {/* Seven tabs do not fit a phone: say that the strip scrolls. */}
          <p className="ui-scroll-note">↔ Faites défiler les onglets</p>
        </div>
      </div>

      {/* The Loyverse dashboard renders as a sibling of the Direction panel
          stack. `embedded` drops its own module header: the Direction tab bar
          above is the only navigation (no "Sales / Dashboard" inception), and
          only the dashboard content shows here — Shifts / Price Check /
          Analysis stay on the standalone /loyverse page. */}
      {active === "loyverse" ? (
        <LoyverseDashboard canSync={canSync} embedded />
      ) : (
        <div className="dir dir-body">
          {active === "overview" && <DirectionOverview />}
          {active === "coffre" && (
            <>
              <DirectionCashSafes canSync={userRole === "owner"} canAdjust={userRole === "owner"} />
              <DirectionDeposits canManage={userRole === "owner"} />
            </>
          )}
          {active === "comparaison" && <DirectionComparaison />}
          {active === "daily" && <DirectionDaily />}
          {active === "details" && <DirectionDetails />}
          {active === "end_of_month" && <DirectionEndOfMonth />}
          {/* Diagnostic, not a driving metric: kept at the end of the panel. */}
          {userRole === "owner" && <DirectionSourceBanner userRole={userRole} />}
        </div>
      )}
    </div>
  );
}
