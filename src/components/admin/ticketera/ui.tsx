import { SEMAFORO_LABELS, STATUS_LABELS, PRIORITY_LABELS, semaforo, type TicketPriority, type TicketStatus } from "@/lib/tickets/rules";
import type { Ticket } from "./types";

const SEMAFORO_DOT = {
  verde: "bg-emerald-500",
  amarillo: "bg-amber-400",
  rojo: "bg-red-500",
} as const;

const SEMAFORO_PILL = {
  verde: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  amarillo: "bg-amber-50 text-amber-800 ring-amber-200",
  rojo: "bg-red-50 text-red-700 ring-red-200",
} as const;

export function Semaforo({ ticket, withLabel = false }: { ticket: Ticket; withLabel?: boolean }) {
  const s = semaforo(ticket);
  if (!withLabel) {
    return <span title={SEMAFORO_LABELS[s]} aria-label={SEMAFORO_LABELS[s]} className={`inline-block h-3 w-3 shrink-0 rounded-full ${SEMAFORO_DOT[s]}`} />;
  }
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ${SEMAFORO_PILL[s]}`}>
      <span className={`h-2 w-2 rounded-full ${SEMAFORO_DOT[s]}`} />
      {SEMAFORO_LABELS[s]}
    </span>
  );
}

const STATUS_STYLE: Record<TicketStatus, string> = {
  abierto: "bg-sky-50 text-sky-700",
  en_curso: "bg-violet-50 text-violet-700",
  bloqueado: "bg-orange-50 text-orange-700",
  finalizado: "bg-emerald-50 text-emerald-700",
  cerrado: "bg-gray-100 text-gray-600",
};

export function StatusBadge({ status }: { status: TicketStatus }) {
  return <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_STYLE[status]}`}>{STATUS_LABELS[status]}</span>;
}

const PRIORITY_STYLE: Record<TicketPriority, string> = {
  baja: "text-gray-500",
  media: "text-sky-600",
  alta: "text-orange-600",
  urgente: "text-red-600 font-semibold",
};

export function PriorityLabel({ priority }: { priority: TicketPriority }) {
  return <span className={`text-xs ${PRIORITY_STYLE[priority]}`}>{PRIORITY_LABELS[priority]}</span>;
}

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

export const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZone: "America/Argentina/Buenos_Aires" });

/** "YYYY-MM-DD" de hoy en Argentina, para el mínimo del input de fecha. */
export function todayInput() {
  return new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
}
