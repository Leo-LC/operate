"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  PlusIcon,
  PencilIcon,
  Trash2Icon,
  MapPinIcon,
  PhoneIcon,
  ReceiptIcon,
  GlobeIcon,
  FileTextIcon,
  UsersIcon,
  BuildingIcon,
  CheckIcon,
  XIcon,
  LinkIcon,
} from "lucide-react";
import type { AdminLocation } from "@/modules/admin/types";
import {
  SHOP_COLOR_PRESETS,
  shopColorKeyForOption,
  shopColorStyle,
  shopColorVar,
  type ShopColorKey,
} from "@/lib/shop-colors";

interface StaffMember {
  id: string;
  first_name: string;
  last_name: string;
  position: string | null;
  location_id: string | null;
  active: boolean;
}

interface LoyverseApiAccount {
  key: string;
  label: string;
  source: "db" | "env";
  is_active: boolean;
  masked: string | null;
}

interface LocationsClientProps {
  initialLocations: AdminLocation[];
  employees: StaffMember[];
}

function slugify(name: string) {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

const EMPTY_FORM = {
  name: "",
  slug: "",
  external_id: "",
  address_en: "",
  address_th: "",
  phone: "",
  vat_number: "",
  google_maps_url: "",
  google_sheet_id: "",
  loyverse_store_id: "",
  loyverse_account_key: "",
  notes: "",
  default_service_charge_pct: "1",
  color: "",
};

type FormState = typeof EMPTY_FORM;

function InfoRow({
  icon: Icon,
  label,
  value,
  multiline = false,
}: {
  icon: React.ElementType;
  label: string;
  value: string | null | undefined;
  multiline?: boolean;
}) {
  if (!value) return null;
  return (
    <div style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
      <Icon style={{ width: 16, height: 16, color: "var(--fg-4)", marginTop: 2, flexShrink: 0 }} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <p style={{ fontSize: 11, color: "var(--fg-4)", marginBottom: 2 }}>{label}</p>
        <p style={{ fontSize: 13, color: "var(--fg)", whiteSpace: multiline ? "pre-wrap" : undefined, wordBreak: "break-word" }}>{value}</p>
      </div>
    </div>
  );
}

function SectionTitle({ children, first = false }: { children: React.ReactNode; first?: boolean }) {
  return (
    <p
      className="eyebrow"
      style={
        first
          ? { color: "var(--fg-4)" }
          : { color: "var(--fg-4)", borderTop: "1px solid var(--line)", paddingTop: 12 }
      }
    >
      {children}
    </p>
  );
}

const FIELD_INPUT: React.CSSProperties = {
  width: "100%",
  height: 32,
  borderRadius: "var(--r-sm)",
  border: "1px solid var(--line-strong)",
  background: "var(--bg)",
  color: "var(--fg)",
  padding: "0 10px",
  fontSize: 13,
  outline: "none",
  boxSizing: "border-box",
};

function FormField({
  label,
  name,
  value,
  onChange,
  placeholder,
  multiline = false,
  required = false,
  listOptions,
  hint,
}: {
  label: string;
  name: string;
  value: string;
  onChange: (val: string) => void;
  placeholder?: string;
  multiline?: boolean;
  required?: boolean;
  listOptions?: string[];
  hint?: string;
}) {
  const listId = listOptions ? `${name}-suggestions` : undefined;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <label className="eyebrow" style={{ color: "var(--fg-3)" }}>
        {label}
        {required && <span style={{ color: "var(--bad)", marginLeft: 2 }}>*</span>}
      </label>
      {multiline ? (
        <textarea
          name={name}
          style={{ ...FIELD_INPUT, height: "auto", padding: "6px 10px", resize: "none" }}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          rows={3}
        />
      ) : (
        <input
          name={name}
          style={FIELD_INPUT}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          required={required}
          list={listId}
        />
      )}
      {listId && (
        <datalist id={listId}>
          {listOptions!.map((opt) => (
            <option key={opt} value={opt} />
          ))}
        </datalist>
      )}
      {hint && <p style={{ fontSize: 11, color: "var(--fg-4)" }}>{hint}</p>}
    </div>
  );
}

function LocationListItem({ loc, active, onClick }: { loc: AdminLocation; active: boolean; onClick: () => void }) {
  const [hovered, setHovered] = useState(false);
  const colorKey = shopColorKeyForOption(loc.name, loc.slug, loc.color);
  return (
    <li style={{ borderBottom: "1px solid var(--line)" }}>
      <button
        style={{
          width: "100%",
          textAlign: "left",
          padding: "10px 12px",
          fontSize: 13,
          fontWeight: active ? 500 : 400,
          color: active ? "var(--bronze)" : hovered ? "var(--fg)" : "var(--fg-3)",
          background: active ? "var(--bronze-soft)" : hovered ? "var(--row-hover)" : "transparent",
          border: "none",
          cursor: "pointer",
          transition: "background 150ms, color 150ms",
        }}
        onClick={onClick}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
        <span style={{ display: "inline-flex", alignItems: "center", gap: 7 }}>
          {colorKey && (
            <span
              className="shop-dot"
              style={{ ...shopColorStyle(colorKey), boxShadow: "inset 0 0 0 1px rgba(0,0,0,0.08)" }}
              aria-hidden="true"
            />
          )}
          {loc.name}
        </span>
        {!loc.is_active && (
          <span style={{ marginLeft: 6, fontSize: 11, color: "var(--fg-4)" }}>(opening soon)</span>
        )}
      </button>
    </li>
  );
}

/**
 * Preset swatch row (src/lib/shop-colors.ts). "" = auto: the shop keeps its
 * canonical pigment resolved from its name. Clicking the active swatch
 * resets to auto — no free color picker, so the palette stays calibrated.
 */
function ShopColorPicker({
  value,
  autoKey,
  onChange,
}: {
  value: string;
  autoKey: ShopColorKey | null;
  onChange: (val: string) => void;
}) {
  const autoLabel = SHOP_COLOR_PRESETS.find((p) => p.key === autoKey)?.label;
  const swatchStyle = (selected: boolean): React.CSSProperties => ({
    width: 22,
    height: 22,
    flexShrink: 0,
    borderRadius: 999,
    border: "1px solid var(--line-strong)",
    cursor: "pointer",
    padding: 0,
    outline: selected ? "2px solid var(--fg-2)" : "none",
    outlineOffset: 2,
  });
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <label className="eyebrow" style={{ color: "var(--fg-3)" }}>Color</label>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
        <button
          type="button"
          title={autoLabel ? `Auto — ${autoLabel} (canonical color for this shop)` : "Auto — canonical color for this shop"}
          aria-pressed={value === ""}
          onClick={() => onChange("")}
          style={{
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
            height: 22,
            padding: "0 9px",
            borderRadius: 999,
            border: "1px solid var(--line-strong)",
            background: "transparent",
            color: "var(--fg-3)",
            fontSize: 11,
            fontWeight: 500,
            cursor: "pointer",
            outline: value === "" ? "2px solid var(--fg-2)" : "none",
            outlineOffset: 2,
          }}
        >
          {autoKey && (
            <span className="shop-dot" style={shopColorStyle(autoKey) ?? undefined} aria-hidden="true" />
          )}
          Auto
        </button>
        {SHOP_COLOR_PRESETS.map((preset) => {
          const selected = value === preset.key;
          return (
            <button
              key={preset.key}
              type="button"
              title={preset.label}
              aria-label={`Color: ${preset.label}`}
              aria-pressed={selected}
              onClick={() => onChange(selected ? "" : preset.key)}
              style={{ ...swatchStyle(selected), background: shopColorVar(preset.key) }}
            />
          );
        })}
      </div>
      <p style={{ fontSize: 11, color: "var(--fg-4)" }}>
        Subtle cue shown next to the shop name (filters, tables).{" "}
        {autoKey ? `Auto = ${autoLabel} for this shop.` : "Auto = canonical color derived from the shop name."}
      </p>
    </div>
  );
}

export function LocationsClient({ initialLocations, employees }: LocationsClientProps) {
  const router = useRouter();
  const [locations, setLocations] = useState(initialLocations);
  const [selectedId, setSelectedId] = useState<string | null>(
    initialLocations[0]?.id ?? null
  );
  const [isAdding, setIsAdding] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [openingId, setOpeningId] = useState<string | null>(null);

  const selected = locations.find((l) => l.id === selectedId) ?? null;
  const locationStaff = employees.filter((e) => e.location_id === selectedId);
  const [apiAccounts, setApiAccounts] = useState<LoyverseApiAccount[]>([]);

  React.useEffect(() => {
    fetch("/api/loyverse/accounts", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.accounts) setApiAccounts(j.accounts as LoyverseApiAccount[]);
      })
      .catch(() => {});
  }, []);

  const accountKeys = React.useMemo(() => apiAccounts.map((a) => a.key), [apiAccounts]);
  const accountByKey = React.useMemo(() => new Map(apiAccounts.map((a) => [a.key, a])), [apiAccounts]);

  function setField(key: keyof FormState, val: string) {
    setForm((prev) => {
      const next = { ...prev, [key]: val };
      if (key === "name") next.slug = slugify(val);
      return next;
    });
  }

  function openAdd() {
    setForm(EMPTY_FORM);
    setIsAdding(true);
    setIsEditing(false);
    setSelectedId(null);
  }

  function openEdit(loc: AdminLocation) {
    setForm({
      name: loc.name,
      slug: loc.slug,
      external_id: loc.external_id ?? "",
      address_en: loc.address_en ?? "",
      address_th: loc.address_th ?? "",
      phone: loc.phone ?? "",
      vat_number: loc.vat_number ?? "",
      google_maps_url: loc.google_maps_url ?? "",
      google_sheet_id: loc.google_sheet_id ?? "",
      loyverse_store_id: loc.loyverse_store_id ?? "",
      loyverse_account_key: loc.loyverse_account_key ?? "",
      notes: loc.notes ?? "",
      default_service_charge_pct: loc.default_service_charge_pct != null ? String(loc.default_service_charge_pct) : "1",
      color: loc.color ?? "",
    });
    setIsEditing(true);
    setIsAdding(false);
  }

  async function handleAdd(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim() || !form.slug.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch("/api/admin/locations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          slug: form.slug.trim(),
          external_id: form.external_id.trim() || null,
          address_en: form.address_en.trim() || null,
          address_th: form.address_th.trim() || null,
          phone: form.phone.trim() || null,
          vat_number: form.vat_number.trim() || null,
          google_maps_url: form.google_maps_url.trim() || null,
          google_sheet_id: form.google_sheet_id.trim() || null,
          loyverse_store_id: form.loyverse_store_id.trim() || null,
          loyverse_account_key: form.loyverse_account_key.trim() || null,
          notes: form.notes.trim() || null,
          default_service_charge_pct: form.default_service_charge_pct ? parseFloat(form.default_service_charge_pct) : 1,
          color: form.color || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? "Failed to create location");
      }
      const created: AdminLocation = await res.json();
      setLocations((prev) =>
        [...prev, created].sort((a, b) => a.name.localeCompare(b.name))
      );
      setSelectedId(created.id);
      setIsAdding(false);
      toast.success(`Location "${created.name}" created`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!selected || !form.name.trim()) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/admin/locations/${selected.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: form.name.trim(),
          external_id: form.external_id.trim() || null,
          address_en: form.address_en.trim() || null,
          address_th: form.address_th.trim() || null,
          phone: form.phone.trim() || null,
          vat_number: form.vat_number.trim() || null,
          google_maps_url: form.google_maps_url.trim() || null,
          google_sheet_id: form.google_sheet_id.trim() || null,
          loyverse_store_id: form.loyverse_store_id.trim() || null,
          loyverse_account_key: form.loyverse_account_key.trim() || null,
          notes: form.notes.trim() || null,
          default_service_charge_pct: form.default_service_charge_pct ? parseFloat(form.default_service_charge_pct) : 1,
          color: form.color || null,
        }),
      });
      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error ?? "Failed to update");
      }
      const updated: AdminLocation = await res.json();
      setLocations((prev) =>
        prev
          .map((l) => (l.id === updated.id ? updated : l))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      setIsEditing(false);
      toast.success("Location updated");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(loc: AdminLocation) {
    if (!confirm(`Delete "${loc.name}"? This cannot be undone.`)) return;
    setDeletingId(loc.id);
    try {
      const res = await fetch(`/api/admin/locations/${loc.id}`, {
        method: "DELETE",
      });
      if (!res.ok && res.status !== 204) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "Failed to delete");
      }
      const remaining = locations.filter((l) => l.id !== loc.id);
      setLocations(remaining);
      setSelectedId(remaining[0]?.id ?? null);
      setIsEditing(false);
      toast.success(`Location "${loc.name}" deleted`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setDeletingId(null);
    }
  }

  async function handleOpen(loc: AdminLocation) {
    setOpeningId(loc.id);
    try {
      const res = await fetch(`/api/admin/locations/${loc.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_active: true }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error ?? "Failed to open location");
      }
      const updated: AdminLocation = await res.json();
      setLocations((prev) =>
        prev
          .map((l) => (l.id === updated.id ? updated : l))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      toast.success(`"${updated.name}" is now live`);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Error");
    } finally {
      setOpeningId(null);
    }
  }

  const sortedLocations = React.useMemo(() => [...locations].sort((a, b) => a.name.localeCompare(b.name)), [locations]);

  const formPanel = (
    <form
      onSubmit={isAdding ? handleAdd : handleSaveEdit}
      style={{ display: "flex", flexDirection: "column", gap: 16, height: "100%" }}
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingBottom: 12, borderBottom: "1px solid var(--line)" }}>
        <h2 style={{ fontSize: 13, fontWeight: 600, color: "var(--fg)" }}>
          {isAdding ? "New location" : `Edit — ${selected?.name}`}
        </h2>
        <div style={{ display: "flex", gap: 8 }}>
          <Button type="submit" size="sm" disabled={submitting}>
            <CheckIcon className="mr-1.5 size-3.5" />
            {submitting ? "Saving…" : "Save"}
          </Button>
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => { setIsAdding(false); setIsEditing(false); }}
          >
            <XIcon className="size-3.5" />
          </Button>
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 12, overflowY: "auto", flex: 1 }}>
        <SectionTitle first>General</SectionTitle>
        <FormField
          label="Name"
          name="name"
          value={form.name}
          onChange={(v) => setField("name", v)}
          placeholder="Branch name"
          required
        />
        <ShopColorPicker
          value={form.color}
          autoKey={form.name.trim() ? shopColorKeyForOption(form.name.trim(), form.slug) : null}
          onChange={(v) => setField("color", v)}
        />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          <FormField
            label="Phone"
            name="phone"
            value={form.phone}
            onChange={(v) => setField("phone", v)}
            placeholder="+66 2 000 0000"
          />
          <FormField
            label="VAT number"
            name="vat_number"
            value={form.vat_number}
            onChange={(v) => setField("vat_number", v)}
            placeholder="0105XXXXXXXXX"
          />
        </div>

        <SectionTitle>Adresse</SectionTitle>
        <FormField
          label="Address (English)"
          name="address_en"
          value={form.address_en}
          onChange={(v) => setField("address_en", v)}
          placeholder="123 Main St, Bangkok 10110"
          multiline
        />
        <FormField
          label="Address (Thai)"
          name="address_th"
          value={form.address_th}
          onChange={(v) => setField("address_th", v)}
          placeholder="123 ถนน… กรุงเทพ 10110"
          multiline
        />
        <FormField
          label="Google Maps URL"
          name="google_maps_url"
          value={form.google_maps_url}
          onChange={(v) => setField("google_maps_url", v)}
          placeholder="https://maps.google.com/…"
        />

        <SectionTitle>Accounting</SectionTitle>
        <FormField
          label="Default service charge %"
          name="default_service_charge_pct"
          value={form.default_service_charge_pct}
          onChange={(v) => setField("default_service_charge_pct", v)}
          placeholder="1"
        />
        <FormField
          label="Accounting Sheet ID"
          name="google_sheet_id"
          value={form.google_sheet_id}
          onChange={(v) => setField("google_sheet_id", v)}
          placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms"
        />

        <SectionTitle>Google Business Profile</SectionTitle>
        <FormField
          label="GBP Location ID"
          name="external_id"
          value={form.external_id}
          onChange={(v) => setField("external_id", v)}
          placeholder="locations/1234567890123456789"
        />

        <SectionTitle>Loyverse — rattachement de ce shop</SectionTitle>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 2fr", gap: 12 }}>
          <FormField
            label="API account (global account token)"
            name="loyverse_account_key"
            value={form.loyverse_account_key}
            onChange={(v) => setField("loyverse_account_key", v)}
            placeholder="pattaya"
            listOptions={accountKeys}
            hint="The token is managed in “Loyverse API accounts” at the bottom of the page."
          />
          <FormField
            label="Store ID (this shop's till)"
            name="loyverse_store_id"
            value={form.loyverse_store_id}
            onChange={(v) => setField("loyverse_store_id", v)}
            placeholder="17b18698-229b-4436-9c04-... (visible once the token is added)"
            hint="One account = one or more tills; here, this shop's."
          />
        </div>

        <SectionTitle>Notes</SectionTitle>
        <FormField
          label="Notes"
          name="notes"
          value={form.notes}
          onChange={(v) => setField("notes", v)}
          placeholder="Any additional information…"
          multiline
        />
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, paddingTop: 12, borderTop: "1px solid var(--line)" }}>
        <Button type="button" variant="ghost" size="sm" onClick={() => { setIsAdding(false); setIsEditing(false); }}>
          Cancel
        </Button>
        <Button type="submit" size="sm" disabled={submitting}>
          <CheckIcon className="mr-1.5 size-3.5" />
          {submitting ? "Saving…" : "Save"}
        </Button>
      </div>
    </form>
  );

  const detailPanel = selected && !isEditing && !isAdding && (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, height: "100%" }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", paddingBottom: 12, borderBottom: "1px solid var(--line)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {(() => {
            const colorKey = shopColorKeyForOption(selected.name, selected.slug, selected.color);
            return colorKey ? (
              <span className="shop-dot" style={{ ...shopColorStyle(colorKey), width: 9, height: 9 }} aria-hidden="true" />
            ) : null;
          })()}
          <h2 style={{ fontSize: 15, fontWeight: 600, color: "var(--fg)" }}>{selected.name}</h2>
          {!selected.is_active && (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                color: "var(--bronze)",
                background: "var(--bronze-soft)",
                borderRadius: 999,
                padding: "2px 8px",
              }}
            >
              Opening soon
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          {!selected.is_active && (
            <Button
              size="sm"
              disabled={openingId === selected.id}
              onClick={() => void handleOpen(selected)}
            >
              <CheckIcon className="mr-1.5 size-3.5" />
              {openingId === selected.id ? "Opening…" : "Open location"}
            </Button>
          )}
          <Button size="sm" variant="secondary" onClick={() => openEdit(selected)}>
            <PencilIcon className="mr-1.5 size-3.5" />
            Edit
          </Button>
          <Button
            size="sm"
            variant="ghost"
            style={{ color: "var(--bad)" }}
            disabled={deletingId === selected.id}
            onClick={() => void handleDelete(selected)}
          >
            <Trash2Icon className="size-3.5" />
          </Button>
        </div>
      </div>

      <div style={{ overflowY: "auto", flex: 1 }}>
        {!selected.address_en && !selected.address_th && !selected.phone && !selected.vat_number && !selected.external_id && !selected.google_maps_url && !selected.google_sheet_id && !selected.loyverse_store_id && !selected.loyverse_account_key && !selected.notes && (
          <p style={{ fontSize: 13, color: "var(--fg-4)", padding: "16px 0", textAlign: "center" }}>
            No information added yet. Click Edit to fill in the details.
          </p>
        )}

        <SectionTitle first>Contact</SectionTitle>
        <InfoRow icon={PhoneIcon} label="Phone" value={selected.phone} />

        <SectionTitle>Adresse</SectionTitle>
        <InfoRow icon={MapPinIcon} label="Address (English)" value={selected.address_en} multiline />
        <InfoRow icon={MapPinIcon} label="Address (Thai)" value={selected.address_th} multiline />
        {selected.google_maps_url && (
          <div style={{ display: "flex", gap: 12, padding: "10px 0", borderBottom: "1px solid var(--line)" }}>
            <GlobeIcon style={{ width: 16, height: 16, color: "var(--fg-4)", marginTop: 2, flexShrink: 0 }} />
            <div style={{ minWidth: 0, flex: 1 }}>
              <p style={{ fontSize: 11, color: "var(--fg-4)", marginBottom: 2 }}>Google Maps</p>
              <a
                href={selected.google_maps_url}
                target="_blank"
                rel="noopener noreferrer"
                style={{ fontSize: 13, color: "var(--bronze)", wordBreak: "break-all" }}
              >
                Open in Maps
              </a>
            </div>
          </div>
        )}

        <SectionTitle>Accounting</SectionTitle>
        <InfoRow icon={ReceiptIcon} label="VAT number" value={selected.vat_number} />
        <InfoRow icon={ReceiptIcon} label="Default service charge" value={selected.default_service_charge_pct != null ? `${selected.default_service_charge_pct}%` : null} />
        <InfoRow icon={FileTextIcon} label="Accounting Sheet ID" value={selected.google_sheet_id} />

        <SectionTitle>Google Business Profile</SectionTitle>
        <InfoRow icon={LinkIcon} label="GBP Location ID" value={selected.external_id} />

        <SectionTitle>Loyverse — rattachement de ce shop</SectionTitle>
        {(() => {
          const acc = selected.loyverse_account_key ? accountByKey.get(selected.loyverse_account_key) : undefined;
          const attached = Boolean(selected.loyverse_store_id && acc);
          const accountValue = selected.loyverse_account_key
            ? acc
              ? `${selected.loyverse_account_key} (${acc.label}) · token ${acc.masked ?? "configured"} · ${acc.source === "db" ? "DB" : "env"}${acc.is_active ? "" : " · disabled"}`
              : `${selected.loyverse_account_key} · unknown account — create it in “Loyverse API accounts” below`
            : null;
          return (
            <>
              <InfoRow icon={LinkIcon} label="Compte API" value={accountValue} />
              <InfoRow icon={LinkIcon} label="Store ID (caisse du shop)" value={selected.loyverse_store_id ?? null} />
              <InfoRow
                icon={attached ? CheckIcon : XIcon}
                label="Rattachement"
                value={attached ? "Attached — this shop receives this till's sales" : "Not attached — no Loyverse numbers for this shop"}
              />
            </>
          );
        })()}

        <SectionTitle>Notes</SectionTitle>
        <InfoRow icon={FileTextIcon} label="Notes" value={selected.notes} multiline />

        <div style={{ paddingTop: 8 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 0" }}>
            <UsersIcon style={{ width: 16, height: 16, color: "var(--fg-4)", flexShrink: 0 }} />
            <span className="eyebrow" style={{ color: "var(--fg-4)" }}>Current staff ({locationStaff.length})</span>
          </div>
          {locationStaff.length === 0 ? (
            <p style={{ fontSize: 13, color: "var(--fg-4)", paddingLeft: 24 }}>
              No active employees assigned to this location.
            </p>
          ) : (
            <ul style={{ paddingLeft: 24, display: "flex", flexDirection: "column", gap: 6, listStyle: "none", margin: 0 }}>
              {locationStaff.map((emp) => (
                <li key={emp.id} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}>
                  <span style={{ fontWeight: 500, color: "var(--fg)" }}>{emp.first_name} {emp.last_name}</span>
                  {emp.position && <span style={{ color: "var(--fg-4)", fontSize: 12 }}>— {emp.position}</span>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );

  const emptyPanel = !selected && !isAdding && (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", height: "100%", gap: 8, color: "var(--fg-4)" }}>
      <BuildingIcon style={{ width: 32, height: 32, opacity: 0.3 }} />
      <p style={{ fontSize: 13 }}>Select a location to view details</p>
    </div>
  );

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <h1 style={{ fontSize: 17, fontWeight: 600, color: "var(--fg)" }}>Locations</h1>
        <Button size="sm" variant="secondary" onClick={openAdd}>
          <PlusIcon className="mr-1.5 size-3.5" />
          Add location
        </Button>
      </div>

      <div style={{ display: "flex", gap: 16, minHeight: 500 }}>
        {/* Left: location list */}
        <div style={{ width: 192, flexShrink: 0, borderRadius: "var(--r-lg)", border: "1px solid var(--line)", overflow: "hidden", display: "flex", flexDirection: "column" }}>
          {sortedLocations.length === 0 ? (
            <p style={{ padding: 16, fontSize: 13, color: "var(--fg-4)", textAlign: "center" }}>No locations yet.</p>
          ) : (
            <ul style={{ overflowY: "auto", flex: 1, listStyle: "none", margin: 0, padding: 0 }}>
              {sortedLocations.map((loc) => (
                <LocationListItem
                  key={loc.id}
                  loc={loc}
                  active={selectedId === loc.id && !isAdding}
                  onClick={() => { setSelectedId(loc.id); setIsAdding(false); setIsEditing(false); }}
                />
              ))}
            </ul>
          )}
        </div>

        {/* Right: detail / form panel */}
        <div style={{ flex: 1, borderRadius: "var(--r-lg)", border: "1px solid var(--line)", padding: 20, overflow: "hidden", display: "flex", flexDirection: "column" }}>
          {(isAdding || isEditing) && formPanel}
          {detailPanel}
          {emptyPanel}
        </div>
      </div>
    </div>
  );
}
