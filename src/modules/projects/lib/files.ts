/**
 * Attachment validation shared by the request-upload and confirm steps.
 * Same model as employee-docs: never trust client headers, verify magic bytes
 * at confirm time and register the real content type.
 */

export const MAX_FILE_SIZE_BYTES = 8 * 1024 * 1024; // 8MB
/** Canvas uploads register here too, so the cap is generous. */
export const MAX_FILES_PER_CARD = 60;

export const ALLOWED_MIMES = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "text/plain",
  "text/csv",
] as const;

const MIME_EXTENSIONS: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "text/plain": "txt",
  "text/csv": "csv",
};

export interface FileValidation {
  ok: boolean;
  error?: string;
}

export function validateFileMeta(type: string, size: number): FileValidation {
  if (!(ALLOWED_MIMES as readonly string[]).includes(type)) {
    return { ok: false, error: "Format non autorisé (images, PDF ou texte)." };
  }
  if (!Number.isFinite(size) || size < 1 || size > MAX_FILE_SIZE_BYTES) {
    return { ok: false, error: "Fichier trop lourd (8 Mo maximum)." };
  }
  return { ok: true };
}

export function extensionForMime(mimeType: string): string {
  return MIME_EXTENSIONS[mimeType] ?? "bin";
}

/** Detect the real content type from magic bytes (never trust client headers). */
export function detectMime(buffer: Buffer): string | null {
  if (buffer.length >= 5 && buffer.subarray(0, 5).equals(Buffer.from("%PDF-"))) {
    return "application/pdf";
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString("binary") === "RIFF" &&
    buffer.subarray(8, 12).toString("binary") === "WEBP"
  ) {
    return "image/webp";
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer.subarray(4, 8).toString("hex") === "0d0a1a0a"
  ) {
    return "image/png";
  }
  // Text heuristic: no binary signature above and no NUL in the head → text.
  const head = buffer.subarray(0, 512);
  if (!head.includes(0)) {
    return "text/plain";
  }
  return null;
}

/** Storage path issued by request-upload; confirm only accepts this shape. */
export function storagePathPrefix(cardId: string): string {
  return `projects/${cardId}/`;
}
