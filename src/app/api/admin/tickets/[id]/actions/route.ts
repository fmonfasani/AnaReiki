import { NextResponse } from "next/server";
import { requireOwner, fail, logEvent, TICKET_COLUMNS } from "@/lib/tickets/server";
import { canDo, nextStatus, dueDateToTimestamp, type TicketAction } from "@/lib/tickets/rules";
import { notifyTicket, type NotifyTicket } from "@/lib/tickets/notify";

type Params = { params: Promise<{ id: string }> };

const STATE_ACTIONS: TicketAction[] = ["tomar", "bloquear", "desbloquear", "finalizar", "rechazar", "cerrar", "reabrir"];

const DENIED: Partial<Record<TicketAction, string>> = {
  tomar: "Solo se puede tomar un ticket abierto sin responsable",
  finalizar: "Solo quien tomó el ticket puede marcarlo como finalizado",
  rechazar: "Solo quien creó el ticket puede rechazar la finalización",
  cerrar: "Solo quien creó el ticket puede cerrarlo",
  reabrir: "Solo quien creó el ticket puede reabrirlo",
  cambiar_fecha: "La fecha de alcance solo la puede cambiar quien tomó el ticket, y una sola vez",
};

// POST { action, comment?, due_date?, reason? }
export async function POST(request: Request, { params }: Params) {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;
  const me = ctx.user.id;

  const body = await request.json().catch(() => ({}));
  const action = body.action as TicketAction;
  const comment = typeof body.comment === "string" ? body.comment.trim() : "";

  const { data: row } = await ctx.supabase.from("tickets").select(TICKET_COLUMNS).eq("id", id).single();
  if (!row) return fail("Ticket no encontrado", 404);
  const ticket = row as NotifyTicket;

  // Cambio de fecha de alcance (una sola vez, con motivo).
  if (action === "cambiar_fecha") {
    if (!canDo(action, ticket, me)) return fail(DENIED.cambiar_fecha!, 403);
    const dueAt = dueDateToTimestamp(String(body.due_date ?? ""));
    const reason = String(body.reason ?? "").trim();
    if (!dueAt) return fail("Fecha inválida");
    if (new Date(dueAt) <= new Date()) return fail("La nueva fecha tiene que ser futura");
    if (reason.length < 5) return fail("Explicá el motivo del cambio de fecha");

    const { data, error } = await ctx.supabase
      .from("tickets")
      .update({ due_at: dueAt, due_changed: true, due_change_reason: reason, alerted_semaforo: null })
      .eq("id", id)
      .eq("due_changed", false) // evita doble cambio por carrera
      .select(TICKET_COLUMNS)
      .single();
    if (error || !data) return fail(error?.message ?? "La fecha ya fue modificada", 409);

    await logEvent(ctx.supabase, id, me, "fecha", {
      body: `${new Date(ticket.due_at).toISOString()} → ${dueAt} — ${reason}`,
    });
    await notifyTicket(data, me, { kind: "fecha", reason });
    return NextResponse.json({ data });
  }

  if (!STATE_ACTIONS.includes(action)) return fail("Acción inválida");
  if (!canDo(action, ticket, me)) {
    return fail(DENIED[action] ?? "No podés hacer eso con este ticket", 403);
  }

  const reason = String(body.reason ?? "").trim();
  if (action === "rechazar" && reason.length < 5) return fail("Explicá por qué rechazás la finalización");

  const to = nextStatus(action, ticket)!;
  const now = new Date().toISOString();
  const updates: Record<string, unknown> = { status: to };

  if (action === "tomar") Object.assign(updates, { assignee_id: me, taken_at: now });
  if (action === "finalizar") updates.finished_at = now;
  if (action === "cerrar") {
    updates.closed_at = now;
    // Cerrado sin haberse finalizado: el semáforo se congela en el momento del cierre.
    if (!ticket.finished_at) updates.finished_at = now;
  }
  if (action === "reabrir" || action === "rechazar") Object.assign(updates, { finished_at: null, closed_at: null, alerted_semaforo: null });

  const { data, error } = await ctx.supabase
    .from("tickets")
    .update(updates)
    .eq("id", id)
    .eq("status", ticket.status) // si alguien lo movió mientras tanto, no pisar
    .select(TICKET_COLUMNS)
    .single();
  if (error || !data) return fail("El ticket cambió mientras tanto; recargá e intentá de nuevo", 409);

  const kind = action === "tomar" ? "tomado" : action === "rechazar" ? "rechazado" : "estado";
  await logEvent(ctx.supabase, id, me, kind, {
    from_status: ticket.status,
    to_status: to,
    body: (action === "rechazar" ? reason : comment) || undefined,
  });

  if (action === "tomar") await notifyTicket(data, me, { kind: "tomado" });
  if (action === "finalizar") await notifyTicket(data, me, { kind: "finalizado" });
  if (action === "rechazar") await notifyTicket(data, me, { kind: "rechazado", reason });
  if (action === "cerrar") await notifyTicket(data, me, { kind: "cerrado" });
  return NextResponse.json({ data });
}
