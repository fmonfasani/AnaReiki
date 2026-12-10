// Avisos por mail de la ticketera (Resend, vía src/lib/email.ts).
// Nunca rompen la operación: si el mail falla se loguea y se sigue.

import { createServiceClient } from "@/lib/supabase/service";
import { sendLayoutEmail } from "@/lib/email";
import { SEMAFORO_LABELS, STATUS_LABELS, awaitingMe, semaforo, ticketCode, type Semaforo, type TicketLike } from "./rules";

const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://anamurat.online";
const link = (path = "") => `${SITE}/admin/ticketera${path}`;

const esc = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

type Owner = { id: string; name: string; email: string };
export type NotifyTicket = TicketLike & { id: string; number: number; title: string };

async function getOwners(): Promise<Map<string, Owner>> {
  const { data } = await createServiceClient().from("profiles").select("id, full_name, email").eq("role", "owner");
  return new Map((data ?? []).map((o) => [o.id, { id: o.id, name: o.full_name || o.email, email: o.email }]));
}

function card(t: NotifyTicket, extra = "") {
  return `
    <div style="background:white;padding:20px;border-radius:12px;border:1px solid #f3e8e5;margin:16px 0;">
      <p style="margin:0;color:#8b7a7d;font-size:13px;">${ticketCode(t.number)} · ${STATUS_LABELS[t.status]}</p>
      <p style="margin:6px 0 0;font-weight:600;color:#4a3b3e;font-size:16px;">${esc(t.title)}</p>
      ${extra}
    </div>
    <p><a href="${link(`?t=${t.number}`)}" style="display:inline-block;background:#db2777;color:white;padding:10px 18px;border-radius:10px;text-decoration:none;font-size:14px;">Ver ticket</a></p>`;
}

export type TicketNotice =
  | { kind: "asignado" }
  | { kind: "tomado" }
  | { kind: "finalizado" }
  | { kind: "rechazado"; reason: string }
  | { kind: "cerrado" }
  | { kind: "fecha"; reason: string }
  | { kind: "comentario"; body: string };

/** Manda el aviso a creador y/o responsable, nunca a quien hizo la acción. */
export async function notifyTicket(t: NotifyTicket, actorId: string, notice: TicketNotice) {
  try {
    const owners = await getOwners();
    const actor = owners.get(actorId)?.name ?? "Un owner";
    const code = ticketCode(t.number);

    let to: (string | null)[] = [];
    let subject = "";
    let html = "";

    switch (notice.kind) {
      case "asignado":
        to = [t.assignee_id];
        subject = `${code} te fue asignado`;
        html = `<p>${esc(actor)} te asignó un ticket. Fecha de alcance: <strong>${new Date(t.due_at).toLocaleDateString("es-AR")}</strong>.</p>`;
        break;
      case "tomado":
        to = [t.created_by];
        subject = `${code}: ${actor} tomó tu ticket`;
        html = `<p>${esc(actor)} tomó tu ticket y ya está en curso.</p>`;
        break;
      case "finalizado":
        to = [t.created_by];
        subject = `${code} está finalizado: revisalo y cerralo`;
        html = `<p>${esc(actor)} marcó tu ticket como <strong>finalizado</strong>. Revisalo: podés cerrarlo o rechazar la finalización.</p>`;
        break;
      case "rechazado":
        to = [t.assignee_id];
        subject = `${code}: finalización rechazada`;
        html = `<p>${esc(actor)} rechazó la finalización y el ticket volvió a <strong>en curso</strong>.</p><p><strong>Motivo:</strong> ${esc(notice.reason)}</p>`;
        break;
      case "cerrado":
        to = [t.assignee_id];
        subject = `${code} fue cerrado`;
        html = `<p>${esc(actor)} cerró el ticket.</p>`;
        break;
      case "fecha":
        to = [t.created_by];
        subject = `${code}: cambió la fecha de alcance`;
        html = `<p>${esc(actor)} movió la fecha de alcance al <strong>${new Date(t.due_at).toLocaleDateString("es-AR")}</strong> (era el ${new Date(t.original_due_at).toLocaleDateString("es-AR")}).</p><p><strong>Motivo:</strong> ${esc(notice.reason)}</p>`;
        break;
      case "comentario":
        to = [t.created_by, t.assignee_id];
        subject = `${code}: nuevo comentario de ${actor}`;
        html = `<p>${esc(actor)} comentó:</p><blockquote style="border-left:3px solid #f9a8d4;margin:0;padding:4px 12px;color:#4a3b3e;white-space:pre-wrap;">${esc(notice.body)}</blockquote>`;
        break;
    }

    const recipients = [...new Set(to.filter((id): id is string => !!id && id !== actorId))]
      .map((id) => owners.get(id))
      .filter((o): o is Owner => !!o?.email);

    await Promise.all(recipients.map((o) => sendLayoutEmail(o.email, subject, `<h2 style="color:#4a3b3e;">${esc(subject)}</h2>${html}${card(t)}`)));
  } catch (err) {
    console.error("[ticketera] aviso por mail falló:", err);
  }
}

// ---------------------------------------------------------------------------
// Resumen diario (lo dispara el cron de /api/reminders)
// ---------------------------------------------------------------------------

const SEM_EMOJI: Record<Semaforo, string> = { verde: "🟢", amarillo: "🟡", rojo: "🔴" };

export async function runTicketDigest(now: Date = new Date()) {
  const svc = createServiceClient();
  const { data: tickets, error } = await svc
    .from("tickets")
    .select("id, number, title, status, created_by, assignee_id, due_at, original_due_at, due_changed, created_at, finished_at, alerted_semaforo")
    .neq("status", "cerrado");
  if (error) throw error;

  const owners = await getOwners();
  const list = (tickets ?? []) as (NotifyTicket & { alerted_semaforo: Semaforo | null })[];

  // Tickets que cambiaron a amarillo/rojo desde el último aviso.
  const changed = new Set<string>();
  for (const t of list) {
    if (t.status === "finalizado") continue;
    const s = semaforo(t, now);
    const alert = s === "verde" ? null : s;
    if (alert !== t.alerted_semaforo) {
      if (alert) changed.add(t.id);
      await svc.from("tickets").update({ alerted_semaforo: alert }).eq("id", t.id);
    }
  }

  const row = (t: NotifyTicket) => {
    const s = semaforo(t, now);
    const isNew = changed.has(t.id) ? ` <strong style="color:#db2777;">(${SEMAFORO_LABELS[s].toLowerCase()} desde hoy)</strong>` : "";
    return `<li style="margin:6px 0;">${SEM_EMOJI[s]} <a href="${link(`?t=${t.number}`)}" style="color:#4a3b3e;">${ticketCode(t.number)} — ${esc(t.title)}</a> · vence ${new Date(t.due_at).toLocaleDateString("es-AR")}${isNew}</li>`;
  };
  const section = (title: string, items: NotifyTicket[]) =>
    items.length ? `<h3 style="color:#4a3b3e;margin:20px 0 6px;">${title}</h3><ul style="padding-left:18px;margin:0;">${items.map(row).join("")}</ul>` : "";

  const unassigned = list.filter((t) => t.status === "abierto" && !t.assignee_id);
  let sent = 0;

  for (const owner of owners.values()) {
    if (!owner.email) continue;
    const toWork = list.filter((t) => awaitingMe(t, owner.id) === "trabajar");
    const toClose = list.filter((t) => awaitingMe(t, owner.id) === "cerrar");
    const mineAtRisk = list.filter(
      (t) => t.created_by === owner.id && t.status !== "finalizado" && t.assignee_id !== owner.id && semaforo(t, now) !== "verde",
    );

    const body =
      section("Para trabajar (tomados por vos)", toWork) +
      section("Esperan tu cierre (finalizados)", toClose) +
      section("Tus tickets en riesgo", mineAtRisk) +
      section("Sin tomar", unassigned);

    // Se manda solo si hay algo urgente o que espera una acción.
    const hasUrgent =
      toClose.length > 0 ||
      [...toWork, ...mineAtRisk].some((t) => semaforo(t, now) !== "verde") ||
      [...toWork, ...mineAtRisk, ...unassigned].some((t) => changed.has(t.id));
    if (!body || !hasUrgent) continue;

    const res = await sendLayoutEmail(
      owner.email,
      "Ticketera: resumen del día",
      `<h2 style="color:#4a3b3e;">Resumen de la ticketera</h2>${body}<p style="margin-top:20px;"><a href="${link()}" style="color:#db2777;">Abrir la ticketera</a></p>`,
    );
    if (res.success) sent++;
  }

  return { tickets: list.length, cambiosSemaforo: changed.size, mails: sent };
}
