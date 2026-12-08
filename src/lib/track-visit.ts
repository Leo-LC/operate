// Fire-and-forget visit tracking (client side).
//
// `moduleKey` is required (validated server-side against KNOWN_MODULES);
// `pageKey` is optional sub-page granularity — e.g. a direction tab
// (`loyverse`, `coffre`, …) or the second URL segment (`/admin/users` → `users`).
export function trackVisit(moduleKey: string, pageKey?: string | null): void {
  const body: Record<string, string> = { module_key: moduleKey };
  if (pageKey) body.page_key = pageKey;
  fetch("/api/activity/track", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    keepalive: true,
  }).catch(() => {});
}
