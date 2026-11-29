import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { isOperationalAdmin } from "@/core/permissions/guards";
import {
  ALLOWED_PDF_MIMES,
  MAX_DOCS_PER_EMPLOYEE,
  generateStoragePath,
  isKnownDocType,
  isValidCustomDocTypeSlug,
  slugifyDocType,
  validateFileMeta,
} from "@/modules/admin/lib/employee-documents";

/**
 * Étape 1/3 de l'upload direct (browser -> Supabase Storage). Version
 * top-level people du flux employés : même bucket privé, personne_id.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const { id: personId } = await params;

  let body: { file_name?: string; mime_type?: string; size_bytes?: number; doc_type?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const supabase = getSupabaseServerClient();

  const { data: person, error: personError } = await supabase
    .from("top_level_people")
    .select("id")
    .eq("id", personId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .single();

  if (personError || !person) return Response.json({ error: "Person not found" }, { status: 404 });

  const { count: existingCount } = await supabase
    .from("employee_documents")
    .select("*", { count: "exact", head: true })
    .eq("person_id", personId);

  if ((existingCount ?? 0) >= MAX_DOCS_PER_EMPLOYEE) {
    return Response.json(
      { error: `Maximum ${MAX_DOCS_PER_EMPLOYEE} documents par personne` },
      { status: 400 }
    );
  }

  const mimeType = (body.mime_type ?? "").trim();
  const sizeBytes = body.size_bytes ?? 0;
  const validation = validateFileMeta({ type: mimeType, size: sizeBytes });
  if (!validation.ok) return Response.json({ error: validation.error }, { status: 400 });

  const rawType = (body.doc_type ?? "").trim();
  const slugged = slugifyDocType(rawType);
  const docType = isKnownDocType(rawType)
    ? rawType
    : isValidCustomDocTypeSlug(slugged)
      ? slugged
      : "id_card";

  const ext = ALLOWED_PDF_MIMES.includes(mimeType) ? "pdf" : "webp";
  const storagePath = generateStoragePath(DEFAULT_ORG_ID, personId, `upload.${ext}`);

  const { data: signed, error: signError } = await supabase.storage
    .from("employee-docs")
    .createSignedUploadUrl(storagePath);

  if (signError || !signed?.signedUrl) {
    return Response.json({ error: `Could not prepare upload: ${signError?.message ?? "unknown"}` }, { status: 500 });
  }

  return Response.json({
    storage_path: signed.path,
    signed_url: signed.signedUrl,
    doc_type: docType,
  });
}
