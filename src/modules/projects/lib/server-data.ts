import type { SupabaseClient } from "@supabase/supabase-js";
import type { ProjectCard, ProjectParticipant } from "../types";
import { compareCards } from "./board";

/**
 * Server-side card data mapping shared by the API routes.
 * Rows come from the service-role client; participants come from the guard.
 */

type CardRow = {
  id: string;
  title: string;
  status: string;
  position: number;
  carrier_id: string | null;
  done_at: string | null;
  version: number;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  carrier?: { id: string; name: string | null } | null;
  creator?: { name: string | null } | null;
};

export function toCardDto(
  row: CardRow,
  people: Map<string, ProjectParticipant>,
): ProjectCard {
  const carrierName =
    row.carrier?.name ??
    (row.carrier_id ? people.get(row.carrier_id)?.name ?? null : null);
  const carrierNameOrEmail = row.carrier_id
    ? carrierName ?? people.get(row.carrier_id)?.email ?? null
    : null;
  const createdById = row.created_by;
  return {
    id: row.id,
    title: row.title,
    status: row.status as ProjectCard["status"],
    position: Number(row.position),
    carrierId: row.carrier_id,
    carrierName: carrierNameOrEmail,
    doneAt: row.done_at,
    version: row.version,
    createdById,
    createdByName: createdById ? people.get(createdById)?.name ?? null : null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** Full board read: cards with carrier/creator joined. */
export async function fetchBoardCards(
  supabase: SupabaseClient,
  people: Map<string, ProjectParticipant>,
): Promise<ProjectCard[]> {
  const cardsRes = await supabase
    .from("project_cards")
    .select(
      "*, carrier:users!project_cards_carrier_id_fkey(id, name), creator:users!project_cards_created_by_fkey(name)",
    )
    .limit(500);

  if (cardsRes.error) throw cardsRes.error;

  return (cardsRes.data ?? [])
    .map((row: CardRow) => toCardDto(row, people))
    .sort(compareCards);
}
