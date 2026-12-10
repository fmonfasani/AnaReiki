"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { canDo, nextStatus, ticketCode, STATUS_LABELS, TICKET_PRIORITIES, PRIORITY_LABELS, type TicketAction, type TicketPriority } from "@/lib/tickets/rules";
import { renderSpec } from "@/lib/tickets/markdown";
import type { Attachment, Owner, Ticket, TicketEvent } from "./types";
import { Semaforo, StatusBadge, PriorityLabel, fmtDate, fmtDateTime, todayInput } from "./ui";

type Props = {
  ticketId: string;
  me: string;
  owners: Owner[];
  startInEdit?: boolean;
  onClose: () => void;
  onChanged: (t: Ticket) => void;
  onDeleted: (id: string) => void;
};

const ACTION_BUTTONS: { action: TicketAction; label: string; icon: string; style: string }[] = [
  { action: "tomar", label: "Tomar ticket", icon: "back_hand", style: "bg-pink-600 text-white hover:bg-pink-700" },
  { action: "finalizar", label: "Marcar finalizado", icon: "task_alt", style: "bg-emerald-600 text-white hover:bg-emerald-700" },
  { action: "bloquear", label: "Bloquear", icon: "block", style: "bg-orange-50 text-orange-700 hover:bg-orange-100" },
  { action: "desbloquear", label: "Desbloquear", icon: "play_arrow", style: "bg-violet-50 text-violet-700 hover:bg-violet-100" },
  { action: "cerrar", label: "Cerrar ticket", icon: "lock", style: "bg-gray-800 text-white hover:bg-gray-900" },
  { action: "reabrir", label: "Reabrir", icon: "undo", style: "bg-sky-50 text-sky-700 hover:bg-sky-100" },
];

export default function TicketDetail({ ticketId, me, owners, startInEdit = false, onClose, onChanged, onDeleted }: Props) {
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [events, setEvents] = useState<TicketEvent[]>([]);
  const [attachments, setAttachments] = useState<Attachment[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [editing, setEditing] = useState(startInEdit);
  const [draft, setDraft] = useState({ title: "", spec: "", priority: "media" as TicketPriority });
  const [uploading, setUploading] = useState(false);
  const specRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [comment, setComment] = useState("");
  const [dueForm, setDueForm] = useState<{ date: string; reason: string } | null>(null);
  const [rejectReason, setRejectReason] = useState<string | null>(null);

  const name = useCallback((id: string | null) => (id ? owners.find((o) => o.id === id)?.name ?? "—" : "Sin tomar"), [owners]);

  const load = useCallback(async () => {
    const res = await fetch(`/api/admin/tickets/${ticketId}`);
    const json = await res.json();
    if (!res.ok) return setError(json.error || "No se pudo cargar el ticket");
    setTicket(json.data);
    setEvents(json.events);
    setAttachments(json.attachments);
    setDraft({ title: json.data.title, spec: json.data.spec, priority: json.data.priority });
  }, [ticketId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga del ticket desde la API
    load();
  }, [load]);

  const images = useMemo(() => Object.fromEntries(attachments.map((a) => [a.id, a.url])), [attachments]);
  const specHtml = useMemo(() => renderSpec(ticket?.spec ?? "", images), [ticket?.spec, images]);

  const apply = (t: Ticket) => {
    setTicket(t);
    onChanged(t);
  };

  const call = async (url: string, init: RequestInit) => {
    setBusy(true);
    setError(null);
    const res = await fetch(url, init);
    const json = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) {
      setError(json.error || "Error");
      return null;
    }
    return json;
  };

  const doAction = async (action: TicketAction) => {
    if (action === "cerrar" && !confirm("¿Cerrar el ticket?")) return;
    const json = await call(`/api/admin/tickets/${ticketId}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (json) {
      apply(json.data);
      load();
    }
  };

  const saveEdit = async () => {
    const json = await call(`/api/admin/tickets/${ticketId}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    if (json) {
      apply(json.data);
      setEditing(false);
      load();
    }
  };

  const changeDue = async () => {
    if (!dueForm) return;
    const json = await call(`/api/admin/tickets/${ticketId}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "cambiar_fecha", due_date: dueForm.date, reason: dueForm.reason }),
    });
    if (json) {
      apply(json.data);
      setDueForm(null);
      load();
    }
  };

  const reject = async () => {
    if (rejectReason === null) return;
    const json = await call(`/api/admin/tickets/${ticketId}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "rechazar", reason: rejectReason }),
    });
    if (json) {
      apply(json.data);
      setRejectReason(null);
      load();
    }
  };

  const sendComment = async () => {
    if (!comment.trim()) return;
    const json = await call(`/api/admin/tickets/${ticketId}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ body: comment }),
    });
    if (json) {
      setComment("");
      load();
    }
  };

  const remove = async () => {
    if (!confirm("¿Borrar el ticket definitivamente? Se borran también sus imágenes e historial.")) return;
    const json = await call(`/api/admin/tickets/${ticketId}`, { method: "DELETE" });
    if (json) onDeleted(ticketId);
  };

  // Subir imágenes (botón o pegar captura) e insertar la referencia en el cursor.
  const upload = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith("image/"));
    if (!imgs.length) return;
    setUploading(true);
    setError(null);
    for (const file of imgs) {
      const fd = new FormData();
      fd.append("file", file, file.name || "captura.png");
      const res = await fetch(`/api/admin/tickets/${ticketId}/attachments`, { method: "POST", body: fd });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "No se pudo subir la imagen");
        continue;
      }
      setAttachments((prev) => [...prev, { id: json.id, file_name: file.name, url: json.url }]);
      setDraft((d) => {
        const el = specRef.current;
        const pos = el ? el.selectionStart : d.spec.length;
        const insert = `\n${json.markdown}\n`;
        return { ...d, spec: d.spec.slice(0, pos) + insert + d.spec.slice(pos) };
      });
    }
    setUploading(false);
  };

  const onPaste = (e: React.ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files);
    if (files.some((f) => f.type.startsWith("image/"))) {
      e.preventDefault();
      upload(files);
    }
  };

  if (!ticket) {
    return (
      <Drawer onClose={onClose}>
        <p className="p-8 text-center text-gray-400">{error ?? "Cargando…"}</p>
      </Drawer>
    );
  }

  const canEdit = canDo("editar", ticket, me);
  const actions = ACTION_BUTTONS.filter((b) => canDo(b.action, ticket, me));

  return (
    <Drawer onClose={onClose}>
      {/* Cabecera */}
      <div className="sticky top-0 z-10 border-b border-gray-100 bg-white px-6 py-4">
        <div className="flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs text-gray-400">{ticketCode(ticket.number)}</p>
            {editing ? (
              <input value={draft.title} onChange={(e) => setDraft({ ...draft, title: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-200 px-2 py-1 text-lg font-semibold" />
            ) : (
              <h2 className="mt-1 text-lg font-semibold text-gray-900">{ticket.title}</h2>
            )}
          </div>
          <button onClick={onClose} className="material-symbols-outlined text-gray-400 hover:text-gray-700">
            close
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <StatusBadge status={ticket.status} />
          <Semaforo ticket={ticket} withLabel />
          {editing ? (
            <select value={draft.priority} onChange={(e) => setDraft({ ...draft, priority: e.target.value as TicketPriority })} className="rounded-lg border border-gray-200 px-2 py-0.5 text-xs">
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          ) : (
            <PriorityLabel priority={ticket.priority} />
          )}
        </div>
      </div>

      <div className="space-y-6 px-6 py-5">
        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        {/* Datos */}
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 rounded-xl bg-gray-50 p-4 text-sm">
          <Field label="Creó">{name(ticket.created_by)}</Field>
          <Field label="Responsable">{name(ticket.assignee_id)}</Field>
          <Field label="Fecha de alcance">
            {fmtDate(ticket.due_at)}
            {ticket.due_changed && <span className="block text-xs text-gray-400">Original: {fmtDate(ticket.original_due_at)}</span>}
          </Field>
          <Field label="Creado">{fmtDateTime(ticket.created_at)}</Field>
          {ticket.due_change_reason && (
            <div className="col-span-2">
              <dt className="text-xs text-gray-400">Motivo del cambio de fecha</dt>
              <dd className="text-gray-700">{ticket.due_change_reason}</dd>
            </div>
          )}
        </dl>

        {/* Acciones */}
        <div className="flex flex-wrap gap-2">
          {actions.map((b) => (
            <button key={b.action} disabled={busy} onClick={() => doAction(b.action)} className={`flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm font-medium transition disabled:opacity-50 ${b.style}`}>
              <span className="material-symbols-outlined text-lg">{b.icon}</span>
              {b.label}
              {b.action === "reabrir" && <span className="font-normal opacity-70">→ {STATUS_LABELS[nextStatus("reabrir", ticket)!]}</span>}
            </button>
          ))}
          {canDo("rechazar", ticket, me) && rejectReason === null && (
            <button onClick={() => setRejectReason("")} className="flex items-center gap-1.5 rounded-xl bg-red-50 px-3 py-2 text-sm font-medium text-red-700 hover:bg-red-100">
              <span className="material-symbols-outlined text-lg">assignment_return</span>
              Rechazar finalización
            </button>
          )}
          {canDo("cambiar_fecha", ticket, me) && !dueForm && (
            <button onClick={() => setDueForm({ date: "", reason: "" })} className="flex items-center gap-1.5 rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-800 hover:bg-amber-100">
              <span className="material-symbols-outlined text-lg">event_repeat</span>
              Cambiar fecha (1 vez)
            </button>
          )}
          {canEdit && !editing && (
            <button onClick={() => setEditing(true)} className="flex items-center gap-1.5 rounded-xl bg-gray-100 px-3 py-2 text-sm text-gray-700 hover:bg-gray-200">
              <span className="material-symbols-outlined text-lg">edit</span>
              Editar
            </button>
          )}
          {canDo("borrar", ticket, me) && (
            <button disabled={busy} onClick={remove} className="ml-auto flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-red-600 hover:bg-red-50">
              <span className="material-symbols-outlined text-lg">delete</span>
              Borrar
            </button>
          )}
        </div>

        {rejectReason !== null && (
          <div className="space-y-3 rounded-xl border border-red-200 bg-red-50/50 p-4">
            <p className="text-sm text-red-900">
              El ticket vuelve a <strong>en curso</strong> y {name(ticket.assignee_id)} recibe un aviso con el motivo.
            </p>
            <textarea rows={3} autoFocus placeholder="¿Qué falta o qué hay que corregir? (obligatorio)" value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button disabled={busy || rejectReason.trim().length < 5} onClick={reject} className="rounded-lg bg-red-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                Rechazar y devolver
              </button>
              <button onClick={() => setRejectReason(null)} className="rounded-lg px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">
                Cancelar
              </button>
            </div>
          </div>
        )}

        {dueForm && (
          <div className="space-y-3 rounded-xl border border-amber-200 bg-amber-50/50 p-4">
            <p className="text-sm text-amber-900">
              Podés cambiar la fecha de alcance <strong>una sola vez</strong>. Después queda fija.
            </p>
            <input type="date" min={todayInput()} value={dueForm.date} onChange={(e) => setDueForm({ ...dueForm, date: e.target.value })} className="rounded-lg border border-gray-200 px-3 py-2 text-sm" />
            <textarea rows={2} placeholder="Motivo (obligatorio)" value={dueForm.reason} onChange={(e) => setDueForm({ ...dueForm, reason: e.target.value })} className="w-full rounded-lg border border-gray-200 px-3 py-2 text-sm" />
            <div className="flex gap-2">
              <button disabled={busy || !dueForm.date || dueForm.reason.trim().length < 5} onClick={changeDue} className="rounded-lg bg-amber-600 px-3 py-1.5 text-sm font-medium text-white disabled:opacity-50">
                Confirmar nueva fecha
              </button>
              <button onClick={() => setDueForm(null)} className="rounded-lg px-3 py-1.5 text-sm text-gray-600 hover:bg-gray-100">
                Cancelar
              </button>
            </div>
          </div>
        )}

        {/* Especificación */}
        <section>
          <h3 className="mb-2 text-sm font-semibold text-gray-900">Especificación</h3>
          {editing ? (
            <div className="space-y-2">
              <textarea
                ref={specRef}
                rows={14}
                value={draft.spec}
                onChange={(e) => setDraft({ ...draft, spec: e.target.value })}
                onPaste={onPaste}
                className="w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-sm focus:border-pink-300 focus:outline-none focus:ring-2 focus:ring-pink-100"
              />
              <div className="flex flex-wrap items-center gap-3 text-xs text-gray-500">
                <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center gap-1 rounded-lg bg-gray-100 px-2.5 py-1.5 text-gray-700 hover:bg-gray-200">
                  <span className="material-symbols-outlined text-base">add_photo_alternate</span>
                  Subir imagen
                </button>
                <input
                  ref={fileRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  hidden
                  onChange={(e) => {
                    upload(Array.from(e.target.files ?? []));
                    e.target.value = "";
                  }}
                />
                <span>{uploading ? "Subiendo…" : "o pegá una captura con Ctrl+V · Markdown: # título, - lista, **negrita**"}</span>
              </div>
              <div className="flex gap-2 pt-1">
                <button disabled={busy || uploading} onClick={saveEdit} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-medium text-white hover:bg-pink-700 disabled:opacity-50">
                  Guardar
                </button>
                <button
                  onClick={() => {
                    setEditing(false);
                    setDraft({ title: ticket.title, spec: ticket.spec, priority: ticket.priority });
                  }}
                  className="rounded-xl px-4 py-2 text-sm text-gray-600 hover:bg-gray-100"
                >
                  Cancelar
                </button>
              </div>
            </div>
          ) : ticket.spec.trim() ? (
            <div
              className="space-y-2 text-sm leading-relaxed text-gray-700 [&_a]:text-pink-700 [&_a]:underline [&_code]:rounded [&_code]:bg-gray-100 [&_code]:px-1 [&_h3]:mt-3 [&_h3]:text-base [&_h3]:font-semibold [&_h4]:font-semibold [&_h5]:font-medium [&_ul]:list-disc [&_ul]:pl-5 [&_.ticket-img]:my-2 [&_.ticket-img]:max-h-96 [&_.ticket-img]:rounded-lg [&_.ticket-img]:ring-1 [&_.ticket-img]:ring-gray-200 [&_.ticket-img-missing]:text-xs [&_.ticket-img-missing]:text-gray-400"
              dangerouslySetInnerHTML={{ __html: specHtml }}
            />
          ) : (
            <p className="text-sm text-gray-400">Sin especificación.</p>
          )}
        </section>

        {/* Seguimiento */}
        <section>
          <h3 className="mb-3 text-sm font-semibold text-gray-900">Seguimiento</h3>
          <ol className="space-y-3 border-l-2 border-gray-100 pl-4">
            {events.map((ev) => (
              <li key={ev.id} className="relative text-sm">
                <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-pink-300" />
                <p className="text-gray-700">
                  <span className="font-medium">{name(ev.actor_id)}</span> {ev.kind === "asignado" ? `asignó el ticket a ${name(ev.body)}` : describeEvent(ev)}
                </p>
                {ev.body && ev.kind !== "editado" && ev.kind !== "asignado" && <p className={`mt-0.5 whitespace-pre-wrap ${ev.kind === "comentario" || ev.kind === "rechazado" ? "rounded-lg bg-gray-50 px-3 py-2 text-gray-700" : "text-xs text-gray-500"}`}>{ev.body}</p>}
                <p className="text-xs text-gray-400">{fmtDateTime(ev.created_at)}</p>
              </li>
            ))}
          </ol>
          <div className="mt-4 flex gap-2">
            <textarea rows={2} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="Agregar un comentario de seguimiento…" className="flex-1 rounded-xl border border-gray-200 px-3 py-2 text-sm" />
            <button disabled={busy || !comment.trim()} onClick={sendComment} className="self-end rounded-xl bg-gray-900 px-3 py-2 text-sm text-white disabled:opacity-40">
              Enviar
            </button>
          </div>
        </section>
      </div>
    </Drawer>
  );
}

function describeEvent(ev: TicketEvent) {
  switch (ev.kind) {
    case "creado":
      return "creó el ticket";
    case "tomado":
      return "tomó el ticket";
    case "asignado":
      return "asignó el ticket al crearlo";
    case "rechazado":
      return "rechazó la finalización → En curso";
    case "estado":
      return `cambió el estado: ${ev.from_status ? STATUS_LABELS[ev.from_status] : "—"} → ${ev.to_status ? STATUS_LABELS[ev.to_status] : "—"}`;
    case "fecha":
      return "cambió la fecha de alcance";
    case "editado":
      return `editó ${ev.body ?? "el ticket"}`;
    case "comentario":
      return "comentó";
    case "adjunto":
      return "adjuntó una imagen";
  }
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-gray-400">{label}</dt>
      <dd className="text-gray-800">{children}</dd>
    </div>
  );
}

function Drawer({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/20" onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} className="h-full w-full max-w-2xl overflow-y-auto bg-white shadow-2xl">
        {children}
      </aside>
    </div>
  );
}
