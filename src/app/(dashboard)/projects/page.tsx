import { getServerSession } from "next-auth";
import { redirect } from "next/navigation";
import { authOptions } from "@/lib/auth";
import { getProjectAccess } from "@/modules/projects/lib/guard";
import { ProjectsClient } from "@/modules/projects/components/ProjectsClient";
import "./projects.css";

/**
 * Projects — private shared board (explicit two-participant allowlist).
 * The server component authorizes before rendering anything: participants
 * only. Unauthorized accounts are redirected; an environment missing the
 * Projects tables renders an honest "not ready yet" state instead.
 */
export default async function ProjectsPage() {
  const session = await getServerSession(authOptions);
  if (!session?.user) redirect("/");

  const access = await getProjectAccess();
  if (access.op === "ok") {
    return (
      <div className="proj">
        <ProjectsClient />
      </div>
    );
  }
  if (access.op === "unprovisioned") {
    return (
      <div className="proj">
        <div
          style={{
            border: "1px solid var(--ui-warn)",
            background: "var(--ui-warn-soft)",
            color: "var(--ui-warn)",
            borderRadius: "var(--ui-radius-md)",
            padding: "16px 18px",
            marginTop: 12,
            fontSize: 13,
            display: "flex",
            flexDirection: "column",
            gap: 6,
          }}
        >
          <span style={{ fontWeight: 550 }}>Projects isn&apos;t ready in this environment yet.</span>
          <span>
            The shared board isn&apos;t built here. Finished setup takes one minute — the steps
            live in docs/v2/projects/HANDOFF.md. Nothing is lost on retry.
          </span>
        </div>
      </div>
    );
  }
  redirect("/home");
}
