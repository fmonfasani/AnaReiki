"use client";

import { useState } from "react";
import { TICKET_PRIORITIES, PRIORITY_LABELS, type TicketPriority } from "@/lib/tickets/rules";
import type { Owner, Ticket } from "./types";
import { todayInput } from "./ui";

type Props = { owners: Owner[]; me: string; onClose: () => void; onCreated: (t: Ticket) => void };

export default function CreateTicketModal({ owners, me, onClose, onCreated }: Props) {
  const [title, setTitle] = useState("");
  const [spec, setSpec] = useState("");
  const [priority, setPriority] = useState<TicketPriority>("media");
  const [dueDate, setDueDate] = useState("");
  const [assignee, setAssignee] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const res = await fetch("/api/admin/tickets", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, spec, priority, due_date: dueDate, assignee_id: assignee || null }),
    });
    const json = await res.json();
    setSaving(false);
    if (!res.ok) return setError(json.error || "No se pudo crear el ticket");
    onCreated(json.data);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 p-4" onClick={onClose}>
      <form onSubmit={submit} onClick={(e) => e.stopPropagation()} className="w-full max-w-xl space-y-4 rounded-2xl bg-white p-6 shadow-xl">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-xl font-bold text-gray-900">Nuevo ticket</h2>
          <button type="button" onClick={onClose} className="material-symbols-outlined text-gray-400 hover:text-gray-700">
            close
          </button>
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-gray-700">Título</span>
          <input required minLength={3} maxLength={200} value={title} onChange={(e) => setTitle(e.target.value)} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm focus:border-pink-300 focus:outline-none focus:ring-2 focus:ring-pink-100" />
        </label>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-gray-700">Especificación</span>
          <textarea
            rows={7}
            value={spec}
            onChange={(e) => setSpec(e.target.value)}
            placeholder={"# Qué se necesita\n- ...\n\n# Criterio de aceptación\n- ..."}
            className="w-full rounded-xl border border-gray-200 px-3 py-2 font-mono text-sm focus:border-pink-300 focus:outline-none focus:ring-2 focus:ring-pink-100"
          />
          <span className="text-xs text-gray-400">Al crearlo se abre en modo edición: ahí podés pegar capturas (Ctrl+V) o subir imágenes.</span>
        </label>

        <div className="grid grid-cols-2 gap-4">
          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Prioridad</span>
            <select value={priority} onChange={(e) => setPriority(e.target.value as TicketPriority)} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm">
              {TICKET_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {PRIORITY_LABELS[p]}
                </option>
              ))}
            </select>
          </label>
          <label className="block space-y-1">
            <span className="text-sm font-medium text-gray-700">Fecha de alcance</span>
            <input required type="date" min={todayInput()} value={dueDate} onChange={(e) => setDueDate(e.target.value)} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm" />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="text-sm font-medium text-gray-700">Responsable</span>
          <select value={assignee} onChange={(e) => setAssignee(e.target.value)} className="w-full rounded-xl border border-gray-200 px-3 py-2 text-sm">
            <option value="">Sin asignar (lo toma quien pueda)</option>
            {owners.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
                {o.id === me ? " (yo)" : ""}
              </option>
            ))}
          </select>
          {assignee && <span className="text-xs text-gray-400">Arranca en curso y le llega un aviso por mail.</span>}
        </label>

        {error && <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}

        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="rounded-xl px-4 py-2 text-sm text-gray-600 hover:bg-gray-100">
            Cancelar
          </button>
          <button disabled={saving} className="rounded-xl bg-pink-600 px-4 py-2 text-sm font-medium text-white hover:bg-pink-700 disabled:opacity-50">
            {saving ? "Creando…" : "Crear ticket"}
          </button>
        </div>
      </form>
    </div>
  );
}
