import { NextResponse } from "next/server";
import type { SupabaseClient, User } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/server";
import { isOwner } from "@/lib/auth/roles";

// Las rutas de la ticketera usan el cliente del usuario (no el service role),
// así las políticas RLS de 056_ticketera.sql también se aplican.

export const TICKET_COLUMNS =
  "id, number, title, spec, status, priority, created_by, assignee_id, due_at, original_due_at, due_changed, due_change_reason, taken_at, finished_at, closed_at, created_at, updated_at";

export const SIGNED_URL_TTL = 60 * 60; // 1 h

type OwnerCtx = { supabase: SupabaseClient; user: User };

/** Devuelve el contexto si el usuario es owner, o una respuesta 401/403. */
export async function requireOwner(): Promise<OwnerCtx | NextResponse> {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return NextResponse.json({ error: "No autenticado" }, { status: 401 });
  if (!(await isOwner(user, supabase))) {
    return NextResponse.json({ error: "Solo los owners pueden usar la ticketera" }, { status: 403 });
  }
  return { supabase, user };
}

export function fail(message: string, status = 400) {
  return NextResponse.json({ error: message }, { status });
}

export async function logEvent(
  supabase: SupabaseClient,
  ticketId: string,
  actorId: string,
  kind: "creado" | "estado" | "tomado" | "asignado" | "rechazado" | "fecha" | "editado" | "comentario" | "adjunto",
  extra: { from_status?: string; to_status?: string; body?: string } = {},
) {
  await supabase.from("ticket_events").insert({ ticket_id: ticketId, actor_id: actorId, kind, ...extra });
}
