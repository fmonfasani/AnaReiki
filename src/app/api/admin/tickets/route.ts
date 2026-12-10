import { NextResponse } from "next/server";
import { createServiceClient } from "@/lib/supabase/service";
import { requireOwner, fail, logEvent, TICKET_COLUMNS } from "@/lib/tickets/server";
import { TICKET_PRIORITIES, dueDateToTimestamp, type TicketPriority } from "@/lib/tickets/rules";

// GET: lista de tickets + owners (para mostrar nombres y responsables).
export async function GET() {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;

  const { data: tickets, error } = await ctx.supabase
    .from("tickets")
    .select(TICKET_COLUMNS)
    .order("due_at", { ascending: true });
  if (error) return fail(error.message, 500);

  // Nombres de los owners: profiles puede no ser legible por RLS, se lee con service role
  // y solo se exponen id + nombre de usuarios con rol owner.
  const { data: owners } = await createServiceClient()
    .from("profiles")
    .select("id, full_name, email")
    .eq("role", "owner");

  return NextResponse.json({
    data: tickets,
    owners: (owners ?? []).map((o) => ({ id: o.id, name: o.full_name || o.email })),
    me: ctx.user.id,
  });
}

// POST: crear ticket. Fecha de alcance obligatoria.
export async function POST(request: Request) {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;

  const body = await request.json().catch(() => ({}));
  const title = String(body.title ?? "").trim();
  const spec = String(body.spec ?? "");
  const priority = (body.priority ?? "media") as TicketPriority;
  const dueAt = dueDateToTimestamp(String(body.due_date ?? ""));

  if (title.length < 3) return fail("El título debe tener al menos 3 caracteres");
  if (!TICKET_PRIORITIES.includes(priority)) return fail("Prioridad inválida");
  if (!dueAt) return fail("La fecha de alcance es obligatoria");
  if (new Date(dueAt) <= new Date()) return fail("La fecha de alcance tiene que ser futura");

  const { data, error } = await ctx.supabase
    .from("tickets")
    .insert({
      title,
      spec,
      priority,
      created_by: ctx.user.id,
      due_at: dueAt,
      original_due_at: dueAt,
    })
    .select(TICKET_COLUMNS)
    .single();
  if (error) return fail(error.message, 500);

  await logEvent(ctx.supabase, data.id, ctx.user.id, "creado", { to_status: "abierto" });
  return NextResponse.json({ data }, { status: 201 });
}
