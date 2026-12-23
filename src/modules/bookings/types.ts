/** Bookings module — shared types. One booking = one party. */
import type { ShopColorKey } from "@/lib/shop-colors";

export type BookingChannel = "messenger" | "instagram" | "other";
export type BookingCaptureSource = "form" | "calendar_click" | "calendar_import" | "calendar_edit";
export type BookingOrigin = "operate" | "calendar_import" | "calendar_edit";
export type BookingStatus = "confirmed" | "cancelled";

/** Booking row as returned by the API (times as ISO instants). */
export interface Booking {  id: string;
  location_id: string;
  customer_id: string | null;
  guest_name: string;
  guest_email: string | null;
  party_size: number;
  /** Absolute start instant (ISO 8601). Display via lib/time (Bangkok). */
  starts_at: string;
  /** Computed end instant (ISO 8601) — starts_at + duration. */
  ends_at: string;
  duration_minutes: number;
  channel: BookingChannel;
  capture_source: BookingCaptureSource;
  origin: BookingOrigin;
  status: BookingStatus;
  cancelled_at: string | null;
  notes: string | null;
  created_at: string;
  version: number;
}

export const BOOKING_CHANNELS: BookingChannel[] = ["messenger", "instagram", "other"];
export const CHANNEL_LABELS: Record<BookingChannel, string> = {
  messenger: "Messenger",
  instagram: "Instagram",
  other: "Autre",
};

/** Shop reference handed to the client by the server page. */
export interface BookingShop {
  id: string;
  name: string;
  /** Canonical shop code ("phangan", "chiang-mai"…) or null for ad-hoc rows. */
  code: string | null;
  /** Preset pigment key from src/lib/shop-colors.ts, or null (= canonical default). */
  color: ShopColorKey | null;
}
