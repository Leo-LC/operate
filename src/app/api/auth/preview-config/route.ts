import { getPreviewAuthConfig } from "@/lib/auth";

/**
 * Public auth surface info for the login card: whether the preview provider
 * exists and whether it is passwordless (Vercel preview / local dev).
 * Reveals nothing secret — only which login options the UI should show.
 */
export async function GET() {
  return Response.json(getPreviewAuthConfig());
}
