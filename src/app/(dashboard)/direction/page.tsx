import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { DirectionClient } from "@/modules/direction/components/DirectionClient";
import { getUserPermissionsFromSession } from "@/core/permissions/server";
import { hasModuleAccess, hasSubModuleAccess } from "@/core/permissions/guards";
import "./direction.css";
import { isAccessibleForSession } from "@/lib/module-visibility";

export default async function DirectionPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/");

  const role = session.user.role ?? "";
  const perms = await getUserPermissionsFromSession(session);
  // Direction page is gated by the "direction" module (owner/admin bypass, direction role has implicit access)
  if (!hasModuleAccess(perms, "direction") && perms.global_role !== "direction") redirect("/home");
  // Masked module (owner eye): owner/admin still access it, others are redirected.
  if (!(await isAccessibleForSession(role, "module:direction"))) redirect("/home");
  // Onglet Cash & dépôts : owner/admin toujours, sinon sous-permission explicite.
  const canSeeCoffre = hasSubModuleAccess(perms, "direction.coffre");

  const canSync = ["owner", "admin", "direction"].includes(role);

  return <DirectionClient canSync={canSync} userRole={role} canSeeCoffre={canSeeCoffre} />;
}
