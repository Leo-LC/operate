import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getOrganizationAccessToken } from "@/lib/google-token";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { REVIEWS_BASE } from "@/lib/constants";
import { findAccountForLocation, getPreferredAccountId } from "@/lib/google-business";

export async function PUT(request: Request) {
  const session = await getServerSession(authOptions);
  if (!session) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }
  const accessToken = await getOrganizationAccessToken();
  if (!accessToken) {
    return Response.json({ error: "Google token not configured — sign in with Google first" }, { status: 503 });
  }

  let body: { locationName: string; reviewId: string; comment: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }
  const { locationName, reviewId, comment } = body;
  if (!locationName || !reviewId || typeof comment !== "string") {
    return Response.json(
      { error: "Missing locationName, reviewId, or comment" },
      { status: 400 }
    );
  }

  try {
    const accountId =
      (await findAccountForLocation(accessToken, locationName)) ??
      (await getPreferredAccountId(accessToken));
    const url = `${REVIEWS_BASE}/accounts/${accountId}/${locationName}/reviews/${reviewId}/reply`;
    const res = await fetch(url, {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ comment }),
    });

    if (!res.ok) {
      const err = await res.text();
      const status = res.status >= 500 ? 502 : 400;
      const message =
        res.status === 401
          ? "Unauthorized with Google Business Profile API."
          : `Reply failed with status ${res.status}.`;
      console.error("[reply] upstream error", { status: res.status, body: err });
      return Response.json({ error: message }, { status });
    }

    // Best-effort cache flip: mark the review replied in reviews_cache so the
    // inbox's server-side fallback doesn't resurrect it on the next visit.
    try {
      const supabase = getSupabaseServerClient();
      await supabase
        .from("reviews_cache")
        .update({ has_reply: true })
        .eq("id", `accounts/${accountId}/${locationName}/reviews/${reviewId}`);
    } catch {
      // cache update is cosmetic — never fail the reply
    }

    return Response.json({ success: true });
  } catch (e) {
    console.error("[reply] handler error", e);
    const message = e instanceof Error ? e.message : "Reply failed";
    return Response.json({ error: message }, { status: 500 });
  }
}
