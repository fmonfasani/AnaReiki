import { NextResponse } from "next/server";
import { requireOwner, fail, logEvent, TICKET_COLUMNS, SIGNED_URL_TTL } from "@/lib/tickets/server";
import { canDo, TICKET_PRIORITIES, type TicketLike, type TicketPriority } from "@/lib/tickets/rules";

type Params = { params: Promise<{ id: string }> };

// GET: ticket + historial + adjuntos (con URLs firmadas temporales).
export async function GET(_req: Request, { params }: Params) {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;

  const { data: ticket, error } = await ctx.supabase.from("tickets").select(TICKET_COLUMNS).eq("id", id).single();
  if (error || !ticket) return fail("Ticket no encontrado", 404);

  const [{ data: events }, { data: files }] = await Promise.all([
    ctx.supabase.from("ticket_events").select("*").eq("ticket_id", id).order("created_at"),
    ctx.supabase.from("ticket_attachments").select("*").eq("ticket_id", id).order("created_at"),
  ]);

  const attachments = await Promise.all(
    (files ?? []).map(async (f) => {
      const { data } = await ctx.supabase.storage.from("tickets").createSignedUrl(f.storage_path, SIGNED_URL_TTL);
      return { id: f.id, file_name: f.file_name, url: data?.signedUrl ?? null };
    }),
  );

  return NextResponse.json({ data: ticket, events: events ?? [], attachments });
}

// PATCH: editar título / especificación / prioridad (creador o responsable).
export async function PATCH(request: Request, { params }: Params) {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;

  const { data: ticket } = await ctx.supabase.from("tickets").select(TICKET_COLUMNS).eq("id", id).single();
  if (!ticket) return fail("Ticket no encontrado", 404);
  if (!canDo("editar", ticket as TicketLike, ctx.user.id)) {
    return fail("Solo quien lo creó o quien lo tomó puede editarlo", 403);
  }

  const body = await request.json().catch(() => ({}));
  const updates: Record<string, unknown> = {};
  if (body.title !== undefined) {
    const title = String(body.title).trim();
    if (title.length < 3) return fail("El título debe tener al menos 3 caracteres");
    updates.title = title;
  }
  if (body.spec !== undefined) updates.spec = String(body.spec);
  if (body.priority !== undefined) {
    if (!TICKET_PRIORITIES.includes(body.priority as TicketPriority)) return fail("Prioridad inválida");
    updates.priority = body.priority;
  }
  if (Object.keys(updates).length === 0) return fail("Nada para actualizar");

  const { data, error } = await ctx.supabase.from("tickets").update(updates).eq("id", id).select(TICKET_COLUMNS).single();
  if (error) return fail(error.message, 500);

  await logEvent(ctx.supabase, id, ctx.user.id, "editado", { body: Object.keys(updates).join(", ") });
  return NextResponse.json({ data });
}

// DELETE: solo el owner que lo creó. Borra también sus imágenes del bucket.
export async function DELETE(_req: Request, { params }: Params) {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;

  const { data: ticket } = await ctx.supabase.from("tickets").select(TICKET_COLUMNS).eq("id", id).single();
  if (!ticket) return fail("Ticket no encontrado", 404);
  if (!canDo("borrar", ticket as TicketLike, ctx.user.id)) {
    return fail("Solo quien creó el ticket puede borrarlo", 403);
  }

  const { data: files } = await ctx.supabase.from("ticket_attachments").select("storage_path").eq("ticket_id", id);
  if (files?.length) {
    await ctx.supabase.storage.from("tickets").remove(files.map((f) => f.storage_path));
  }

  const { error } = await ctx.supabase.from("tickets").delete().eq("id", id);
  if (error) return fail(error.message, 500);
  return NextResponse.json({ ok: true });
}
