import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getProjectAccess } from "@/modules/projects/lib/guard";
import { ProjectsClient } from "@/modules/projects/components/ProjectsClient";
import "./projects.css";

/**
 * Projects — private shared board (explicit two-participant allowlist).
 * The server component authorizes before rendering anything: participants
 * only. Anything else is redirected (hidden ≠ authorized — every API read and
 * mutation re-checks the allowlist server-side).
 */
export default async function ProjectsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/");

  const access = await getProjectAccess();
  if (access.op !== "ok") redirect("/home");

  return (
    <div className="proj">
      <ProjectsClient />
    </div>
  );
}
