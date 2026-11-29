import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { getSupabaseServerClient } from "@/lib/supabase-server";
import { writeAuditLog } from "@/modules/admin/lib/audit";
import { DEFAULT_ORG_ID } from "@/lib/constants";
import { isOperationalAdmin } from "@/core/permissions/guards";
import {
  isKnownDocType,
  isValidCustomDocTypeSlug,
  slugifyDocType,
} from "@/modules/admin/lib/employee-documents";

/** Renomme / retype un document d'une personne. */
export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string; docId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const { id: personId, docId } = await params;

  let body: { file_name?: string; doc_type?: string };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const supabase = getSupabaseServerClient();

  const { data: doc, error: fetchError } = await supabase
    .from("employee_documents")
    .select("*")
    .eq("id", docId)
    .eq("person_id", personId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .single();

  if (fetchError || !doc) return Response.json({ error: "Document not found" }, { status: 404 });

  const updates: Record<string, string> = {};

  if (body.file_name !== undefined) {
    const trimmed = body.file_name.trim();
    if (!trimmed || trimmed.length > 120) {
      return Response.json({ error: "File name must be 1-120 characters" }, { status: 400 });
    }
    updates.file_name = trimmed;
  }

  if (body.doc_type !== undefined) {
    const raw = body.doc_type.trim();
    const slugged = slugifyDocType(raw);
    if (isKnownDocType(raw)) {
      updates.doc_type = raw;
    } else if (isValidCustomDocTypeSlug(slugged)) {
      updates.doc_type = slugged;
    } else {
      return Response.json({ error: "Invalid document type" }, { status: 400 });
    }
  }

  if (Object.keys(updates).length === 0) {
    return Response.json({ error: "No valid fields to update" }, { status: 400 });
  }

  const { data: updated, error } = await supabase
    .from("employee_documents")
    .update(updates)
    .eq("id", docId)
    .select()
    .single();

  if (error) return Response.json({ error: error.message }, { status: 500 });

  await writeAuditLog({
    userId: session.user.userId ?? null,
    action: "admin.top_level_people.document.update",
    moduleKey: "admin",
    entityType: "top_level_people_document",
    entityId: docId,
    payload: { person_id: personId, changes: updates },
  });

  return Response.json(updated);
}

/** Supprime un document (objet storage + ligne). */
export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string; docId: string }> }
) {
  const session = await getServerSession(authOptions);
  if (!session?.user) return Response.json({ error: "Unauthorized" }, { status: 401 });
  if (!isOperationalAdmin(session.user.role)) return Response.json({ error: "Forbidden" }, { status: 403 });

  const { id: personId, docId } = await params;

  const supabase = getSupabaseServerClient();

  const { data: doc, error: fetchError } = await supabase
    .from("employee_documents")
    .select("*")
    .eq("id", docId)
    .eq("person_id", personId)
    .eq("organization_id", DEFAULT_ORG_ID)
    .single();

  if (fetchError || !doc) return Response.json({ error: "Document not found" }, { status: 404 });

  const { error: storageError } = await supabase.storage
    .from("employee-docs")
    .remove([doc.storage_path]);

  if (storageError) {
    return Response.json({ error: `Storage delete failed: ${storageError.message}` }, { status: 500 });
  }

  const { error: deleteError } = await supabase
    .from("employee_documents")
    .delete()
    .eq("id", docId);

  if (deleteError) return Response.json({ error: deleteError.message }, { status: 500 });

  await writeAuditLog({
    userId: session.user.userId ?? null,
    action: "admin.top_level_people.document.delete",
    moduleKey: "admin",
    entityType: "top_level_people_document",
    entityId: docId,
    payload: { person_id: personId, file_name: doc.file_name },
  });

  return Response.json({ ok: true });
}
