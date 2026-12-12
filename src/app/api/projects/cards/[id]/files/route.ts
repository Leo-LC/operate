import { getProjectAccess, isValidUuid } from "@/modules/projects/lib/guard";
import { touchCard } from "@/modules/projects/lib/card-touch";
import {
  ALLOWED_MIMES,
  MAX_FILES_PER_CARD,
  MAX_FILE_SIZE_BYTES,
  detectMime,
  extensionForMime,
  storagePathPrefix,
  validateFileMeta,
} from "@/modules/projects/lib/files";

/**
 * POST /api/projects/cards/[id]/files — two-step direct upload, mirrored on
 * the employee-docs pattern:
 *   op "request-upload" → validate meta, issue a signed upload URL
 *   op "confirm"        → verify the stored object (magic bytes, size) and
 *                         register the row
 */

export async function POST(
  request: Request,
  { params }: { params: { id: string } },
) {
  const accessResult = await getProjectAccess();
  if (accessResult.op !== "ok") return accessResult.response;
  const { supabase } = accessResult;
  const cardId = params.id;

  if (!isValidUuid(cardId)) {
    return Response.json({ error: "Invalid card id" }, { status: 400 });
  }

  let body: {
    op?: string;
    file_name?: string;
    mime_type?: string;
    size_bytes?: number;
    storage_path?: string;
  };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const { data: card, error: cardError } = await supabase
    .from("project_cards")
    .select("id")
    .eq("id", cardId)
    .single();
  if (cardError || !card) {
    return Response.json({ error: "Projet introuvable." }, { status: 404 });
  }

  if (body.op === "request-upload") {
    const mimeType = (body.mime_type ?? "").trim();
    const sizeBytes = body.size_bytes ?? 0;
    const validation = validateFileMeta(mimeType, sizeBytes);
    if (!validation.ok) {
      return Response.json({ error: validation.error }, { status: 400 });
    }

    const { count: existingCount } = await supabase
      .from("project_card_files")
      .select("*", { count: "exact", head: true })
      .eq("card_id", cardId);
    if ((existingCount ?? 0) >= MAX_FILES_PER_CARD) {
      return Response.json(
        { error: `Maximum ${MAX_FILES_PER_CARD} fichiers par projet.` },
        { status: 400 },
      );
    }

    const ext = extensionForMime(mimeType);
    const storagePath = `${storagePathPrefix(cardId)}${crypto.randomUUID()}.${ext}`;

    const { data: signed, error: signError } = await supabase.storage
      .from("project-files")
      .createSignedUploadUrl(storagePath);

    if (signError || !signed?.signedUrl) {
      return Response.json(
        { error: `Could not prepare the upload: ${signError?.message ?? "unknown"}` },
        { status: 500 },
      );
    }

    return Response.json({ storage_path: signed.path, signed_url: signed.signedUrl });
  }

  if (body.op === "confirm") {
    const storagePath = (body.storage_path ?? "").trim();
    const prefix = storagePathPrefix(cardId);
    if (!storagePath.startsWith(prefix) || storagePath.includes("..")) {
      return Response.json({ error: "Invalid storage path" }, { status: 400 });
    }

    const { data: object, error: objectError } = await supabase.storage
      .from("project-files")
      .download(storagePath);

    if (objectError || !object) {
      return Response.json(
        { error: "L'upload n'est pas arrivé — réessaie." },
        { status: 400 },
      );
    }
    const buffer = Buffer.from(await object.arrayBuffer());
    if (buffer.length < 1 || buffer.length > MAX_FILE_SIZE_BYTES) {
      await supabase.storage.from("project-files").remove([storagePath]);
      return Response.json({ error: "Fichier trop lourd (8 Mo maximum)." }, { status: 400 });
    }
    const realMime = detectMime(buffer);
    if (!realMime || !(ALLOWED_MIMES as readonly string[]).includes(realMime)) {
      await supabase.storage.from("project-files").remove([storagePath]);
      return Response.json({ error: "Format non autorisé (images, PDF ou texte)." }, { status: 400 });
    }

    const fileName = (body.file_name ?? "").trim().slice(0, 200) || "fichier";

    const { data: row, error: rowError } = await supabase
      .from("project_card_files")
      .insert({
        card_id: cardId,
        storage_path: storagePath,
        file_name: fileName,
        mime_type: realMime,
        size_bytes: buffer.length,
      })
      .select("*")
      .single();

    if (rowError || !row) {
      await supabase.storage.from("project-files").remove([storagePath]);
      return Response.json({ error: "Could not register the file. Try again." }, { status: 500 });
    }

    await touchCard(supabase, cardId);

    // The canvas inserts the block immediately: the block URL stays the
    // stable `sb://` reference, readers get fresh signed URLs on open.
    return Response.json(
      { storage_path: storagePath },
      { status: 201 },
    );
  }

  return Response.json({ error: "Unknown op" }, { status: 400 });
}
