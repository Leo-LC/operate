import { describe, expect, it } from "vitest";
import {
  derivePermissionsFromRole,
  hasAllLocationsAccess,
  hasLocationAccess,
  hasModuleAccess,
  hasSubModuleAccess,
  isOperationalAdmin,
} from "./guards";
import type { ModuleKey, UserPermissions } from "./types";

describe("global admin permissions", () => {
  it("grants every operational module without individual access rows", () => {
    const permissions = derivePermissionsFromRole("admin");
    const modules: ModuleKey[] = [
      "reviews", "challenges", "documents", "animals", "schedules",
      "accounting", "reports", "contacts", "attendance", "payments",
      "wiki", "brand",
    ];

    expect(permissions.global_role).toBe("admin");
    expect(permissions.module_access).toEqual([]);
    for (const moduleKey of modules) {
      expect(hasModuleAccess(permissions, moduleKey)).toBe(true);
      expect(hasModuleAccess(permissions, moduleKey, true)).toBe(true);
    }
  });

  it("grants every shop without individual location rows", () => {
    const permissions = derivePermissionsFromRole("admin");
    expect(hasAllLocationsAccess(permissions)).toBe(true);
    expect(hasLocationAccess(permissions, "any-shop-id")).toBe(true);
  });

  it("keeps member access limited to assigned modules", () => {
    const permissions = derivePermissionsFromRole("member");
    expect(hasModuleAccess(permissions, "reviews")).toBe(true);
    expect(hasModuleAccess(permissions, "accounting")).toBe(false);
  });

  it("allows owner and admin to manage operational modules", () => {
    expect(isOperationalAdmin("owner")).toBe(true);
    expect(isOperationalAdmin("admin")).toBe(true);
    expect(isOperationalAdmin("member")).toBe(false);
    expect(isOperationalAdmin("reviewer")).toBe(false);
    expect(isOperationalAdmin("direction")).toBe(false);
  });

  it("has implicit direction access and all shops — DB can restrict", () => {
    const permissions = derivePermissionsFromRole("direction");
    expect(permissions.global_role).toBe("direction");
    expect(hasModuleAccess(permissions, "direction")).toBe(true);
    expect(hasModuleAccess(permissions, "reports")).toBe(false);
    expect(hasModuleAccess(permissions, "accounting")).toBe(false);
    expect(hasAllLocationsAccess(permissions)).toBe(true);
    expect(hasLocationAccess(permissions, "any-shop-id")).toBe(true);
  });
});

describe("sub-module permissions", () => {
  const directionWithCoffre = (): UserPermissions => ({
    global_role: "direction",
    module_access: [{ module_key: "direction", can_read: true, can_write: false }],
    sub_module_access: ["direction.coffre"],
    location_access: [],
    all_locations: true,
  });

  it("grants owner/admin without an explicit row", () => {
    expect(hasSubModuleAccess(derivePermissionsFromRole("owner"), "direction.coffre")).toBe(true);
    expect(hasSubModuleAccess(derivePermissionsFromRole("admin"), "direction.coffre")).toBe(true);
  });

  it("requires the explicit row for direction users", () => {
    expect(hasSubModuleAccess(directionWithCoffre(), "direction.coffre")).toBe(true);
    const without = { ...directionWithCoffre(), sub_module_access: [] };
    expect(hasSubModuleAccess(without, "direction.coffre")).toBe(false);
  });

  it("never leaks other sub-keys", () => {
    expect(hasSubModuleAccess(directionWithCoffre(), "direction.other")).toBe(false);
  });
});
