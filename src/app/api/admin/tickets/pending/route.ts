import { NextResponse } from "next/server";
import { requireOwner, fail } from "@/lib/tickets/server";
import { awaitingMe, semaforo, type TicketLike } from "@/lib/tickets/rules";

// GET: cuántos tickets esperan una acción del owner logueado (contador del sidebar).
export async function GET() {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;

  const { data, error } = await ctx.supabase
    .from("tickets")
    .select("status, created_by, assignee_id, due_at, original_due_at, due_changed, created_at, finished_at")
    .in("status", ["abierto", "en_curso", "bloqueado", "finalizado"]);
  if (error) return fail(error.message, 500);

  const mine = (data as TicketLike[]).filter((t) => awaitingMe(t, ctx.user.id));
  return NextResponse.json({
    count: mine.length,
    rojo: mine.filter((t) => t.status !== "finalizado" && semaforo(t) === "rojo").length,
  });
}
