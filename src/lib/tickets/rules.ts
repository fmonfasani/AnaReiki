// Reglas de la ticketera. Puras (sin I/O) para poder testearlas y usarlas
// igual en la API (que es la que manda) y en la UI (que solo muestra botones).

export const TICKET_STATUSES = ["abierto", "en_curso", "bloqueado", "finalizado", "cerrado"] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const TICKET_PRIORITIES = ["baja", "media", "alta", "urgente"] as const;
export type TicketPriority = (typeof TICKET_PRIORITIES)[number];

export const STATUS_LABELS: Record<TicketStatus, string> = {
  abierto: "Abierto",
  en_curso: "En curso",
  bloqueado: "Bloqueado",
  finalizado: "Finalizado",
  cerrado: "Cerrado",
};

export const PRIORITY_LABELS: Record<TicketPriority, string> = {
  baja: "Baja",
  media: "Media",
  alta: "Alta",
  urgente: "Urgente",
};

export type TicketLike = {
  status: TicketStatus;
  created_by: string;
  assignee_id: string | null;
  due_at: string;
  original_due_at: string;
  due_changed: boolean;
  created_at: string;
  finished_at: string | null;
};

export type TicketAction =
  | "tomar"
  | "bloquear"
  | "desbloquear"
  | "finalizar"
  | "rechazar"
  | "cerrar"
  | "reabrir"
  | "cambiar_fecha"
  | "editar"
  | "borrar";

const isCreator = (t: TicketLike, userId: string) => t.created_by === userId;
const isAssignee = (t: TicketLike, userId: string) => t.assignee_id === userId;

/** ¿Puede este owner ejecutar la acción sobre el ticket? */
export function canDo(action: TicketAction, t: TicketLike, userId: string): boolean {
  switch (action) {
    case "tomar":
      return t.status === "abierto" && t.assignee_id === null;
    case "bloquear":
      return isAssignee(t, userId) && t.status === "en_curso";
    case "desbloquear":
      return isAssignee(t, userId) && t.status === "bloqueado";
    case "finalizar":
      // Solo quien lo tomó marca que está terminado.
      return isAssignee(t, userId) && (t.status === "en_curso" || t.status === "bloqueado");
    case "rechazar":
      // Quien lo creó puede devolver un ticket finalizado (con motivo) en vez de cerrarlo.
      return isCreator(t, userId) && t.status === "finalizado" && t.assignee_id !== null;
    case "cerrar":
      // Solo quien lo creó lo cierra.
      return isCreator(t, userId) && t.status !== "cerrado";
    case "reabrir":
      return isCreator(t, userId) && t.status === "cerrado";
    case "cambiar_fecha":
      // Quien lo tomó puede mover la fecha de alcance UNA sola vez.
      return (
        isAssignee(t, userId) &&
        !t.due_changed &&
        (t.status === "en_curso" || t.status === "bloqueado")
      );
    case "editar":
      return (isCreator(t, userId) || isAssignee(t, userId)) && t.status !== "cerrado";
    case "borrar":
      return isCreator(t, userId);
  }
}

/** Estado resultante de una acción de estado. */
export function nextStatus(action: TicketAction, t: TicketLike): TicketStatus | null {
  switch (action) {
    case "tomar":
    case "desbloquear":
    case "rechazar":
      return "en_curso";
    case "bloquear":
      return "bloqueado";
    case "finalizar":
      return "finalizado";
    case "cerrar":
      return "cerrado";
    case "reabrir":
      return t.assignee_id ? "en_curso" : "abierto";
    default:
      return null;
  }
}

/** Destino al soltar una tarjeta en otra columna del tablero → acción equivalente. */
export function actionForDrop(t: TicketLike, to: TicketStatus): TicketAction | null {
  if (t.status === to) return null;
  if (to === "en_curso") {
    if (t.status === "abierto") return "tomar";
    if (t.status === "bloqueado") return "desbloquear";
    if (t.status === "finalizado") return "rechazar";
    return "reabrir";
  }
  if (to === "bloqueado") return "bloquear";
  if (to === "finalizado") return "finalizar";
  if (to === "cerrado") return "cerrar";
  if (to === "abierto") return "reabrir";
  return null;
}

// ---------------------------------------------------------------------------
// Semáforo
// ---------------------------------------------------------------------------

export type Semaforo = "verde" | "amarillo" | "rojo";

export const SEMAFORO_LABELS: Record<Semaforo, string> = {
  verde: "En tiempo",
  amarillo: "En peligro",
  rojo: "Atrasado",
};

const HOUR = 3_600_000;
/** Margen de "en peligro": lo que sea mayor entre el 25 % del plazo y 48 h. */
export const WARNING_RATIO = 0.25;
export const WARNING_MIN_MS = 48 * HOUR;

export function semaforo(t: TicketLike, now: Date = new Date()): Semaforo {
  const due = new Date(t.due_at).getTime();

  // Ya terminado: queda fijo según si se terminó a tiempo.
  if (t.status === "finalizado" || t.status === "cerrado") {
    const end = t.finished_at ? new Date(t.finished_at).getTime() : now.getTime();
    return end <= due ? "verde" : "rojo";
  }

  const nowMs = now.getTime();
  if (nowMs > due) return "rojo";

  const total = Math.max(due - new Date(t.created_at).getTime(), 0);
  const margin = Math.max(total * WARNING_RATIO, WARNING_MIN_MS);
  return due - nowMs <= margin ? "amarillo" : "verde";
}

/** Fecha "YYYY-MM-DD" del input → fin de ese día en Argentina (UTC-3). */
export function dueDateToTimestamp(date: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const ts = new Date(`${date}T23:59:59-03:00`);
  return Number.isNaN(ts.getTime()) ? null : ts.toISOString();
}

// ---------------------------------------------------------------------------
// Numeración y pendientes
// ---------------------------------------------------------------------------

/** Número visible del ticket: 1 → "TK-0001". */
export function ticketCode(n: number): string {
  return `TK-${String(n).padStart(4, "0")}`;
}

/** ¿El ticket espera una acción de este owner? (para el contador del sidebar y el resumen diario) */
export function awaitingMe(t: TicketLike, userId: string): "trabajar" | "cerrar" | null {
  if (t.assignee_id === userId && (t.status === "en_curso" || t.status === "bloqueado")) return "trabajar";
  if (t.created_by === userId && t.status === "finalizado") return "cerrar";
  return null;
}
