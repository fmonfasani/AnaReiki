"use client";

import { useMemo } from "react";
import { computeMetrics, fmtDuration } from "@/lib/tickets/metrics";
import type { Owner, Ticket } from "./types";

export default function MetricsPanel({ tickets, owners }: { tickets: Ticket[]; owners: Owner[] }) {
  const m = useMemo(() => computeMetrics(tickets), [tickets]);
  const name = (id: string | null) => (id ? owners.find((o) => o.id === id)?.name ?? "—" : "Sin tomar");
  const maxLoad = Math.max(1, ...m.carga.map((c) => c.total));

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <Kpi
          label="Cumplimiento a tiempo"
          value={m.cumplimiento === null ? "—" : `${m.cumplimiento} %`}
          hint={`${m.terminados} terminados`}
          tone={m.cumplimiento === null ? "neutral" : m.cumplimiento >= 80 ? "good" : m.cumplimiento >= 50 ? "warn" : "bad"}
        />
        <Kpi label="Creación → toma" value={fmtDuration(m.horasHastaTomar)} hint="promedio" />
        <Kpi label="Toma → finalización" value={fmtDuration(m.horasHastaFinalizar)} hint="promedio" />
        <Kpi
          label="Fechas cambiadas"
          value={String(m.fechasCambiadas)}
          hint={m.diasCorrimiento === null ? "ninguna" : `${m.diasCorrimiento.toLocaleString("es-AR")} días de corrimiento promedio`}
          tone={m.fechasCambiadas ? "warn" : "neutral"}
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
          <h3 className="text-sm font-semibold text-gray-900">Semáforo de tickets abiertos</h3>
          <p className="mb-4 text-xs text-gray-400">{m.abiertos} abiertos en total</p>
          <div className="space-y-3">
            {(
              [
                ["rojo", "Atrasados", "bg-red-500"],
                ["amarillo", "En peligro", "bg-amber-400"],
                ["verde", "En tiempo", "bg-emerald-500"],
              ] as const
            ).map(([k, label, color]) => (
              <div key={k}>
                <div className="mb-1 flex justify-between text-sm">
                  <span className="text-gray-600">{label}</span>
                  <span className="font-medium text-gray-900">{m.semaforoAbiertos[k]}</span>
                </div>
                <div className="h-2 rounded-full bg-gray-100">
                  <div className={`h-2 rounded-full ${color}`} style={{ width: `${m.abiertos ? (m.semaforoAbiertos[k] / m.abiertos) * 100 : 0}%` }} />
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100 lg:col-span-2">
          <h3 className="text-sm font-semibold text-gray-900">Carga actual por responsable</h3>
          <p className="mb-4 text-xs text-gray-400">Tickets no terminados, por color de semáforo</p>
          {m.carga.length === 0 ? (
            <p className="py-6 text-center text-sm text-gray-400">No hay tickets abiertos.</p>
          ) : (
            <div className="space-y-3">
              {m.carga.map((c) => (
                <div key={c.assignee_id ?? "none"} className="flex items-center gap-3 text-sm">
                  <span className="w-36 shrink-0 truncate text-gray-700">{name(c.assignee_id)}</span>
                  <div className="flex h-5 flex-1 overflow-hidden rounded-md bg-gray-50" style={{ maxWidth: `${(c.total / maxLoad) * 100}%` }}>
                    {(["rojo", "amarillo", "verde"] as const).map((k) =>
                      c.semaforo[k] ? (
                        <div
                          key={k}
                          title={`${c.semaforo[k]} ${k}`}
                          className={k === "rojo" ? "bg-red-500" : k === "amarillo" ? "bg-amber-400" : "bg-emerald-500"}
                          style={{ width: `${(c.semaforo[k] / c.total) * 100}%` }}
                        />
                      ) : null,
                    )}
                  </div>
                  <span className="w-6 text-right font-medium text-gray-900">{c.total}</span>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

const TONES = {
  good: "text-emerald-600",
  warn: "text-amber-600",
  bad: "text-red-600",
  neutral: "text-gray-900",
} as const;

function Kpi({ label, value, hint, tone = "neutral" }: { label: string; value: string; hint?: string; tone?: keyof typeof TONES }) {
  return (
    <div className="rounded-2xl bg-white p-5 shadow-sm ring-1 ring-gray-100">
      <p className="text-xs text-gray-500">{label}</p>
      <p className={`mt-1 text-2xl font-bold ${TONES[tone]}`}>{value}</p>
      {hint && <p className="mt-1 text-xs text-gray-400">{hint}</p>}
    </div>
  );
}
