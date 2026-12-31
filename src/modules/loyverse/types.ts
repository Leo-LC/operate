import type { LoyverseReceipt } from "@/modules/loyverse-sandbox/types";

export type LoyverseSnapshot = {
  id: string;
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string; // YYYY-MM-DD
  sales_drinks_ttc: number;
  sales_ticket_ttc: number;
  sales_snack_ttc: number;
  sales_merchandise_ttc: number;
  sales_card_surcharge: number;
  vat_amount: number;
  payment_cash: number;
  payment_qr: number;
  payment_credit_card: number;
  receipt_count: number;
  sale_count: number;
  refund_count: number;
  cancelled_count: number;
  revenue_total: number;
  snacks_sold: number;
  tickets_sold: number;
  drinks_sold: number;
  avg_ticket: number;
  unmapped_line_items: number;
  unmapped_payments: number;
  created_at: string;
  updated_at: string;
};

export type LoyverseSnapshotRow = LoyverseSnapshot;

export type LoyverseSyncStatus = "running" | "completed" | "failed" | "interrupted";

/** Live progress of a sync run — persisted on loyverse_sync_runs.progress. */
export type SyncProgress = {
  /** Planned (account, store, date) tasks across all passes; grows with resume. */
  total_tasks: number;
  /** Tasks done across all passes (resume-inclusive). */
  done_tasks: number;
  error_tasks: number;
  accounts: Array<{
    key: string;
    total: number;
    done: number;
    errors: number;
    snapshots: number;
  }>;
};

export type LoyverseSyncRun = {
  id: string;
  status: LoyverseSyncStatus;
  triggered_by: "manual" | "cron";
  started_at: string;
  finished_at: string | null;
  duration_ms: number | null;
  total_accounts: number;
  total_stores: number;
  total_snapshots: number;
  per_account: Array<{
    account_key: string;
    stores: number;
    snapshots: number;
    error?: string;
  }>;
  error: string | null;
  created_at: string;
  // Resumability columns (see 20261219130000_loyverse_sync_runs_resume.sql).
  heartbeat_at?: string | null;
  total_tasks?: number;
  done_tasks?: number;
  error_tasks?: number;
  progress?: SyncProgress | null;
};

export type LoyverseSyncRunRow = LoyverseSyncRun;

export type SyncPerStoreResult = {
  store_id: string;
  location_id: string | null;
  date: string;
  snapshot: LoyverseSnapshot | null;
  error?: string;
};

export type SyncPerAccountResult = {
  account_key: string;
  stores_attempted: number;
  snapshots_upserted: number;
  per_store: SyncPerStoreResult[];
  error?: string;
  duration_ms: number;
};

export type SyncAllResult = {
  run_id: string;
  status: LoyverseSyncStatus;
  triggered_by: "manual" | "cron";
  started_at: string;
  finished_at: string;
  duration_ms: number;
  total_snapshots: number;
  per_account: SyncPerAccountResult[];
  error: string | null;
  /** Live progress (present when the run is claimed/resumed or active elsewhere). */
  progress?: SyncProgress;
};

export type LoyverseShiftRawRow = {
  id: string;
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  shifts: Record<string, unknown>[];
  shift_count: number;
  fetched_at: string;
  created_at: string;
  updated_at: string;
};

export type { PriceBucket } from "./lib/item-analysis";
import type { PriceBucket } from "./lib/item-analysis";

export type LoyverseDailySalesRow = {
  id: string;
  account_key: string;
  store_id: string;
  location_id: string | null;
  date: string;
  sales_by_category: { category_id: string | null; category_name: string; quantity: number; total_money: number }[];
  sales_by_item: { item_id: string | null; item_name: string; category_id: string | null; category_name: string | null; quantity: number; total_money: number }[];
  prices_by_item: Record<string, PriceBucket[]>;
  receipt_count: number;
  fetched_at: string;
  created_at: string;
  updated_at: string;
};

// Re-export for convenience
export type { LoyverseReceipt };
