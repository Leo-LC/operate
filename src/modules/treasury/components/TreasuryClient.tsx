"use client";

import { useState, useEffect, useCallback } from "react";
import { Button } from "@/components/ui/button";
import { KpiStat } from "@/components/ui/kpi-stat";
import { toast } from "sonner";
import { CashCounter } from "@/modules/treasury/components/CashCounter";

// ── Types ─────────────────────────────────────────────────────────────────────

interface BankAccount {
  id: string;
  location_id: string | null;
  account_name: string;
  declared_balance: number | null;
  last_verified_at: string | null;
  reliability: "low" | "medium" | "high";
  notes: string | null;
}

interface Reserve {
  id: string;
  category: string;
  priority: "critical" | "high" | "medium" | "special";
  label: string;
  amount_required: number;
  amount_reserved: number;
  due_date: string | null;
  is_recurring: boolean;
  notes: string | null;
  month: string | null;
}

interface CashPosition {
  id: string;
  location_id: string;
  cash_on_hand: number | null;
  expected_transfer: number | null;
  last_count_date: string | null;
  notes: string | null;
}

interface Location {
  id: string;
  name: string;
}

interface TreasuryData {
  bankAccounts: BankAccount[];
  reserves: Reserve[];
  cashPositions: CashPosition[];
  locations: Location[];
}

// ── Formatting ────────────────────────────────────────────────────────────────

function thb(n: number | null | undefined): string {
  if (n == null) return "—";
  return "฿" + Math.round(n).toLocaleString("en");
}

function pct(n: number): string {
  return `${Math.round(n)}%`;
}

// ── Reliability badge ─────────────────────────────────────────────────────────

function ReliabilityBadge({ r }: { r: BankAccount["reliability"] }) {
  const cfg = {
    high:   { color: "var(--good)", label: "High" },
    medium: { color: "var(--warn)", label: "Medium" },
    low:    { color: "var(--bad)",  label: "Low" },
  }[r];
  return (
    <span style={{ fontSize: 11, fontWeight: 600, color: cfg.color }}>
      {cfg.label}
    </span>
  );
}

// ── Priority badge ────────────────────────────────────────────────────────────

function PriorityBadge({ p }: { p: Reserve["priority"] }) {
  const cfg = {
    critical: { color: "var(--bad)",    bg: "var(--bad-soft)",  label: "Critical" },
    high:     { color: "var(--warn)",   bg: "var(--warn-soft)", label: "High" },
    medium:   { color: "var(--info)",   bg: "var(--info-soft)", label: "Medium" },
    special:  { color: "var(--bronze)", bg: "var(--bronze-soft)", label: "Special" },
  }[p];
  return (
    <span style={{
      display: "inline-block", fontSize: 10, fontWeight: 600, letterSpacing: "0.05em",
      padding: "2px 6px", borderRadius: "var(--r-pill)",
      background: cfg.bg, color: cfg.color,
    }}>
      {cfg.label}
    </span>
  );
}

// ── Section wrapper ───────────────────────────────────────────────────────────

function Section({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div style={{ borderRadius: "var(--r-lg)", border: "1px solid var(--line)", background: "transparent", overflow: "hidden" }}>
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "10px 16px", borderBottom: "1px solid var(--line)", background: "transparent",
      }}>
        <h3 style={{ margin: 0, fontSize: 12, fontWeight: 600, color: "var(--fg-3)", letterSpacing: "-0.01em" }}>{title}</h3>
        {action}
      </div>
      {children}
    </div>
  );
}

// ── Cash Position Form ────────────────────────────────────────────────────────

function CashPositionRow({
  loc,
  pos,
  onSave,
}: {
  loc: Location;
  pos: CashPosition | undefined;
  onSave: (p: Partial<CashPosition> & { location_id: string }) => Promise<void>;
}) {
  const [editing, setEditing] = useState(false);
  const [cashOnHand, setCashOnHand] = useState(String(pos?.cash_on_hand ?? ""));
  const [expectedTransfer, setExpectedTransfer] = useState(String(pos?.expected_transfer ?? ""));
  const [lastCount, setLastCount] = useState(pos?.last_count_date ?? "");
  const [saving, setSaving] = useState(false);

  const shortName = loc.name.replace(/^Capybara Coffee\s*/i, "").trim() || loc.name;

  async function handleSave() {
    setSaving(true);
    try {
      await onSave({
        location_id: loc.id,
        cash_on_hand: cashOnHand !== "" ? Number(cashOnHand) : undefined,
        expected_transfer: expectedTransfer !== "" ? Number(expectedTransfer) : undefined,
        last_count_date: lastCount || undefined,
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="trs-cashpos-row">
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div>
          <p style={{ margin: 0, fontSize: 13, fontWeight: 500, color: "var(--fg)" }}>{shortName}</p>
          {!editing && (
            <p style={{ margin: "3px 0 0", fontSize: 12, color: "var(--fg-4)" }}>
              Cash: <span className="mono tabular-nums">{thb(pos?.cash_on_hand)}</span> · Transfer: <span className="mono tabular-nums">{thb(pos?.expected_transfer)}</span>
              {pos?.last_count_date ? ` · Last count: ${pos.last_count_date}` : ""}
            </p>
          )}
        </div>
        {!editing && (
          <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>Edit</Button>
        )}
      </div>
      {editing && (
        <div className="trs-cashpos-grid">
          <div>
            <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Cash on hand</label>
            <input
              type="number"
              value={cashOnHand}
              onChange={(e) => setCashOnHand(e.target.value)}
              placeholder="฿0"
              style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }}
            />
          </div>
          <div>
            <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Expected transfer</label>
            <input
              type="number"
              value={expectedTransfer}
              onChange={(e) => setExpectedTransfer(e.target.value)}
              placeholder="฿0"
              style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }}
            />
          </div>
          <div>
            <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Last count date</label>
            <input
              type="date"
              value={lastCount}
              onChange={(e) => setLastCount(e.target.value)}
              style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }}
            />
          </div>
          <div style={{ display: "flex", gap: 6 }}>
            <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>
            <Button size="sm" onClick={() => void handleSave()} disabled={saving}>
              {saving ? "…" : "Save"}
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Reserve Form ──────────────────────────────────────────────────────────────

function AddReserveForm({ onAdd }: { onAdd: (r: Partial<Reserve>) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState("salary");
  const priority: Reserve["priority"] = "high";
  const [amountRequired, setAmountRequired] = useState("");
  const [amountReserved, setAmountReserved] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!label || !amountRequired) return;
    setSaving(true);
    try {
      await onAdd({ label, category, priority, amount_required: Number(amountRequired), amount_reserved: Number(amountReserved) || 0, due_date: dueDate || undefined });
      setLabel(""); setAmountRequired(""); setAmountReserved(""); setDueDate("");
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  if (!open) return (
    <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>+ Add reserve</Button>
  );

  return (
    <div className="trs-reserve-form">
      <div className="trs-reserve-grid">
        <div>
          <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Label</label>
          <input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. June salaries"
            style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }} />
        </div>
        <div>
          <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Category</label>
          <select value={category} onChange={(e) => setCategory(e.target.value)}
            style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 6px", fontSize: 12, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }}>
            {["salary","rent","taxes","supplier","animals","utilities","maintenance","marketing","owner_withdrawal","emergency"].map((c) => (
              <option key={c} value={c}>{c.replace("_", " ")}</option>
            ))}
          </select>
        </div>
        <div>
          <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Required (฿)</label>
          <input type="number" value={amountRequired} onChange={(e) => setAmountRequired(e.target.value)} placeholder="0"
            style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }} />
        </div>
        <div>
          <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Reserved (฿)</label>
          <input type="number" value={amountReserved} onChange={(e) => setAmountReserved(e.target.value)} placeholder="0"
            style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }} />
        </div>
        <div>
          <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Due date</label>
          <input type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)}
            style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }} />
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button size="sm" onClick={() => void handleSave()} disabled={saving || !label || !amountRequired}>
            {saving ? "…" : "Add"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Bank Account Form ─────────────────────────────────────────────────────────

function AddBankAccountForm({ onAdd }: { onAdd: (a: { account_name: string; declared_balance: number | null }) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [balance, setBalance] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (!name.trim()) return;
    setSaving(true);
    try {
      await onAdd({ account_name: name.trim(), declared_balance: balance !== "" ? Number(balance) : null });
      setName(""); setBalance("");
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  if (!open) return (
    <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>+ Add account</Button>
  );

  return (
    <div className="trs-reserve-form">
      <div className="trs-reserve-grid">
        <div>
          <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Account name</label>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Bangkok Bank main"
            style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }} />
        </div>
        <div>
          <label style={{ fontSize: 11, color: "var(--fg-4)", display: "block", marginBottom: 2 }}>Declared balance (฿)</label>
          <input type="number" value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="0"
            style={{ width: "100%", height: 32, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 8px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none" }} />
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <Button size="sm" variant="secondary" onClick={() => setOpen(false)}>Cancel</Button>
          <Button size="sm" onClick={() => void handleSave()} disabled={saving || !name.trim()}>
            {saving ? "…" : "Add"}
          </Button>
        </div>
      </div>
    </div>
  );
}

// ── Main component ────────────────────────────────────────────────────────────

// Cache module : la page est démontée à chaque navigation — re-entrée
// instantanée, revalidation en arrière-plan. Toutes les mutations repassent
// par load(), qui rafraîchit le cache.
let treasuryCache: TreasuryData | null = null;

export function TreasuryClient() {
  const [data, setData] = useState<TreasuryData | null>(treasuryCache);
  const [loading, setLoading] = useState(treasuryCache === null);
  // Inline delete confirmations (replaces window.confirm): the id of the row
  // whose delete button was pressed; a second click confirms.
  const [confirmBankId, setConfirmBankId] = useState<string | null>(null);
  const [confirmReserveId, setConfirmReserveId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!treasuryCache) setLoading(true);
    try {
      const res = await fetch("/api/treasury");
      if (res.ok) {
        const json = await res.json() as TreasuryData;
        treasuryCache = json;
        setData(json);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function saveCashPosition(pos: Partial<CashPosition> & { location_id: string }) {
    const res = await fetch("/api/treasury/cash-positions", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(pos),
    });
    if (!res.ok) { toast.error("Save failed"); return; }
    toast.success("Cash position saved");
    await load();
  }

  async function addReserve(r: Partial<Reserve>) {
    const res = await fetch("/api/treasury/reserves", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(r),
    });
    if (!res.ok) { toast.error("Save failed"); return; }
    toast.success("Reserve added");
    await load();
  }

  async function updateReserve(id: string, fields: Partial<Reserve>) {
    const res = await fetch("/api/treasury/reserves", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, ...fields }),
    });
    if (!res.ok) { toast.error("Save failed"); return; }
    await load();
  }

  async function deleteReserve(id: string) {
    await fetch("/api/treasury/reserves", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    await load();
  }

  async function addBankAccount(account: { account_name: string; declared_balance: number | null }) {
    const res = await fetch("/api/treasury/bank-accounts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(account),
    });
    if (!res.ok) { toast.error("Save failed"); return; }
    toast.success("Bank account added");
    await load();
  }

  async function deleteBankAccount(id: string) {
    const res = await fetch("/api/treasury/bank-accounts", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    if (!res.ok) { toast.error("Delete failed"); return; }
    toast.success("Bank account deleted");
    await load();
  }

  // ── Computed totals ─────────────────────────────────────────────────────────

  const totalCash = (data?.cashPositions ?? []).reduce((s, p) => s + (p.cash_on_hand ?? 0), 0);
  const totalExpectedTransfer = (data?.cashPositions ?? []).reduce((s, p) => s + (p.expected_transfer ?? 0), 0);
  const totalBank = (data?.bankAccounts ?? []).reduce((s, a) => s + (a.declared_balance ?? 0), 0);
  const totalVisible = totalCash + totalExpectedTransfer + totalBank;
  const totalReserved = (data?.reserves ?? []).reduce((s, r) => s + r.amount_required, 0);
  const totalReservedSoFar = (data?.reserves ?? []).reduce((s, r) => s + r.amount_reserved, 0);
  const freeCash = totalVisible - totalReserved;

  const statusColor = freeCash < 0 ? "var(--bad)" : freeCash < totalReserved * 0.2 ? "var(--warn)" : "var(--good)";
  const statusLabel = freeCash < 0 ? "Critical" : freeCash < totalReserved * 0.2 ? "Watch" : "OK";

  // Nothing recorded yet (no cash position, no declared bank balance, no
  // reserve): "OK" would assert a healthy position the data does not
  // support — presentation-only honest label from existing fields.
  const anySourceRecorded =
    (data?.cashPositions ?? []).some((p) => p.cash_on_hand != null || p.expected_transfer != null) ||
    (data?.bankAccounts ?? []).some((a) => a.declared_balance != null) ||
    (data?.reserves ?? []).length > 0;
  const hasData = !!data && anySourceRecorded;

  if (loading) return (
    <div className="trs" style={{ display: "flex", justifyContent: "center", padding: "80px 0", color: "var(--fg-4)", fontSize: 14 }}>Loading…</div>
  );

  return (
    <div className="trs trs-shell">
      <header className="ui-module-header">
        <nav aria-label="Breadcrumb">
          <ol className="ui-breadcrumb">
            <li>
              <span aria-current="page">Treasury</span>
            </li>
          </ol>
        </nav>
        <div className="ui-module-header-row">
          <h1 className="ui-module-title">Treasury</h1>
        </div>
      </header>

      {/* Top summary — shared KPI cards on the responsive grid */}
      <div className="ui-kpi-grid">
        <KpiStat
          label="Cash in shops"
          value={hasData ? thb(totalCash) : "—"}
          hint={!hasData ? "No data recorded" : undefined}
        />
        <KpiStat
          label="Bank balance declared"
          value={hasData ? thb(totalBank) : "—"}
          hint={!hasData ? "No data recorded" : undefined}
        />
        <KpiStat
          label="Reserved obligations"
          value={hasData ? thb(totalReserved) : "—"}
          hint={!hasData ? "No data recorded" : undefined}
        />
        <KpiStat
          label="Free cash"
          value={hasData ? thb(freeCash) : "—"}
          tone={!hasData ? undefined : freeCash < 0 ? "negative" : freeCash < totalReserved * 0.2 ? undefined : "positive"}
          data-alert={hasData && freeCash >= 0 && freeCash < totalReserved * 0.2 ? "warn" : undefined}
          hint={hasData ? statusLabel : "No data recorded"}
        />
      </div>

      {/* Free cash formula — figures are shown only when at least one source
          is recorded; otherwise nothing here reads as a known amount. */}
      <div className="trs-formula">
        <span className="mono tabular-nums">{hasData ? thb(totalCash) : "—"} cash</span>
        <span>+</span>
        <span className="mono tabular-nums">{hasData ? thb(totalBank) : "—"} bank</span>
        <span>+</span>
        <span className="mono tabular-nums">{hasData ? thb(totalExpectedTransfer) : "—"} transfers</span>
        <span>−</span>
        <span className="mono tabular-nums">{hasData ? thb(totalReserved) : "—"} reserves</span>
        <span>=</span>
        <span className="mono tabular-nums" style={hasData ? { fontWeight: 700, color: statusColor } : undefined}>{hasData ? thb(freeCash) : "—"} free cash</span>
        <span className="trs-formula-pill" style={hasData ? { background: statusColor } : { background: "var(--ui-panel-2)", color: "var(--ui-fg-3)", border: "1px solid var(--ui-line)" }}>
          {hasData ? statusLabel : "No data"}
        </span>
      </div>

      {/* Cash by shop */}
      {data && data.locations.length > 0 && (
        <Section title="Cash by shop">
          {data.locations.map((loc) => (
            <CashPositionRow
              key={loc.id}
              loc={loc}
              pos={data.cashPositions.find((p) => p.location_id === loc.id)}
              onSave={saveCashPosition}
            />
          ))}
        </Section>
      )}

      {/* Cash counter — denomination counts per shop with history */}
      {data && data.locations.length > 0 && (
        <CashCounter locations={data.locations} onCashPositionChanged={() => void load()} />
      )}

      {/* Bank accounts */}
      <Section title="Bank accounts" action={
        <AddBankAccountForm onAdd={addBankAccount} />
      }>
        {(data?.bankAccounts ?? []).length === 0 ? (
          <div className="trs-list-empty">
            No bank accounts added yet. Add your first account above.
          </div>
        ) : (
          data?.bankAccounts.map((acc) => (
            <div key={acc.id} className="trs-bank-row">
              <div>
                <p style={{ margin: 0, fontSize: 13, fontWeight: 500, color: "var(--fg)" }}>{acc.account_name}</p>
                <p style={{ margin: "3px 0 0", fontSize: 12, color: "var(--fg-4)" }}>
                  Balance: <span className="mono tabular-nums">{thb(acc.declared_balance)}</span>
                  {acc.last_verified_at ? ` · Verified: ${acc.last_verified_at}` : " · Not verified"}
                  {" · Reliability: "}<ReliabilityBadge r={acc.reliability} />
                </p>
              </div>
              {confirmBankId === acc.id ? (
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  <span style={{ fontSize: 12, color: "var(--bad)" }}>Delete this account?</span>
                  <Button size="sm" variant="secondary" onClick={() => setConfirmBankId(null)}>Cancel</Button>
                  <Button size="sm" onClick={() => { setConfirmBankId(null); void deleteBankAccount(acc.id); }}>
                    Delete
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setConfirmBankId(acc.id)}>
                  Delete
                </Button>
              )}
            </div>
          ))
        )}
      </Section>

      {/* Reserves tracker */}
      <Section title="Reserve tracker">
        {(data?.reserves ?? []).length === 0 ? (
          <div className="trs-list-empty">
            No reserves added yet.
          </div>
        ) : (
          <>
            {/* Summary row */}
            <div className="trs-reserve-head">
              <span>Obligation</span>
              <span style={{ textAlign: "right" }}>Required</span>
              <span style={{ textAlign: "right" }}>Reserved</span>
              <span style={{ textAlign: "right" }}>% complete</span>
            </div>
            {data?.reserves.map((r) => {
              const completePct = r.amount_required > 0 ? (r.amount_reserved / r.amount_required) * 100 : 100;
              const barColor = completePct >= 80 ? "var(--good)" : completePct >= 50 ? "var(--warn)" : "var(--bad)";
              return (
                <div key={r.id} className="trs-reserve-row">
                  <div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                      <PriorityBadge p={r.priority} />
                      <span style={{ fontSize: 13, fontWeight: 500, color: "var(--fg)" }}>{r.label}</span>
                    </div>
                    {r.due_date && <p style={{ margin: "2px 0 0", fontSize: 11, color: "var(--fg-4)" }}>Due {r.due_date}</p>}
                  </div>
                  <span className="mono tabular-nums" style={{ textAlign: "right", fontSize: 13, color: "var(--fg-2)" }}>{thb(r.amount_required)}</span>
                  <div>
                    <input
                      type="number"
                      defaultValue={r.amount_reserved}
                      onBlur={(e) => {
                        const val = Number(e.target.value);
                        if (val !== r.amount_reserved) void updateReserve(r.id, { amount_reserved: val });
                      }}
                      style={{ width: "100%", height: 28, borderRadius: "var(--r-sm)", border: "1px solid var(--line)", padding: "0 6px", fontSize: 13, background: "var(--bg-2)", color: "var(--fg)", outline: "none", textAlign: "right" }}
                    />
                    <div style={{ height: 4, background: "var(--bg-2)", borderRadius: 2, overflow: "hidden", marginTop: 4 }}>
                      <div style={{ width: `${Math.min(100, completePct)}%`, height: "100%", background: barColor, borderRadius: 2, transition: "width 0.3s ease" }} />
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end" }}>
                    <span className="mono tabular-nums" style={{ fontSize: 12, fontWeight: 600, color: barColor }}>{pct(completePct)}</span>
                    {confirmReserveId === r.id ? (
                      <>
                        <Button size="sm" variant="secondary" onClick={() => setConfirmReserveId(null)}>Cancel</Button>
                        <Button size="sm" onClick={() => { setConfirmReserveId(null); void deleteReserve(r.id); }}>
                          Delete
                        </Button>
                      </>
                    ) : (
                      <Button size="sm" variant="ghost" onClick={() => setConfirmReserveId(r.id)}>×</Button>
                    )}
                  </div>
                </div>
              );
            })}
            {/* Totals */}
            <div className="trs-reserve-totals">
              <span style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>Total</span>
              <span className="mono tabular-nums" style={{ textAlign: "right", fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>{thb(totalReserved)}</span>
              <span className="mono tabular-nums" style={{ textAlign: "right", fontSize: 13, fontWeight: 600, color: "var(--good)" }}>{thb(totalReservedSoFar)}</span>
              <span className="mono tabular-nums" style={{ textAlign: "right", fontSize: 12, fontWeight: 700, color: totalReserved > 0 ? (totalReservedSoFar / totalReserved >= 0.8 ? "var(--good)" : "var(--warn)") : "var(--good)" }}>
                {totalReserved > 0 ? pct((totalReservedSoFar / totalReserved) * 100) : "—"}
              </span>
            </div>
          </>
        )}
        <AddReserveForm onAdd={addReserve} />
      </Section>
    </div>
  );
}