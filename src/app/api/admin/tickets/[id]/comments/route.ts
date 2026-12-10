import { NextResponse } from "next/server";
import { requireOwner, fail, logEvent, TICKET_COLUMNS } from "@/lib/tickets/server";
import { notifyTicket } from "@/lib/tickets/notify";

type Params = { params: Promise<{ id: string }> };

// POST { body }: comentario de seguimiento. Cualquier owner puede comentar.
export async function POST(request: Request, { params }: Params) {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;

  const json = await request.json().catch(() => ({}));
  const text = String(json.body ?? "").trim();
  if (!text) return fail("El comentario está vacío");
  if (text.length > 5000) return fail("El comentario es demasiado largo");

  const { data: ticket } = await ctx.supabase.from("tickets").select(TICKET_COLUMNS).eq("id", id).single();
  if (!ticket) return fail("Ticket no encontrado", 404);

  await logEvent(ctx.supabase, id, ctx.user.id, "comentario", { body: text });
  await notifyTicket(ticket, ctx.user.id, { kind: "comentario", body: text });
  return NextResponse.json({ ok: true }, { status: 201 });
}
