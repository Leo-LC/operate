"use client";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Pill } from "@/components/ui/pill";
import { ControlledTabs } from "@/components/ui/module-tabs";
import { ShopSingleSelect } from "@/components/ui/filters";
import { PlusIcon, PencilIcon, ArchiveIcon, Trash2Icon, ArchiveRestoreIcon, Loader2Icon, ArrowUpDownIcon, ArrowUpIcon, ArrowDownIcon, SearchIcon, XIcon, CheckIcon, ChevronDownIcon, DownloadIcon } from "lucide-react";
import type { Employee, AdminLocation } from "@/modules/admin/types";
import { buildEmployeeDocumentsCsv, collectMatrixDocTypes, getDocTypeLabel } from "@/modules/admin/lib/employee-documents";
import { EMPTY_EMPLOYEE_FORM, NATIONALITIES, THAI_BANKS, type EmployeeFormState } from "./EmployeeForm";
import { BankAccountDisplay, BankAccountInput } from "./BankAccountField";
import { formatThaiBankAccount } from "@/modules/admin/lib/thai-bank-account";
import { EmployeeDocumentsSection } from "./EmployeeDocumentsSection";
import { TopLevelPeopleClient } from "./TopLevelPeopleClient";

interface Props {
  locations: AdminLocation[];
}

type FormState = EmployeeFormState;
const EMPTY_FORM: FormState = EMPTY_EMPLOYEE_FORM;

const MODAL_BACKDROP: React.CSSProperties = {
  position: "fixed", inset: 0, zIndex: 50,
  display: "flex", alignItems: "center", justifyContent: "center",
  background: "var(--overlay-strong)", backdropFilter: "blur(2px)",
  padding: "0 16px",
};

const MODAL_PANEL: React.CSSProperties = {
  width: "100%", maxWidth: 520,
  borderRadius: "var(--r-lg)", border: "1px solid var(--line)",
  background: "transparent", padding: 24,
  boxShadow: "var(--shadow-2)",
};

const SIMPLE_INPUT: React.CSSProperties = {
  height: 36, borderRadius: "var(--r-sm)", border: "1px solid var(--line-strong)",
  background: "var(--bg)", color: "var(--fg)", padding: "0 10px", fontSize: 13, width: "100%",
};

type SortKey = "first_name" | "nationality" | "shop" | "salary" | "thai_bank" | "has_id" | "service_charge";
type SortDir = "asc" | "desc";

const COLUMNS: { key: SortKey | null; label: string }[] = [
  { key: "first_name", label: "First name" },
  { key: "nationality", label: "Nationality" },
  { key: "shop", label: "Shop" },
  { key: "salary", label: "Salary" },
  { key: "thai_bank", label: "Thai bank" },
  { key: "has_id", label: "ID" },
  { key: "service_charge", label: "Service charge" },
  { key: null, label: "" },
];

const SORT_HEADER_STYLE: React.CSSProperties = {
  display: "inline-flex", alignItems: "center", gap: 6,
  background: "transparent", border: "none", padding: 0, cursor: "pointer",
  font: "inherit", letterSpacing: "inherit", textTransform: "inherit",
};

function primaryShopName(emp: Employee): string | null {
  const primary = emp.employee_locations?.find((el) => el.is_primary);
  if (primary) return primary.location_name;
  if (emp.employee_locations && emp.employee_locations.length > 0) return emp.employee_locations[0].location_name;
  return emp.location_name;
}

function primarySalary(emp: Employee): number | null {
  const perLoc = (emp.employee_locations ?? []).filter((el) => el.base_salary_monthly != null);
  return perLoc[0]?.base_salary_monthly ?? emp.base_salary_monthly;
}

// Auto-scroll the opened fiche to the top of the viewport so the user sees
// the content right away. Desktop + tablet landscape only: on phones the
// table is already edge-to-edge and a scroll jump feels disorienting.
function shouldAutoScrollOnExpand(): boolean {
  if (typeof window === "undefined") return false;
  try {
    if (window.matchMedia("(min-width: 1024px)").matches) return true;
    return window.matchMedia("(min-width: 768px) and (orientation: landscape)").matches;
  } catch {
    return false;
  }
}

// Salary shown in the consultation panel: contextual to the shop filter when
// the employee works there, otherwise the primary location's salary.
function displaySalary(emp: Employee, shopFilter: string | null): { label: string; value: string } {
  const locs = emp.employee_locations ?? [];
  const match = shopFilter ? locs.find((el) => el.location_id === shopFilter) : undefined;
  const target = match ?? locs.find((el) => el.is_primary) ?? locs[0];
  const salary = target?.base_salary_monthly ?? emp.base_salary_monthly;
  const label = match
    ? `Base salary at ${match.location_name}`
    : target
      ? `Base salary${locs.length > 1 ? ` at ${target.location_name}` : ""}`
      : "Base salary";
  return { label, value: salary != null ? `฿${salary.toLocaleString()}/mo` : "—" };
}

function displayServiceCharge(emp: Employee): string {
  const pct = emp.service_charge_pct != null ? `${emp.service_charge_pct}%` : "Shop default";
  const locs = emp.employee_locations ?? [];
  if (locs.length > 0) {
    const off = locs.filter((el) => el.service_charge_eligible === false);
    if (off.length === locs.length) return "Not eligible";
    if (off.length > 0) return `${pct} · off at ${off.map((el) => el.location_name).join(", ")}`;
    return `${pct} · eligible`;
  }
  return emp.service_charge_eligible === false ? "Not eligible" : `${pct} · eligible`;
}

function ViewField({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 140 }}>
      <span className="eyebrow" style={{ color: "var(--fg-3)" }}>{label}</span>
      <span style={{ fontSize: 13, color: "var(--fg)" }}>{children}</span>
    </div>
  );
}

// Read-only consultation panel: no inputs, no layout jump. Editing happens
// explicitly via the Edit button, which swaps this panel for the form.
function EmployeeViewPanel({ emp, shopFilter, onEdit, onCollapse, onDocumentsChange }: {
  emp: Employee;
  shopFilter: string | null;
  onEdit: () => void;
  onCollapse: () => void;
  onDocumentsChange: () => void;
}) {
  const isArchived = !!emp.archived_at;
  const bankName = ((emp as unknown as { bank_name?: string | null }).bank_name ?? "").trim();
  const bankNumber = (emp as unknown as { bank_account_number?: string | null }).bank_account_number ?? "";
  const holderName = ((emp as unknown as { bank_account_name?: string | null }).bank_account_name ?? "").trim();
  const salary = displaySalary(emp, shopFilter);
  const fullName = `${emp.first_name} ${emp.last_name ?? ""}`.trim();
  const locs = emp.employee_locations ?? [];
  const sectionStyle: React.CSSProperties = { borderBottom: "1px solid var(--line)", paddingBottom: 12 };

  return (
    <div style={{ borderRadius: "var(--r-lg)", border: "1px solid var(--line)", background: "var(--surface)", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={sectionStyle}>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
          <ViewField label="Name">{fullName || "—"}</ViewField>
          <ViewField label="Nationality">{emp.nationality || "—"}</ViewField>
        </div>
      </div>

      <div style={sectionStyle}>
        <span className="eyebrow">Compensation</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: "var(--s-2)" }}>
          <ViewField label={salary.label}>{salary.value}</ViewField>
          <ViewField label="Service charge">{displayServiceCharge(emp)}</ViewField>
          <ViewField label="Thai bank account">{emp.has_thai_bank_account ? "Yes" : "No"}</ViewField>
        </div>
        {emp.has_thai_bank_account && (bankName || bankNumber || holderName) && (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 12, marginTop: "var(--s-2)", padding: "var(--s-3)", border: "1px dashed var(--line)", borderRadius: "var(--r-md)", background: "var(--surface-2)" }}>
            {bankName && <ViewField label="Bank">{bankName}</ViewField>}
            {bankNumber && <ViewField label="Account number"><BankAccountDisplay value={bankNumber} bankName={bankName} /></ViewField>}
            {holderName && <ViewField label="Holder">{holderName}</ViewField>}
          </div>
        )}
      </div>

      <div style={sectionStyle}>
        <EmployeeDocumentsSection
          employeeId={emp.id}
          documents={emp.employee_documents ?? []}
          onRefresh={onDocumentsChange}
        />
      </div>

      <div style={{ paddingTop: "var(--s-2)" }}>
        <span className="eyebrow">Shops</span>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: "var(--s-2)" }}>
          {locs.length === 0 && <span style={{ fontSize: 12, color: "var(--fg-4)" }}>No shop assigned.</span>}
          {locs.map((el) => (
            <div key={el.location_id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: "var(--r-sm)", border: "1px solid var(--line)", background: "var(--bg)", fontSize: 12, color: "var(--fg-3)" }}>
              <span style={{ fontWeight: 500, color: el.is_primary ? "var(--bronze)" : "var(--fg-3)" }}>{el.location_name}{el.is_primary ? " ★ primary" : ""}</span>
              {el.base_salary_monthly != null && <span style={{ fontSize: 11, color: "var(--fg-4)" }}>฿{el.base_salary_monthly.toLocaleString()}/mo</span>}
              <span style={{ fontSize: 11, color: el.service_charge_eligible !== false ? "var(--good)" : "var(--bad)" }}>{el.service_charge_eligible !== false ? "SC" : "no SC"}</span>
            </div>
          ))}
        </div>
      </div>

      <div style={{ display: "flex", gap: 8, paddingTop: "var(--s-3)", borderTop: "1px solid var(--line)" }}>
        {!isArchived && (
          <Button size="sm" onClick={onEdit}>
            <PencilIcon className="size-3.5" />
            Edit
          </Button>
        )}
        <Button size="sm" variant="secondary" onClick={onCollapse}>Close</Button>
      </div>
    </div>
  );
}

function SimpleEmployeeForm({ form, locIds, primaryLoc, locations, locationSalaries, locationEligible, submitting, onChange, onToggleLoc, onSetPrimary, onSalaryChange, onEligibleChange, onSubmit, onCancel, submitLabel, activeShopId, readOnlyShops, employeeId, documents, onDocumentsChange }: {
  form: FormState; locIds: Set<string>; primaryLoc: string; locations: AdminLocation[]; locationSalaries: Record<string, string>; locationEligible: Record<string, boolean>; submitting: boolean;
  onChange: (key: keyof FormState, value: string | boolean) => void; onToggleLoc: (id: string) => void;
  onSetPrimary: (id: string) => void; onSalaryChange: (id: string, value: string) => void; onEligibleChange: (id: string, value: boolean) => void; onSubmit: (event: React.FormEvent) => void; onCancel: () => void; submitLabel: string;
  activeShopId?: string | null; readOnlyShops?: boolean;
  employeeId?: string; documents?: Employee["employee_documents"];
  onDocumentsChange?: () => void;
}) {
  const activeShopName = activeShopId ? locations.find((l) => l.id === activeShopId)?.name ?? null : null;
  const salaryLabel = activeShopName ? `Base salary at ${activeShopName} (฿)` : "Base salary / month (฿)";
  const salaryHint = activeShopName ? `Updates salary for ${activeShopName} only` : undefined;
  const sectionStyle: React.CSSProperties = { borderBottom: "1px solid var(--line)", paddingBottom: 12 };
  const lastSectionStyle: React.CSSProperties = { paddingTop: "var(--s-2)" };

  return <form onSubmit={onSubmit} style={{ borderRadius: "var(--r-lg)", border: "1px solid var(--line)", background: "var(--surface)", padding: 16, display: "flex", flexDirection: "column", gap: 12 }}>
    <div style={sectionStyle}>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12 }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "var(--fg-3)" }}>First name
          <input autoFocus required value={form.first_name} onChange={(event) => onChange("first_name", event.target.value)} style={SIMPLE_INPUT} placeholder="First name" />
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "var(--fg-3)" }}>Nationality
          <select value={form.nationality} onChange={(event) => onChange("nationality", event.target.value)} style={{ ...SIMPLE_INPUT, cursor: "pointer" }}>
            {NATIONALITIES.map((nationality) => <option key={nationality} value={nationality}>{nationality || "Select nationality"}</option>)}
          </select>
        </label>
      </div>
    </div>

    <div style={sectionStyle}>
      <span className="eyebrow">Compensation</span>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginTop: "var(--s-2)" }}>
        <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "var(--fg-3)" }}>{salaryLabel}
          <input type="number" min="0" step="1" value={form.base_salary_monthly} onChange={(event) => onChange("base_salary_monthly", event.target.value)} style={SIMPLE_INPUT} placeholder="e.g. 15000" />
          {salaryHint && <span style={{ fontSize: 10, color: "var(--fg-4)" }}>{salaryHint}</span>}
        </label>
        <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "var(--fg-3)" }}>Service charge %
          <input type="number" min="0" step="0.1" value={form.service_charge_pct} onChange={(event) => onChange("service_charge_pct", event.target.value)} style={SIMPLE_INPUT} placeholder="Shop default" />
        </label>
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 18, marginTop: "var(--s-2)" }}>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--fg)", cursor: "pointer" }}>
          <input type="checkbox" checked={form.has_thai_bank_account} onChange={(event) => onChange("has_thai_bank_account", event.target.checked)} />
          Thai bank account
        </label>
        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--fg)", cursor: "pointer" }}>
          <input type="checkbox" checked={form.service_charge_eligible ?? true} onChange={(event) => onChange("service_charge_eligible", event.target.checked)} />
          Eligible for service charge
        </label>
      </div>
      {form.has_thai_bank_account && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(160px, 1fr))", gap: 12, marginTop: "var(--s-2)", padding: "var(--s-3)", border: "1px dashed var(--line)", borderRadius: "var(--r-md)", background: "var(--surface-2)" }}>
          <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "var(--fg-3)" }}>Bank name
            <select value={form.bank_name ?? ""} onChange={(e) => onChange("bank_name", e.target.value)} style={{ ...SIMPLE_INPUT, cursor: "pointer" }}>
              {THAI_BANKS.map((b) => <option key={b} value={b}>{b || "— Select bank —"}</option>)}
            </select>
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "var(--fg-3)" }}>Account number
            <BankAccountInput value={form.bank_account_number ?? ""} onChange={(v) => onChange("bank_account_number", v)} inputStyle={SIMPLE_INPUT} bankName={form.bank_name ?? ""} />
          </label>
          <label style={{ display: "flex", flexDirection: "column", gap: 5, fontSize: 12, color: "var(--fg-3)" }}>Holder name
            <input value={form.bank_account_name ?? ""} onChange={(e) => onChange("bank_account_name", e.target.value)} style={SIMPLE_INPUT} placeholder="As on bank book" />
          </label>
        </div>
      )}
    </div>

    {employeeId && (
      <div style={sectionStyle}>
        <EmployeeDocumentsSection
          employeeId={employeeId}
          documents={documents ?? []}
          onRefresh={onDocumentsChange ?? (() => {})}
        />
      </div>
    )}

    <div style={lastSectionStyle}>
      <span className="eyebrow">Shops {readOnlyShops && <span style={{ fontSize: 10, color: "var(--fg-4)", fontWeight: 400 }}>(read-only)</span>}</span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: "var(--s-2)" }}>
        {locations.map((location) => {
          const selected = locIds.has(location.id);
          const isPrimary = primaryLoc === location.id && selected;
          if (readOnlyShops) {
            if (!selected) return null;
            return <div key={location.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 10px", borderRadius: "var(--r-sm)", border: "1px solid var(--line)", background: "var(--bg)", fontSize: 12, color: "var(--fg-3)" }}>
              <span style={{ fontWeight: 500, color: isPrimary ? "var(--bronze)" : "var(--fg-3)" }}>{location.name}{isPrimary ? " ★ primary" : ""}</span>
              <span style={{ fontSize: 11, color: "var(--fg-4)" }}>{locationSalaries[location.id] ? `฿${Number(locationSalaries[location.id]).toLocaleString()}/mo` : ""}</span>
              <span style={{ fontSize: 11, color: (locationEligible[location.id] ?? true) ? "var(--good)" : "var(--bad)" }}>{(locationEligible[location.id] ?? true) ? "SC" : "no SC"}</span>
            </div>;
          }
          return <div key={location.id} style={{ display: "flex", alignItems: "center", gap: 6, padding: "4px 8px", borderRadius: "var(--r-sm)", border: `1px solid ${selected ? "var(--bronze)" : "var(--line)"}`, background: selected ? "var(--bronze-soft)" : "var(--bg)" }}>
            <button type="button" onClick={() => onToggleLoc(location.id)} aria-pressed={selected} style={{ padding: "3px 0", background: "transparent", border: "none", color: selected ? "var(--bronze)" : "var(--fg-3)", fontSize: 12, cursor: "pointer" }}>{location.name}</button>
            {selected && (
              <>
                <button type="button" onClick={(e) => { e.preventDefault(); if (!isPrimary) onSetPrimary(location.id); }} style={{ fontSize: 9, fontWeight: 700, borderRadius: "var(--r-sm)", padding: "2px 4px", background: isPrimary ? "var(--bronze)" : "transparent", color: isPrimary ? "#fff" : "var(--fg-4)", border: "none", cursor: "pointer" }} title={isPrimary ? "Primary location" : "Set as primary"}>{isPrimary ? "PRIMARY" : "set primary"}</button>
                <input type="number" min="0" step="1" value={locationSalaries[location.id] ?? ""} onChange={(e) => onSalaryChange(location.id, e.target.value)} placeholder="฿/mo" style={{ width: 84, height: 24, borderRadius: "var(--r-sm)", border: "1px solid var(--line-strong)", background: "var(--bg)", color: "var(--fg)", padding: "0 6px", fontSize: 11 }} />
                <label onClick={(e) => e.stopPropagation()} style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 11, cursor: "pointer", color: "var(--fg-3)" }}>
                  <input type="checkbox" checked={locationEligible[location.id] ?? true} onChange={(e) => onEligibleChange(location.id, e.target.checked)} />
                  SC
                </label>
              </>
            )}
          </div>;
        })}
      </div>
      {readOnlyShops && locIds.size === 0 && <p style={{ fontSize: 11, color: "var(--fg-4)", marginTop: 6 }}>No shop assigned.</p>}
    </div>

    <div style={{ display: "flex", gap: 8, paddingTop: "var(--s-3)", borderTop: "1px solid var(--line)" }}>
      <Button type="submit" size="sm" disabled={submitting}>{submitting ? "Saving…" : submitLabel}</Button>
      <Button type="button" size="sm" variant="secondary" onClick={onCancel} disabled={submitting}>Cancel</Button>
    </div>
  </form>;
}

function empToForm(emp: Employee): FormState {
  const bankName = (emp as unknown as { bank_name?: string | null }).bank_name ?? "";
  return {
    first_name: emp.first_name,
    last_name: emp.last_name,
    position: emp.position ?? "",
    nationality: emp.nationality ?? "",
    national_id: emp.national_id ?? "",
    work_permit_number: emp.work_permit_number ?? "",
    work_permit_expires_at: emp.work_permit_expires_at?.slice(0, 10) ?? "",
    email: emp.email ?? "",
    phone: emp.phone ?? "",
    notes: emp.notes ?? "",
    base_salary_monthly: emp.base_salary_monthly != null ? String(emp.base_salary_monthly) : "",
    has_thai_bank_account: emp.has_thai_bank_account ?? false,
    bank_name: bankName,
    bank_account_number: formatThaiBankAccount((emp as unknown as { bank_account_number?: string | null }).bank_account_number ?? "", bankName),
    bank_account_name: (emp as unknown as { bank_account_name?: string | null }).bank_account_name ?? "",
    credit_note: emp.credit_note ?? "",
    service_charge_pct: emp.service_charge_pct != null ? String(emp.service_charge_pct) : "",
    employment_start_date: emp.employment_start_date?.slice(0, 10) ?? "",
    employment_end_date: emp.employment_end_date?.slice(0, 10) ?? "",
    service_charge_eligible: emp.service_charge_eligible ?? true,
  };
}

export function EmployeesListClient({ locations }: Props) {
  const router = useRouter();
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAdd, setShowAdd] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [formLocIds, setFormLocIds] = useState<Set<string>>(new Set());
  const [formPrimaryLoc, setFormPrimaryLoc] = useState("");
  const [formSalaries, setFormSalaries] = useState<Record<string, string>>({});
  const [formEligible, setFormEligible] = useState<Record<string, boolean>>({});
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<FormState>(EMPTY_FORM);  const [editLocIds, setEditLocIds] = useState<Set<string>>(new Set());
  const [editPrimaryLoc, setEditPrimaryLoc] = useState("");
  const [editSalaries, setEditSalaries] = useState<Record<string, string>>({});
  const [editEligible, setEditEligible] = useState<Record<string, boolean>>({});
  // Expand (consultation) vs edit are two separate states: opening a row shows
  // the read-only panel, editing only starts via the Edit button.
  const [expandedId, setExpandedId] = useState<string | null>(null);
  // mountedId keeps the panel in the DOM during the close animation.
  const [mountedId, setMountedId] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const rowRefs = useRef(new Map<string, HTMLTableRowElement | null>());
  const collapseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<{ id: string; name: string; isArchived: boolean } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ id: string; name: string } | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>("first_name");
  const [sortDir, setSortDir] = useState<SortDir>("asc");
  const [shopFilter, setShopFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [view, setView] = useState<"list" | "matrix" | "top_level">("list");
  // Matrix sorting: "name" | "shop" | "missing" | <doc_type slug>.
  // Doc columns sort missing-first on first click (0 = missing, 1 = present).
  const [matrixSortKey, setMatrixSortKey] = useState<string>("name");
  const [matrixSortDir, setMatrixSortDir] = useState<SortDir>("asc");

  const shopFiltered = useMemo(() => {
    if (!shopFilter) return employees;
    return employees.filter((emp) => {
      const locIds = (emp.employee_locations ?? []).map((el) => el.location_id);
      return locIds.includes(shopFilter) || emp.location_id === shopFilter;
    });
  }, [employees, shopFilter]);

  const searchFiltered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return shopFiltered;
    return shopFiltered.filter((emp) => {
      const haystack = [
        emp.first_name, emp.last_name, emp.position ?? "", emp.nationality ?? "",
        emp.location_name ?? "", emp.email ?? "", emp.phone ?? "",
        ...(emp.employee_locations ?? []).map((el) => el.location_name),
      ].join(" ").toLowerCase();
      return haystack.includes(q);
    });
  }, [shopFiltered, searchQuery]);

  const sorted = useMemo(() => {
    const arr = [...searchFiltered];
    const dir = sortDir === "asc" ? 1 : -1;
    arr.sort((a, b) => {
      let cmp = 0;
      switch (sortKey) {
        case "first_name":
          cmp = (a.first_name ?? "").localeCompare(b.first_name ?? "");
          break;
        case "nationality":
          cmp = (a.nationality ?? "").localeCompare(b.nationality ?? "");
          break;
        case "shop":
          cmp = (primaryShopName(a) ?? "").localeCompare(primaryShopName(b) ?? "");
          break;
        case "salary":
          cmp = (primarySalary(a) ?? 0) - (primarySalary(b) ?? 0);
          break;
        case "thai_bank":
          cmp = Number(!!a.has_thai_bank_account) - Number(!!b.has_thai_bank_account);
          break;
        case "has_id":
          cmp = Number(!!(a.employee_documents && a.employee_documents.length > 0)) - Number(!!(b.employee_documents && b.employee_documents.length > 0));
          break;
        case "service_charge":
          cmp = (a.service_charge_pct ?? -1) - (b.service_charge_pct ?? -1);
          break;
      }
      return cmp * dir;
    });
    return arr;
  }, [searchFiltered, sortKey, sortDir]);

  // Document-type columns for the matrix view (builtins, then customs found
  // in the currently visible employees). Same source as the CSV export.
  const matrixTypes = useMemo(() => collectMatrixDocTypes(searchFiltered), [searchFiltered]);

  const matrixMissingCount = useCallback((emp: Employee): number => {
    const present = new Set((emp.employee_documents ?? []).map((d) => d.doc_type));
    return matrixTypes.filter((t) => !present.has(t)).length;
  }, [matrixTypes]);

  // Matrix rows: same shop/search filter as the list, with their own sorting
  // (independent from the list-view sort).
  const matrixRows = useMemo(() => {
    const arr = [...searchFiltered];
    const dir = matrixSortDir === "asc" ? 1 : -1;
    arr.sort((a, b) => {
      let cmp = 0;
      if (matrixSortKey === "name") {
        cmp = `${a.first_name} ${a.last_name ?? ""}`.trim().localeCompare(`${b.first_name} ${b.last_name ?? ""}`.trim());
      } else if (matrixSortKey === "shop") {
        cmp = (primaryShopName(a) ?? "").localeCompare(primaryShopName(b) ?? "");
      } else if (matrixSortKey === "missing") {
        cmp = matrixMissingCount(a) - matrixMissingCount(b);
      } else {
        const aHas = (a.employee_documents ?? []).some((d) => d.doc_type === matrixSortKey) ? 1 : 0;
        const bHas = (b.employee_documents ?? []).some((d) => d.doc_type === matrixSortKey) ? 1 : 0;
        cmp = aHas - bHas;
      }
      return cmp * dir;
    });
    return arr;
  }, [searchFiltered, matrixSortKey, matrixSortDir, matrixMissingCount]);

  function toggleMatrixSort(key: string) {
    if (matrixSortKey === key) {
      setMatrixSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setMatrixSortKey(key);
      // Most useful first: missing docs first on type columns, worst rows first on Missing.
      setMatrixSortDir(key === "missing" ? "desc" : "asc");
    }
  }

  function toggleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
  }

  const fetchEmployees = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/employees", { cache: "no-store" });
      if (!res.ok) { toast.error("Failed to load employees"); return; }
      const data: unknown = await res.json();
      if (Array.isArray(data)) setEmployees(data as Employee[]);
    } catch {
      toast.error("Failed to load employees");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void fetchEmployees(); }, [fetchEmployees]);

  useEffect(() => () => {
    if (collapseTimer.current) clearTimeout(collapseTimer.current);
  }, []);

  // Quiet refresh (no loading flash) used after document upload/rename/delete
  // so the expanded form stays open and the ID column checkmark updates.
  const refreshEmployeesQuiet = useCallback(async () => {
    try {
      const res = await fetch("/api/admin/employees", { cache: "no-store" });
      if (!res.ok) return;
      const data: unknown = await res.json();
      if (Array.isArray(data)) setEmployees(data as Employee[]);
    } catch {
      // silent — the document toast already reported success
    }
  }, []);

  function resetAddForm() {
    setForm(EMPTY_FORM);
    setFormLocIds(new Set());
    setFormPrimaryLoc("");
    setFormSalaries({});
    setFormEligible({});
    setShowAdd(false);
  }

  function expandEmployee(emp: Employee, opts?: { edit?: boolean }) {
    if (opts?.edit && emp.archived_at) return;
    if (collapseTimer.current) { clearTimeout(collapseTimer.current); collapseTimer.current = null; }
    const alreadyExpanded = expandedId === emp.id;
    setMountedId(emp.id);
    setExpandedId(emp.id);
    if (opts?.edit) startEdit(emp);
    else setEditingId(null);
    if (!alreadyExpanded || !panelOpen) {
      // Next frame so the browser paints the collapsed state first (enter animation)
      requestAnimationFrame(() => requestAnimationFrame(() => setPanelOpen(true)));
    }
    if (!alreadyExpanded && shouldAutoScrollOnExpand()) {
      const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      window.setTimeout(() => {
        rowRefs.current.get(emp.id)?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "start" });
      }, 60);
    }
  }

  function collapseEmployee() {
    setPanelOpen(false);
    setExpandedId(null);
    setEditingId(null);
    if (collapseTimer.current) clearTimeout(collapseTimer.current);
    // Unmount after the close animation finishes
    collapseTimer.current = setTimeout(() => { setMountedId(null); collapseTimer.current = null; }, 260);
  }

  function toggleEmployee(emp: Employee) {
    if (expandedId === emp.id) collapseEmployee();
    else expandEmployee(emp);
  }

  function startEdit(emp: Employee) {
    setEditingId(emp.id);
    const locIds = new Set((emp.employee_locations ?? []).map((el) => el.location_id));
    setEditLocIds(locIds);
    const primary = emp.employee_locations?.find((el) => el.is_primary)?.location_id ?? emp.location_id ?? "";
    setEditPrimaryLoc(primary);
    const salaries: Record<string, string> = {};
    const eligible: Record<string, boolean> = {};
    for (const el of emp.employee_locations ?? []) {
      if (el.base_salary_monthly != null) salaries[el.location_id] = String(el.base_salary_monthly);
      eligible[el.location_id] = el.service_charge_eligible ?? true;
    }
    setEditSalaries(salaries);
    setEditEligible(eligible);
    // Main fields (salary + SC) are contextual: show values for the currently filtered shop if any
    const base = empToForm(emp);
    if (shopFilter && locIds.has(shopFilter)) {
      base.base_salary_monthly = salaries[shopFilter] ?? (emp.base_salary_monthly != null ? String(emp.base_salary_monthly) : "");
      base.service_charge_eligible = eligible[shopFilter] ?? (emp.service_charge_eligible ?? true);
    } else if (primary && salaries[primary]) {
      base.base_salary_monthly = salaries[primary];
      base.service_charge_eligible = eligible[primary] ?? (emp.service_charge_eligible ?? true);
    } else if (primary && eligible[primary] !== undefined) {
      base.service_charge_eligible = eligible[primary];
    }
    setEditForm(base);
  }

  function toggleLoc(
    set: Set<string>,
    setter: (s: Set<string>) => void,
    primary: string,
    primarySetter: (s: string) => void,
    id: string,
  ) {
    const next = new Set(set);
    if (next.has(id)) {
      next.delete(id);
      setter(next);
      // Clear per-location salary/eligibility for the removed shop
      setFormSalaries((prev) => {
        if (!(id in prev)) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setEditSalaries((prev) => {
        if (!(id in prev)) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setFormEligible((prev) => {
        if (!(id in prev)) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      setEditEligible((prev) => {
        if (!(id in prev)) return prev;
        const copy = { ...prev };
        delete copy[id];
        return copy;
      });
      if (primary === id) {
        primarySetter(next.values().next().value ?? "");
      }
    } else {
      next.add(id);
      setter(next);
      if (!primary) primarySetter(id);
    }
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      // Main fields (salary + SC eligible) are contextual to the active shop filter:
      const effectiveSalaries: Record<string, string> = { ...formSalaries };
      const effectiveEligibleAdd: Record<string, boolean> = { ...formEligible };
      const targetAddId = shopFilter && formLocIds.has(shopFilter) ? shopFilter : formPrimaryLoc || Array.from(formLocIds)[0];
      if (targetAddId) {
        if (form.base_salary_monthly) effectiveSalaries[targetAddId] = form.base_salary_monthly;
        if (typeof form.service_charge_eligible === "boolean") effectiveEligibleAdd[targetAddId] = form.service_charge_eligible;
      }
      const res = await fetch("/api/admin/employees", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: form.first_name,
          last_name: "",
          nationality: form.nationality || undefined,
          base_salary_monthly: form.base_salary_monthly ? parseFloat(form.base_salary_monthly) : undefined,
          has_thai_bank_account: form.has_thai_bank_account,
          bank_name: form.bank_name || undefined,
          bank_account_number: form.bank_account_number || undefined,
          bank_account_name: form.bank_account_name || undefined,
          service_charge_pct: form.service_charge_pct ? parseFloat(form.service_charge_pct) : undefined,
          service_charge_eligible: form.service_charge_eligible,
          location_ids: Array.from(formLocIds),
          primary_location_id: formPrimaryLoc || undefined,
          location_salaries: effectiveSalaries,
          location_service_charge_eligible: effectiveEligibleAdd,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error((err as { error?: string }).error ?? "Failed to add employee");
        return;
      }
      resetAddForm();
      await fetchEmployees();
      router.refresh();
      toast.success("Employee added");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editingId) return;
    setSubmitting(true);
    try {
      const effectiveEditSalaries: Record<string, string> = { ...editSalaries };
      const effectiveEditEligible: Record<string, boolean> = { ...editEligible };
      const targetEditId = shopFilter && editLocIds.has(shopFilter) ? shopFilter : editPrimaryLoc || Array.from(editLocIds)[0];
      if (targetEditId) {
        effectiveEditSalaries[targetEditId] = editForm.base_salary_monthly ?? "";
        if (typeof editForm.service_charge_eligible === "boolean") effectiveEditEligible[targetEditId] = editForm.service_charge_eligible;
      }
      const res = await fetch(`/api/admin/employees/${editingId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          first_name: editForm.first_name,
          nationality: editForm.nationality || null,
          base_salary_monthly: editForm.base_salary_monthly ? parseFloat(editForm.base_salary_monthly) : null,
          has_thai_bank_account: editForm.has_thai_bank_account,
          bank_name: editForm.bank_name || null,
          bank_account_number: editForm.bank_account_number || null,
          bank_account_name: editForm.bank_account_name || null,
          service_charge_pct: editForm.service_charge_pct ? parseFloat(editForm.service_charge_pct) : null,
          service_charge_eligible: editForm.service_charge_eligible,
          location_ids: Array.from(editLocIds),
          primary_location_id: editPrimaryLoc || null,
          location_salaries: effectiveEditSalaries,
          location_service_charge_eligible: effectiveEditEligible,
        }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error((err as { error?: string }).error ?? "Failed to update employee");
        return;
      }
      setEditingId(null);
      await fetchEmployees();
      router.refresh();
      toast.success("Employee updated");
    } finally {
      setSubmitting(false);
    }
  }

  async function executeArchiveToggle() {
    if (!archiveTarget) return;
    setActionBusy(true);
    try {
      const res = await fetch(`/api/admin/employees/${archiveTarget.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          archived_at: archiveTarget.isArchived ? null : new Date().toISOString(),
          active: archiveTarget.isArchived,
        }),
      });
      if (!res.ok) { toast.error("Failed to update employee"); return; }
      setArchiveTarget(null);
      await fetchEmployees();
      router.refresh();
      toast.success(archiveTarget.isArchived ? "Employee unarchived" : "Employee archived");
    } finally {
      setActionBusy(false);
    }
  }

  async function executeDelete() {
    if (!deleteTarget) return;
    setActionBusy(true);
    try {
      const res = await fetch(`/api/admin/employees/${deleteTarget.id}`, { method: "DELETE" });
      if (!res.ok) { toast.error("Failed to delete employee"); return; }
      setDeleteTarget(null);
      await fetchEmployees();
      router.refresh();
      toast.success("Employee deleted");
    } finally {
      setActionBusy(false);
    }
  }

  // CSV matrix: one row per visible employee, one column per document type
  // ("✓" = present, empty = missing). Exports exactly what's on screen:
  // matrix order in Documents view, list order otherwise.
  function handleExportDocsCsv() {
    const list = view === "matrix" ? matrixRows : sorted;
    if (list.length === 0) {
      toast.error("Nothing to export");
      return;
    }
    const csv = buildEmployeeDocumentsCsv(list);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `employee-documents-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${list.length} employee${list.length > 1 ? "s" : ""}`);
  }

  // Vue Top level : les boss et les associés (hors employés) — header + client dédié,
  // sans la toolbar ni la table des employés.
  if (view === "top_level") {
    return (
      <div className="adm" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <header className="ui-module-header">
          <nav aria-label="Breadcrumb">
            <ol className="ui-breadcrumb">
              <li>
                <span aria-current="page">Employees</span>
                <span className="ui-breadcrumb-sep" aria-hidden> / </span>
              </li>
              <li>
                <span aria-current="page">Top level</span>
              </li>
            </ol>
          </nav>
          <div className="ui-module-header-row">
            <h1 className="ui-module-title">Employees</h1>
            <ControlledTabs
              value={view}
              onChange={(next) => setView(next as typeof view)}
              tabs={[
                { value: "list", label: "List" },
                { value: "matrix", label: "Documents" },
                { value: "top_level", label: "Top level" },
              ]}
              ariaLabel="Employees view"
              variant="segmented"
            />
          </div>
        </header>
        <TopLevelPeopleClient locations={locations} />
      </div>
    );
  }

  return (
    <div className="adm" style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <header className="ui-module-header">
        <nav aria-label="Breadcrumb">
          <ol className="ui-breadcrumb">
            <li>
              <span aria-current="page">Employees</span>
              <span className="ui-breadcrumb-sep" aria-hidden> / </span>
            </li>
            <li>
              <span aria-current="page">{view === "list" ? "List" : "Documents"}</span>
            </li>
          </ol>
        </nav>
        <div className="ui-module-header-row">
          <h1 className="ui-module-title">Employees</h1>
          <ControlledTabs
            value={view}
            onChange={(next) => setView(next as typeof view)}
            tabs={[
              { value: "list", label: "List" },
              { value: "matrix", label: "Documents" },
              { value: "top_level", label: "Top level" },
            ]}
            ariaLabel="Employees view"
            variant="segmented"
          />
        </div>
      </header>
      <div className="ui-toolbar">
        <div className="ui-filter-rows">
          <div className="ui-filter-row">
            <label className="ui-filter-label" htmlFor="emp-search">Search</label>
            <div className="ui-filter-control">
              <div style={{ position: "relative", display: "inline-flex", alignItems: "center", width: "100%", maxWidth: 240 }}>
                <SearchIcon size={14} style={{ position: "absolute", left: 9, color: "var(--fg-4)", pointerEvents: "none" }} />
                <input
                  id="emp-search"
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search employee…"
                  style={{
                    height: 32, paddingLeft: 28, paddingRight: searchQuery ? 28 : 10,
                    borderRadius: "var(--r-md)", border: "1px solid var(--line)",
                    background: "transparent", color: "var(--fg)", fontSize: 13,
                    width: "100%", outline: "none",
                  }}
                />
                {searchQuery && (
                  <button type="button" onClick={() => setSearchQuery("")} style={{ position: "absolute", right: 6, background: "transparent", border: "none", cursor: "pointer", color: "var(--fg-4)", display: "flex", padding: 2 }} aria-label="Clear search">
                    <XIcon size={14} />
                  </button>
                )}
              </div>
            </div>
          </div>
          <div className="ui-filter-row">
            <span className="ui-filter-label" id="emp-shop-label">Shop</span>
            <div className="ui-filter-control" role="group" aria-labelledby="emp-shop-label">
              <ShopSingleSelect
                options={locations}
                value={shopFilter ?? ""}
                onChange={(id) => setShopFilter(id === "" ? null : id)}
                allowAll
                compactMobile
              />
            </div>
          </div>
        </div>
        <div className="ui-toolbar-actions">
          <Button size="sm" variant="secondary" onClick={handleExportDocsCsv} title="Export the visible list as CSV (opens in Google Sheets)">
            <DownloadIcon className="size-4" />
            Export docs CSV
          </Button>
          <Button size="sm" onClick={() => {
            const next = !showAdd;
            setShowAdd(next);
            setEditingId(null);
            if (next && shopFilter) {
              setFormLocIds(new Set([shopFilter]));
              setFormPrimaryLoc(shopFilter);
            }
          }}>
            <PlusIcon className="size-4" />
            Add employee
          </Button>
        </div>
      </div>

      {showAdd && (
        <SimpleEmployeeForm
          form={form}
          locIds={formLocIds}
          primaryLoc={formPrimaryLoc}
          locations={locations}
          locationSalaries={formSalaries}
          locationEligible={formEligible}
          submitting={submitting}
          activeShopId={shopFilter}
          readOnlyShops={false}
          onChange={(key, val) => {
            setForm((prev) => {
              if (key === "bank_name") {
                return { ...prev, bank_name: val as string, bank_account_number: formatThaiBankAccount(prev.bank_account_number ?? "", val as string) };
              }
              return { ...prev, [key]: val };
            });
            if (key === "base_salary_monthly" && shopFilter && formLocIds.has(shopFilter)) {
              setFormSalaries((prev) => ({ ...prev, [shopFilter]: val as string }));
            }
            if (key === "service_charge_eligible" && shopFilter && formLocIds.has(shopFilter)) {
              setFormEligible((prev) => ({ ...prev, [shopFilter]: val as boolean }));
            }
          }}
          onToggleLoc={(id) => toggleLoc(formLocIds, setFormLocIds, formPrimaryLoc, setFormPrimaryLoc, id)}
          onSetPrimary={setFormPrimaryLoc}
          onSalaryChange={(id, val) => setFormSalaries((prev) => ({ ...prev, [id]: val }))}
          onEligibleChange={(id, val) => setFormEligible((prev) => ({ ...prev, [id]: val }))}
          onSubmit={(e) => void handleAdd(e)}
          onCancel={resetAddForm}
          submitLabel="Create employee"
        />
      )}

      {loading ? (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "center", padding: "48px 0", fontSize: 13, color: "var(--fg-4)", gap: 8 }}>
          <Loader2Icon className="size-4 animate-spin" />
          Loading…
        </div>
      ) : view === "matrix" ? (
        <DocumentsMatrix
          employees={matrixRows}
          types={matrixTypes}
          searchQuery={searchQuery}
          hasEmployees={employees.length > 0}
          hasShopFiltered={shopFiltered.length > 0}
          sortKey={matrixSortKey}
          sortDir={matrixSortDir}
          onSort={toggleMatrixSort}
        />
      ) : (
        <div style={{ borderRadius: "var(--r-lg)", border: "1px solid var(--line)", overflow: "hidden" }}>
          <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse" }}>
            <thead style={{ background: "transparent" }}>
              <tr>
                {COLUMNS.map((col) => (
                  <th key={col.label || "__actions__"} className="eyebrow" style={{ padding: "10px 16px", textAlign: "left", color: "var(--fg-4)" }}>
                    {col.key ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(col.key!)}
                        style={SORT_HEADER_STYLE}
                        title={`Sort by ${col.label}`}
                      >
                        {col.label}
                        {sortKey === col.key ? (
                          sortDir === "asc"
                            ? <ArrowUpIcon className="size-3" />
                            : <ArrowDownIcon className="size-3" />
                        ) : (
                          <ArrowUpDownIcon className="size-3" style={{ opacity: 0.4 }} />
                        )}
                      </button>
                    ) : col.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {sorted.map((emp) => {
                const isExpanded = expandedId === emp.id;
                const isMounted = mountedId === emp.id;
                const isEditing = editingId === emp.id;
                return (
                  <React.Fragment key={emp.id}>
                    <EmployeeRow
                      emp={emp}
                      open={isExpanded}
                      editing={isEditing}
                      rowRef={(el) => { rowRefs.current.set(emp.id, el); }}
                      onToggle={() => toggleEmployee(emp)}
                      onEdit={() => { if (!emp.archived_at) expandEmployee(emp, { edit: true }); }}
                      onArchive={() => setArchiveTarget({ id: emp.id, name: emp.first_name, isArchived: !!emp.archived_at })}
                      onDelete={() => setDeleteTarget({ id: emp.id, name: emp.first_name })}
                    />
                    {isMounted && (
                      <tr>
                        <td colSpan={8} style={{ padding: 0, border: 0 }}>
                          <div className="emp-accordion" data-open={isExpanded && panelOpen ? "true" : "false"}>
                            <div className="emp-accordion-inner">
                              <div style={{ padding: "0 16px 12px", background: "var(--accent-soft)" }}>
                                {isEditing ? (
                                  <SimpleEmployeeForm
                                  form={editForm}
                                  locIds={editLocIds}
                                  primaryLoc={editPrimaryLoc}
                                  locations={locations}
                                  locationSalaries={editSalaries}
                                  locationEligible={editEligible}
                                  submitting={submitting}
                                  activeShopId={shopFilter}
                                  readOnlyShops={false}
                                  employeeId={emp.id}
                                  documents={emp.employee_documents}
                                  onDocumentsChange={() => void refreshEmployeesQuiet()}
                                  onChange={(key, val) => {
                                    setEditForm((prev) => {
                                      if (key === "bank_name") {
                                        return { ...prev, bank_name: val as string, bank_account_number: formatThaiBankAccount(prev.bank_account_number ?? "", val as string) };
                                      }
                                      return { ...prev, [key]: val };
                                    });
                                    if (key === "base_salary_monthly") {
                                      const target = shopFilter && editLocIds.has(shopFilter) ? shopFilter : editPrimaryLoc;
                                      if (target) setEditSalaries((prev) => ({ ...prev, [target]: val as string }));
                                    }
                                    if (key === "service_charge_eligible") {
                                      const target = shopFilter && editLocIds.has(shopFilter) ? shopFilter : editPrimaryLoc;
                                      if (target) setEditEligible((prev) => ({ ...prev, [target]: val as boolean }));
                                    }
                                  }}
                                  onToggleLoc={(id) => toggleLoc(editLocIds, setEditLocIds, editPrimaryLoc, setEditPrimaryLoc, id)}
                                  onSetPrimary={setEditPrimaryLoc}
                                  onSalaryChange={(id, val) => setEditSalaries((prev) => ({ ...prev, [id]: val }))}
                                  onEligibleChange={(id, val) => setEditEligible((prev) => ({ ...prev, [id]: val }))}
                                  onSubmit={(e) => void handleEdit(e)}
                                  onCancel={() => setEditingId(null)}
                                  submitLabel="Save"
                                  />
                                ) : (
                                  <EmployeeViewPanel
                                    emp={emp}
                                    shopFilter={shopFilter}
                                    onEdit={() => startEdit(emp)}
                                    onCollapse={collapseEmployee}
                                    onDocumentsChange={() => void refreshEmployeesQuiet()}
                                  />
                                )}
                              </div>
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
          {employees.length === 0 && (
            <div style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>No employees yet.</div>
          )}
          {employees.length > 0 && shopFiltered.length === 0 && (
            <div style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>No employees at this shop.</div>
          )}
          {employees.length > 0 && shopFiltered.length > 0 && sorted.length === 0 && (
            <div style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>No employees match “{searchQuery}”.</div>
          )}
        </div>
      )}

      {archiveTarget && (
        <div style={MODAL_BACKDROP} onClick={(e) => { if (e.target === e.currentTarget) setArchiveTarget(null); }}>
          <div style={MODAL_PANEL}>
            <h2 style={{ fontSize: 15, fontWeight: 600, color: "var(--fg)", marginBottom: 6 }}>
              {archiveTarget.isArchived ? "Unarchive" : "Archive"} employee
            </h2>
            <p style={{ fontSize: 13, color: "var(--fg-3)", marginBottom: 20 }}>
              {archiveTarget.isArchived
                ? <>Restore <strong style={{ color: "var(--fg)" }}>{archiveTarget.name}</strong> to active status?</>
                : <>Archive <strong style={{ color: "var(--fg)" }}>{archiveTarget.name}</strong>? They will be hidden from scheduling but their record will be kept.</>
              }
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button variant="secondary" size="sm" onClick={() => setArchiveTarget(null)} disabled={actionBusy}>Cancel</Button>
              <Button size="sm" onClick={() => void executeArchiveToggle()} disabled={actionBusy}>
                {actionBusy ? "Saving…" : archiveTarget.isArchived ? "Unarchive" : "Archive"}
              </Button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div style={MODAL_BACKDROP} onClick={(e) => { if (e.target === e.currentTarget) setDeleteTarget(null); }}>
          <div style={MODAL_PANEL}>
            <h2 style={{ fontSize: 15, fontWeight: 600, color: "var(--fg)", marginBottom: 6 }}>Delete employee</h2>
            <p style={{ fontSize: 13, color: "var(--fg-3)", marginBottom: 20 }}>
              Permanently delete <strong style={{ color: "var(--fg)" }}>{deleteTarget.name}</strong>? This cannot be undone.
            </p>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <Button variant="secondary" size="sm" onClick={() => setDeleteTarget(null)} disabled={actionBusy}>Cancel</Button>
              <Button variant="danger" size="sm" onClick={() => void executeDelete()} disabled={actionBusy}>
                {actionBusy ? "Deleting…" : "Delete"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Ultra-simple overview: one row per employee, one column per document type.
// Green check = present, red-tinted cell = missing. Same data as the CSV export.
function DocumentsMatrix({ employees, types, searchQuery, hasEmployees, hasShopFiltered, sortKey, sortDir, onSort }: {
  employees: Employee[];
  types: string[];
  searchQuery: string;
  hasEmployees: boolean;
  hasShopFiltered: boolean;
  sortKey: string;
  sortDir: SortDir;
  onSort: (key: string) => void;
}) {
  function SortButton({ columnKey, label, centered }: { columnKey: string; label: string; centered?: boolean }) {
    const active = sortKey === columnKey;
    return (
      <button
        type="button"
        onClick={() => onSort(columnKey)}
        style={{ ...SORT_HEADER_STYLE, ...(centered ? { margin: "0 auto" } : {}) }}
        title={`Sort by ${label}`}
      >
        {label}
        {active ? (
          sortDir === "asc"
            ? <ArrowUpIcon className="size-3" />
            : <ArrowDownIcon className="size-3" />
        ) : (
          <ArrowUpDownIcon className="size-3" style={{ opacity: 0.4 }} />
        )}
      </button>
    );
  }

  return (
    <div style={{ borderRadius: "var(--r-lg)", border: "1px solid var(--line)", overflowX: "auto" }}>
      <table style={{ width: "100%", fontSize: 13, borderCollapse: "collapse", minWidth: Math.max(480, 240 + types.length * 92) }}>
        <thead>
          <tr>
            <th className="eyebrow" style={{ padding: "10px 16px", textAlign: "left", color: "var(--fg-4)" }}>
              <SortButton columnKey="name" label="Name" />
            </th>
            <th className="eyebrow" style={{ padding: "10px 16px", textAlign: "left", color: "var(--fg-4)" }}>
              <SortButton columnKey="shop" label="Shop" />
            </th>
            {types.map((t) => (
              <th key={t} className="eyebrow" style={{ padding: "10px 8px", textAlign: "center", color: "var(--fg-4)", minWidth: 84 }}>
                <SortButton columnKey={t} label={getDocTypeLabel(t)} centered />
              </th>
            ))}
            <th className="eyebrow" style={{ padding: "10px 16px", textAlign: "center", color: "var(--fg-4)" }} title="Number of missing document types">
              <SortButton columnKey="missing" label="Missing" centered />
            </th>
          </tr>
        </thead>
        <tbody>
          {employees.map((emp) => {
            const present = new Set((emp.employee_documents ?? []).map((d) => d.doc_type));
            const missing = types.filter((t) => !present.has(t)).length;
            const fullName = `${emp.first_name} ${emp.last_name ?? ""}`.trim();
            return (
              <tr key={emp.id} style={{ borderTop: "1px solid var(--line)", opacity: emp.archived_at ? 0.6 : 1 }}>
                <td style={{ padding: "10px 16px", fontWeight: 500, color: "var(--fg)", whiteSpace: "nowrap" }}>
                  {fullName}
                  {emp.archived_at && (
                    <Pill tone="neutral" size="sm" style={{ marginLeft: 8 }}>Archived</Pill>
                  )}
                </td>
                <td style={{ padding: "10px 16px", fontSize: 12, color: "var(--fg-3)", whiteSpace: "nowrap" }}>
                  {primaryShopName(emp) ?? <span style={{ color: "var(--fg-4)" }}>—</span>}
                </td>
                {types.map((t) => {
                  const ok = present.has(t);
                  return (
                    <td
                      key={t}
                      title={ok ? `${getDocTypeLabel(t)}: present` : `${getDocTypeLabel(t)}: missing`}
                      style={{ padding: 8, textAlign: "center", background: ok ? "transparent" : "var(--bad-soft)" }}
                    >
                      {ok ? (
                        <CheckIcon className="size-4" style={{ color: "var(--good)", margin: "0 auto" }} />
                      ) : (
                        <span style={{ color: "var(--bad)", fontSize: 12 }}>—</span>
                      )}
                    </td>
                  );
                })}
                <td style={{ padding: "10px 16px", textAlign: "center", fontWeight: 600, color: missing === 0 ? "var(--good)" : "var(--bad)" }}>
                  {missing === 0 ? (
                    <CheckIcon className="size-4" style={{ margin: "0 auto" }} />
                  ) : (
                    missing
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!hasEmployees && (
        <div style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>No employees yet.</div>
      )}
      {hasEmployees && !hasShopFiltered && (
        <div style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>No employees at this shop.</div>
      )}
      {hasEmployees && hasShopFiltered && employees.length === 0 && (
        <div style={{ padding: "32px 16px", textAlign: "center", fontSize: 13, color: "var(--fg-4)" }}>No employees match “{searchQuery}”.</div>
      )}
    </div>
  );
}

function EmployeeCells({ emp, onEdit, onArchive, onDelete, open, editing }: {
  emp: Employee;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
  open?: boolean;
  editing?: boolean;
}) {
  const isArchived = !!emp.archived_at;

  return (
    <>
      <td style={{ padding: "10px 16px", fontWeight: 500, color: "var(--fg)" }}>
        <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <ChevronDownIcon size={14} style={{ color: "var(--fg-4)", flexShrink: 0, transition: "transform 200ms var(--ease)", transform: open ? "rotate(180deg)" : "none" }} />
          {emp.first_name}
        </span>
        {isArchived && (
          <Pill tone="neutral" size="sm" style={{ marginLeft: 8 }}>Archived</Pill>
        )}
        {open && !editing && (
          <Pill tone="neutral" size="sm" style={{ marginLeft: 8 }}>Viewing</Pill>
        )}
        {editing && (
          <Pill tone="bronze" size="sm" style={{ marginLeft: 8 }}>Editing</Pill>
        )}
      </td>
      <td style={{ padding: "10px 16px", fontSize: 12, color: "var(--fg-3)" }}>
        {emp.nationality || <span style={{ color: "var(--fg-4)" }}>—</span>}
      </td>
      <td style={{ padding: "10px 16px", fontSize: 12, color: "var(--fg-3)" }}>
        {(emp.employee_locations && emp.employee_locations.length > 0)
          ? emp.employee_locations.map((el) => (
              <span key={el.location_id} style={{ marginRight: 4 }}>
                {el.location_name}{el.is_primary ? " ★" : ""}
              </span>
            ))
          : (emp.location_name ?? <span style={{ color: "var(--fg-4)" }}>—</span>)
        }
      </td>
      <td className="mono tabular-nums" style={{ padding: "10px 16px", fontSize: 12, color: "var(--fg-3)", whiteSpace: "nowrap" }}>
        {(() => {
          const perLoc = (emp.employee_locations ?? []).filter((el) => el.base_salary_monthly != null);
          if (perLoc.length > 1) {
            return perLoc.map((el) => (
              <span key={el.location_id} style={{ display: "block" }}>
                {el.location_name}: ฿{el.base_salary_monthly!.toLocaleString()}
              </span>
            ));
          }
          const s = perLoc[0]?.base_salary_monthly ?? emp.base_salary_monthly;
          return s != null ? `฿${s.toLocaleString()}/mo` : <span style={{ color: "var(--fg-4)" }}>—</span>;
        })()}
      </td>
      <td style={{ padding: "10px 16px", fontSize: 12, color: "var(--fg-3)" }}>
        {emp.has_thai_bank_account ? (
          <span>
            Yes
            {((emp as unknown as { bank_name?: string | null }).bank_name || (emp as unknown as { bank_account_number?: string | null }).bank_account_number) && (
              <span style={{ display: "block", fontSize: 10, color: "var(--fg-4)" }}>
                {((emp as unknown as { bank_name?: string | null }).bank_name ?? "").trim()}
                {(emp as unknown as { bank_name?: string | null }).bank_name && (emp as unknown as { bank_account_number?: string | null }).bank_account_number ? " · " : ""}
              </span>
            )}
            {((emp as unknown as { bank_account_number?: string | null }).bank_account_number) && (
              <span style={{ display: "block", fontSize: 11 }}>
                <BankAccountDisplay value={(emp as unknown as { bank_account_number?: string | null }).bank_account_number} bankName={(emp as unknown as { bank_name?: string | null }).bank_name} />
              </span>
            )}
            {((emp as unknown as { bank_account_name?: string | null }).bank_account_name) && (
              <span style={{ display: "block", fontSize: 10, color: "var(--fg-4)" }}>{(emp as unknown as { bank_account_name?: string | null }).bank_account_name}</span>
            )}
          </span>
        ) : "No"}
      </td>
      <td style={{ padding: "10px 16px", textAlign: "center" }}>
        {(emp.employee_documents && emp.employee_documents.length > 0) ? (
          <CheckIcon className="size-4" style={{ color: "var(--good)", margin: "0 auto" }} />
        ) : (
          <span style={{ color: "var(--fg-4)" }}>—</span>
        )}
      </td>
      <td style={{ padding: "10px 16px", fontSize: 12, color: "var(--fg-3)", whiteSpace: "nowrap" }}>
        {(() => {
          const pctLabel = emp.service_charge_pct != null ? `${emp.service_charge_pct}%` : "Shop default";
          if (emp.employee_locations && emp.employee_locations.length > 0) {
            const anyEligible = emp.employee_locations.some((el) => el.service_charge_eligible !== false);
            const allEligible = emp.employee_locations.every((el) => el.service_charge_eligible !== false);
            if (!anyEligible) return "Not eligible";
            if (!allEligible) {
              return (
                <span>
                  {pctLabel}
                  <span style={{ display: "block", fontSize: 10, color: "var(--fg-4)" }}>
                    {emp.employee_locations.filter((el) => el.service_charge_eligible === false).map((el) => `${el.location_name}: off`).join(", ")}
                  </span>
                </span>
              );
            }
          } else if (emp.service_charge_eligible === false) return "Not eligible";
          return pctLabel;
        })()}
      </td>
      <td style={{ padding: "10px 16px", textAlign: "right" }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 4 }}>
          <Button size="sm" variant="ghost" onClick={onEdit} title="Edit">
            <PencilIcon className="size-3.5" />
          </Button>
          <Button size="sm" variant="ghost" title={isArchived ? "Unarchive" : "Archive"} onClick={onArchive}>
            {isArchived ? <ArchiveRestoreIcon className="size-3.5" /> : <ArchiveIcon className="size-3.5" />}
          </Button>
          <Button size="sm" variant="ghost" title="Delete permanently" onClick={onDelete} style={{ color: "var(--bad)" }}>
            <Trash2Icon className="size-3.5" />
          </Button>
        </div>
      </td>
    </>
  );
}

function EmployeeRow({ emp, open, editing, rowRef, onToggle, onEdit, onArchive, onDelete }: {
  emp: Employee;
  open: boolean;
  editing: boolean;
  rowRef: (el: HTMLTableRowElement | null) => void;
  onToggle: () => void;
  onEdit: () => void;
  onArchive: () => void;
  onDelete: () => void;
}) {
  const [hovered, setHovered] = useState(false);
  const isArchived = !!emp.archived_at;

  return (
    <tr
      ref={rowRef}
      style={{
        background: open ? "var(--accent-soft)" : hovered ? "var(--row-hover)" : "transparent",
        opacity: isArchived && !open ? 0.6 : 1,
        borderTop: "1px solid var(--line)",
        cursor: "pointer",
        transition: "background 150ms",
        scrollMarginTop: "calc(var(--topbar-h) + 12px)",
      }}
      onClick={onToggle}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      title={open ? "Click to collapse" : "Click to view"}
    >
      <EmployeeCells emp={emp} open={open} editing={editing} onEdit={onEdit} onArchive={onArchive} onDelete={onDelete} />
    </tr>
  );
}