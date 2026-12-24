/**
 * V4 booking rules (blueprint §B05/B07):
 * - Native bookings are exactly 30 minutes, end-exclusive.
 * - Normal starts are between 09:00 and 20:30 inclusive (Bangkok wall clock);
 *   the visit then ends by the 21:00 closing boundary.
 * - Free minute entry is supported (09:07, 14:15…). Calendar interaction
 *   snaps to 15 minutes client-side.
 * - Imported/external events may disagree in length or hours: they are never
 *   silently trimmed; only native (origin "operate") inputs are enforced here.
 */

import { HHMM_RE, isPlausibleEmail, timeToMinutes } from "./time";

export const DAY_START_MIN = 9 * 60; // 09:00 inclusive
export const DAY_END_MIN = 21 * 60; // 21:00 exclusive boundary
export const LATEST_START_MIN = 20 * 60 + 30; // 20:30 inclusive
export const NATIVE_DURATION_MIN = 30;
export const BOOKING_CHANNELS_V4 = ["messenger", "instagram", "email", "phone", "other"] as const;

export type BookingChannelV4 = (typeof BOOKING_CHANNELS_V4)[number];

export interface NativeBookingInput {
  date: string;
  start_time: string;
  party_size: number;
  guest_name: string;
  guest_email: string | null;
  channel: string;
  /** Fixed for native bookings (30). */
  duration_minutes: number;
  /** Only "operate" inputs are enforced; external rows are reviewed instead. */
  origin?: string;
}

export interface ValidationIssue {
  field: string;
  message: string;
}

export function validateNativeBooking(input: NativeBookingInput): ValidationIssue[] {
  const issues: ValidationIssue[] = [];
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date)) {
    issues.push({ field: "date", message: "date must be YYYY-MM-DD" });
  }
  const startMin = timeToMinutes(input.start_time);
  if (!HHMM_RE.test(input.start_time) || startMin === null) {
    issues.push({ field: "start_time", message: "start_time must be a valid HH:MM" });
  } else if ((input.origin ?? "operate") === "operate" && (startMin < DAY_START_MIN || startMin > LATEST_START_MIN)) {
    issues.push({
      field: "start_time",
      message: "start must be between 09:00 and 20:30 (Bangkok)",
    });
  }
  if ((input.origin ?? "operate") === "operate" && input.duration_minutes !== NATIVE_DURATION_MIN) {
    issues.push({ field: "duration_minutes", message: "native bookings are exactly 30 minutes" });
  }
  if (!Number.isInteger(input.party_size) || input.party_size < 1 || input.party_size > 100) {
    issues.push({ field: "party_size", message: "party_size must be an integer between 1 and 100" });
  }
  if (!input.guest_name.trim()) {
    issues.push({ field: "guest_name", message: "guest_name is required" });
  }
  if (input.guest_email && !isPlausibleEmail(input.guest_email)) {
    issues.push({ field: "guest_email", message: "guest_email is not a valid email" });
  }
  if (!BOOKING_CHANNELS_V4.includes(input.channel as BookingChannelV4)) {
    issues.push({ field: "channel", message: "invalid channel" });
  }
  return issues;
}

export const CHANNEL_LABELS_V4: Record<BookingChannelV4, string> = {
  messenger: "Messenger",
  instagram: "Instagram",
  email: "Email",
  phone: "Téléphone",
  other: "Autre",
};
