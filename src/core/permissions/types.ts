export type ModuleKey =
  | "reviews"
  | "challenges"
  | "documents"
  | "animals"
  | "schedules"
  | "accounting"
  | "reports"
  | "contacts"
  | "attendance"
  | "payments"
  | "admin"
  | "wiki"
  | "brand"
  | "loyverse"
  | "loyverse_preview"
  | "direction"
  | "treasury"
  | "loyverse-sandbox"
  | "customer-insights"
  | "projects"
  | "bookings";

export type GlobalRole = "owner" | "admin" | "member" | "reviewer" | "direction";
export type SessionRole = GlobalRole | "staff";

export interface ModulePermission {
  module_key: ModuleKey;
  can_read: boolean;
  can_write: boolean;
}

export interface LocationAccess {
  location_id: string;
}

export interface UserPermissions {
  global_role: GlobalRole;
  module_access: ModulePermission[];
  /** Sub-module grants (keys like "direction.coffre") resolved from user_module_access. */
  sub_module_access: string[];
  location_access: LocationAccess[];
  /** When true, the user has access to all locations regardless of location_access list */
  all_locations: boolean;
}
