/**
 * Canvas document helpers shared by the detail (sign) and PATCH (normalize)
 * routes. Media blocks inside a BlockNote document reference the private
 * `project-files` bucket through the stable `sb://project-files/...` scheme:
 * readers get freshly signed HTTPS URLs (the old ones expire), writers get
 * their signed URLs folded back to the stable scheme before persisting.
 */

export const MEDIA_SCHEME = "sb://";
const SIGN_MARKER = "/object/sign/";

/** Block types whose `props.url` points at our storage scheme. */
const MEDIA_TYPES = new Set(["image", "video", "audio", "file"]);

interface MediaBlock {
  type: string;
  props: { url?: unknown; [key: string]: unknown };
}

function isMediaBlock(node: unknown): node is MediaBlock {
  return (
    typeof node === "object" &&
    node !== null &&
    typeof (node as MediaBlock).type === "string" &&
    MEDIA_TYPES.has((node as MediaBlock).type) &&
    typeof (node as MediaBlock).props === "object" &&
    (node as MediaBlock).props !== null
  );
}

/** Storage path inside a `sb://project-files/<path>` reference (null otherwise). */
export function storagePathFromUrl(url: string, bucket: string): string | null {
  if (!url.startsWith(MEDIA_SCHEME)) return null;
  const rest = url.slice(MEDIA_SCHEME.length);
  const prefix = `${bucket}/`;
  if (!rest.startsWith(prefix)) return null;
  const path = rest.slice(prefix.length);
  if (path.length === 0 || path.includes("..")) return null;
  return path;
}

/**
 * Fold a signed read URL (or a fresh signed upload URL) back to the stable
 * scheme: `{supabase}/object/sign/{bucket}/{path}?token=…` → `sb://{bucket}/{path}`.
 * Anything else (external URLs, data URLs) is returned unchanged.
 */
export function normalizeMediaUrl(url: string, bucket: string): string {
  const marker = `${SIGN_MARKER}${bucket}/`;
  const markerIndex = url.indexOf(marker);
  if (markerIndex === -1) return url;
  let path = url.slice(markerIndex + marker.length);
  const queryIndex = path.indexOf("?");
  if (queryIndex !== -1) path = path.slice(0, queryIndex);
  if (path.length === 0 || path.includes("..")) return url;
  return `${MEDIA_SCHEME}${bucket}/${path}`;
}

/**
 * Walk every media block of the document (any depth, including table cells)
 * and rewrite `props.url` with `map(url)`. Returns the original reference when
 * nothing changed — the caller only pays for a new document when needed.
 */
function walkMedia(
  node: unknown,
  map: (url: string) => string,
  seen: Set<object>,
): unknown {
  if (Array.isArray(node)) {
    let changed = false;
    const next = node.map((child) => {
      const mapped = walkMedia(child, map, seen);
      if (mapped !== child) changed = true;
      return mapped;
    });
    return changed ? next : node;
  }
  if (typeof node !== "object" || node === null) return node;
  if (seen.has(node)) return node; // documents are trees; guards against crafted cycles
  seen.add(node);

  let changed = false;
  const next: Record<string, unknown> = { ...(node as Record<string, unknown>) };

  if (isMediaBlock(next) && typeof next.props.url === "string") {
    const mapped = map(next.props.url);
    if (mapped !== next.props.url) {
      next.props = { ...next.props, url: mapped };
      changed = true;
    }
  }

  for (const [key, value] of Object.entries(next)) {
    if (key === "props") continue; // handled above for media blocks
    const mapped = walkMedia(value, map, seen);
    if (mapped !== value) {
      next[key] = mapped;
      changed = true;
    }
  }
  return changed ? next : node;
}

/** Reader side: `sb://` references become fresh signed HTTPS URLs. */
export function signCanvasContent(
  content: unknown,
  sign: (path: string) => string | null,
  bucket: string,
): unknown {
  return walkMedia(content, (url) => {
    const path = storagePathFromUrl(url, bucket);
    return path === null ? url : sign(path) ?? url;
  }, new Set());
}

/**
 * Every storage path referenced by the document — sign these up front (the
 * storage client is async), then call signCanvasContent with the lookup.
 */
export function collectMediaPaths(content: unknown, bucket: string): string[] {
  const paths = new Set<string>();
  walkMedia(content, (url) => {
    const path = storagePathFromUrl(url, bucket);
    if (path !== null) paths.add(path);
    return url;
  }, new Set());
  return Array.from(paths);
}

/** Writer side: signed URLs the editor may have kept are folded back. */
export function normalizeCanvasContent(content: unknown, bucket: string): unknown {
  return walkMedia(content, (url) => normalizeMediaUrl(url, bucket), new Set());
}

/** Content size guard enforced on write (documents are text + references). */
export const MAX_CANVAS_BYTES = 512 * 1024;
