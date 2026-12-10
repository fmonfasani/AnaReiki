"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  TICKET_STATUSES,
  STATUS_LABELS,
  SEMAFORO_LABELS,
  actionForDrop,
  canDo,
  semaforo,
  ticketCode,
  type Semaforo as SemaforoKind,
  type TicketStatus,
} from "@/lib/tickets/rules";
import type { Owner, Ticket } from "./types";
import { Semaforo, StatusBadge, PriorityLabel, fmtDate } from "./ui";
import CreateTicketModal from "./CreateTicketModal";
import TicketDetail from "./TicketDetail";
import MetricsPanel from "./MetricsPanel";

type View = "tablero" | "filas" | "metricas";

export default function TicketeraClient() {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [owners, setOwners] = useState<Owner[]>([]);
  const [me, setMe] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("tablero");
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [openInEdit, setOpenInEdit] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);

  // Filtros
  const [q, setQ] = useState("");
  const [fSemaforo, setFSemaforo] = useState<SemaforoKind | "">("");
  const [fAssignee, setFAssignee] = useState("");
  const [showClosed, setShowClosed] = useState(false);

  const load = useCallback(async () => {
    const res = await fetch("/api/admin/tickets");
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "No se pudieron cargar los tickets");
    } else {
      setTickets(json.data ?? []);
      setOwners(json.owners ?? []);
      setMe(json.me ?? "");
      setError(null);
      // Link de los mails: /admin/ticketera?t=<número> abre ese ticket.
      const n = Number(new URLSearchParams(window.location.search).get("t"));
      const linked = n ? (json.data as Ticket[]).find((t) => t.number === n) : undefined;
      if (linked) setOpenId(linked.id);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carga inicial desde la API
    load();
  }, [load]);

  // Recordar la vista elegida.
  useEffect(() => {
    const saved = localStorage.getItem("ticketera:view");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- preferencia guardada en el navegador
    if (saved === "tablero" || saved === "filas" || saved === "metricas") setView(saved);
  }, []);
  const changeView = (v: View) => {
    setView(v);
    localStorage.setItem("ticketera:view", v);
  };

  const ownerName = useCallback((id: string | null) => (id ? owners.find((o) => o.id === id)?.name ?? "—" : "Sin tomar"), [owners]);

  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return tickets.filter((t) => {
      if (!showClosed && t.status === "cerrado") return false;
      if (fSemaforo && semaforo(t) !== fSemaforo) return false;
      if (fAssignee === "__none" && t.assignee_id) return false;
      if (fAssignee && fAssignee !== "__none" && t.assignee_id !== fAssignee) return false;
      if (term && !`${ticketCode(t.number)} #${t.number} ${t.title}`.toLowerCase().includes(term)) return false;
      return true;
    });
  }, [tickets, q, fSemaforo, fAssignee, showClosed]);

  const counts = useMemo(() => {
    const c = { verde: 0, amarillo: 0, rojo: 0 };
    for (const t of tickets) if (t.status !== "cerrado" && t.status !== "finalizado") c[semaforo(t)]++;
    return c;
  }, [tickets]);

  const runAction = async (ticket: Ticket, action: string, reason?: string) => {
    const res = await fetch(`/api/admin/tickets/${ticket.id}/actions`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, reason }),
    });
    const json = await res.json();
    if (!res.ok) {
      setError(json.error || "No se pudo mover el ticket");
      return;
    }
    setTickets((prev) => prev.map((t) => (t.id === ticket.id ? json.data : t)));
  };

  const onDrop = (to: TicketStatus) => {
    const t = tickets.find((x) => x.id === dragId);
    setDragId(null);
    if (!t) return;
    const action = actionForDrop(t, to);
    if (!action) return;
    if (!canDo(action, t, me)) {
      setError(`No podés mover ${ticketCode(t.number)} a "${STATUS_LABELS[to]}": ${denyReason(action)}`);
      return;
    }
    if (action === "rechazar") {
      const reason = window.prompt(`¿Por qué rechazás la finalización de ${ticketCode(t.number)}?`);
      if (!reason || reason.trim().length < 5) {
        if (reason !== null) setError("El motivo del rechazo tiene que tener al menos 5 caracteres.");
        return;
      }
      runAction(t, action, reason.trim());
      return;
    }
    runAction(t, action);
  };

  const columns = showClosed ? TICKET_STATUSES : TICKET_STATUSES.filter((s) => s !== "cerrado");

  return (
    <div className="space-y-6">
      {/* Encabezado */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-bold text-gray-900">Ticketera</h1>
          <p className="mt-1 text-sm text-gray-500">Solo visible para owners.</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="hidden items-center gap-3 rounded-xl bg-white px-4 py-2 text-xs text-gray-600 shadow-sm ring-1 ring-gray-100 sm:flex">
            {(["rojo", "amarillo", "verde"] as const).map((s) => (
              <button key={s} onClick={() => setFSemaforo(fSemaforo === s ? "" : s)} className={`flex items-center gap-1.5 ${fSemaforo === s ? "font-semibold text-gray-900" : ""}`}>
                <span className={`h-2.5 w-2.5 rounded-full ${s === "rojo" ? "bg-red-500" : s === "amarillo" ? "bg-amber-400" : "bg-emerald-500"}`} />
                {counts[s]} {SEMAFORO_LABELS[s].toLowerCase()}
              </button>
            ))}
          </div>
          <button
            onClick={() => setCreating(true)}
            className="flex items-center gap-2 rounded-xl bg-pink-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-pink-700"
          >
            <span className="material-symbols-outlined text-xl">add</span>
            Nuevo ticket
          </button>
        </div>
      </div>

      {/* Barra de vista y filtros */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-xl bg-white p-1 shadow-sm ring-1 ring-gray-100">
          {(
            [
              ["tablero", "view_kanban", "Tablero"],
              ["filas", "table_rows", "Filas"],
              ["metricas", "monitoring", "Métricas"],
            ] as const
          ).map(([v, icon, label]) => (
            <button
              key={v}
              onClick={() => changeView(v)}
              className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm transition ${view === v ? "bg-pink-50 font-medium text-pink-700" : "text-gray-500 hover:text-gray-900"}`}
            >
              <span className="material-symbols-outlined text-lg">{icon}</span>
              {label}
            </button>
          ))}
        </div>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Buscar por título o TK-0001"
          className="w-56 rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm focus:border-pink-300 focus:outline-none focus:ring-2 focus:ring-pink-100"
        />
        <select value={fSemaforo} onChange={(e) => setFSemaforo(e.target.value as SemaforoKind | "")} className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm">
          <option value="">Todos los semáforos</option>
          <option value="verde">🟢 En tiempo</option>
          <option value="amarillo">🟡 En peligro</option>
          <option value="rojo">🔴 Atrasado</option>
        </select>
        <select value={fAssignee} onChange={(e) => setFAssignee(e.target.value)} className="rounded-xl border border-gray-200 bg-white px-3 py-2 text-sm">
          <option value="">Todos los responsables</option>
          <option value="__none">Sin tomar</option>
          {owners.map((o) => (
            <option key={o.id} value={o.id}>
              {o.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm text-gray-600">
          <input type="checkbox" checked={showClosed} onChange={(e) => setShowClosed(e.target.checked)} className="accent-pink-600" />
          Mostrar cerrados
        </label>
      </div>

      {error && (
        <div className="flex items-start justify-between gap-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          <span>{error}</span>
          <button onClick={() => setError(null)} className="material-symbols-outlined text-lg">
            close
          </button>
        </div>
      )}

      {loading ? (
        <p className="py-12 text-center text-gray-400">Cargando tickets…</p>
      ) : view === "metricas" ? (
        <MetricsPanel tickets={tickets} owners={owners} />
      ) : view === "tablero" ? (
        <div className="flex gap-4 overflow-x-auto pb-4">
          {columns.map((status) => {
            const col = filtered.filter((t) => t.status === status);
            return (
              <div
                key={status}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => onDrop(status)}
                className={`flex w-72 shrink-0 flex-col rounded-2xl bg-gray-100/70 p-3 ${dragId ? "ring-2 ring-dashed ring-pink-200" : ""}`}
              >
                <div className="mb-3 flex items-center justify-between px-1">
                  <StatusBadge status={status} />
                  <span className="text-xs text-gray-400">{col.length}</span>
                </div>
                <div className="flex min-h-24 flex-col gap-3">
                  {col.map((t) => (
                    <button
                      key={t.id}
                      draggable
                      onDragStart={() => setDragId(t.id)}
                      onDragEnd={() => setDragId(null)}
                      onClick={() => setOpenId(t.id)}
                      className="cursor-grab rounded-xl bg-white p-3 text-left shadow-sm ring-1 ring-gray-100 transition hover:shadow-md active:cursor-grabbing"
                    >
                      <div className="flex items-start gap-2">
                        <Semaforo ticket={t} />
                        <span className="line-clamp-2 flex-1 text-sm font-medium text-gray-900">{t.title}</span>
                      </div>
                      <div className="mt-3 flex items-center justify-between text-xs text-gray-500">
                        <span>
                          <span className="font-mono">{ticketCode(t.number)}</span> · <PriorityLabel priority={t.priority} />
                        </span>
                        <span title={t.due_changed ? `Fecha original: ${fmtDate(t.original_due_at)}` : undefined}>
                          {fmtDate(t.due_at)}
                          {t.due_changed && " *"}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-xs text-gray-400">{ownerName(t.assignee_id)}</div>
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-2xl bg-white shadow-sm ring-1 ring-gray-100">
          <table className="w-full text-sm">
            <thead className="border-b border-gray-100 text-left text-xs uppercase tracking-wide text-gray-400">
              <tr>
                <th className="px-4 py-3">Semáforo</th>
                <th className="px-4 py-3">N.º</th>
                <th className="px-4 py-3">Título</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3">Prioridad</th>
                <th className="px-4 py-3">Creó</th>
                <th className="px-4 py-3">Responsable</th>
                <th className="px-4 py-3">Alcance</th>
              </tr>
            </thead>
            <tbody>
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={8} className="px-4 py-10 text-center text-gray-400">
                    No hay tickets con estos filtros.
                  </td>
                </tr>
              )}
              {filtered.map((t) => (
                <tr key={t.id} onClick={() => setOpenId(t.id)} className="cursor-pointer border-b border-gray-50 last:border-0 hover:bg-pink-50/40">
                  <td className="px-4 py-3">
                    <Semaforo ticket={t} withLabel />
                  </td>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-xs text-gray-500">{ticketCode(t.number)}</td>
                  <td className="max-w-xs truncate px-4 py-3 font-medium text-gray-900">{t.title}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={t.status} />
                  </td>
                  <td className="px-4 py-3">
                    <PriorityLabel priority={t.priority} />
                  </td>
                  <td className="px-4 py-3 text-gray-600">{ownerName(t.created_by)}</td>
                  <td className="px-4 py-3 text-gray-600">{ownerName(t.assignee_id)}</td>
                  <td className="whitespace-nowrap px-4 py-3 text-gray-600">
                    {fmtDate(t.due_at)}
                    {t.due_changed && <span title={`Original: ${fmtDate(t.original_due_at)}`}> *</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {creating && (
        <CreateTicketModal
          owners={owners}
          me={me}
          onClose={() => setCreating(false)}
          onCreated={(t) => {
            setCreating(false);
            setTickets((prev) => [...prev, t]);
            setOpenInEdit(true);
            setOpenId(t.id);
          }}
        />
      )}

      {openId && (
        <TicketDetail
          key={openId}
          ticketId={openId}
          me={me}
          owners={owners}
          startInEdit={openInEdit}
          onClose={() => {
            setOpenId(null);
            setOpenInEdit(false);
          }}
          onChanged={(t) => setTickets((prev) => prev.map((x) => (x.id === t.id ? t : x)))}
          onDeleted={(id) => {
            setTickets((prev) => prev.filter((x) => x.id !== id));
            setOpenId(null);
          }}
        />
      )}
    </div>
  );
}

function denyReason(action: string) {
  switch (action) {
    case "finalizar":
    case "bloquear":
    case "desbloquear":
      return "solo lo puede hacer quien tomó el ticket.";
    case "cerrar":
    case "reabrir":
    case "rechazar":
      return "solo lo puede hacer quien creó el ticket.";
    case "tomar":
      return "ya tiene responsable.";
    default:
      return "movimiento no permitido.";
  }
}
