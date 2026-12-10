import { semaforo, type Semaforo, type TicketLike } from "./rules";

export type MetricTicket = TicketLike & { taken_at: string | null };

export type TicketMetrics = {
  total: number;
  abiertos: number; // no terminados (abierto, en curso, bloqueado)
  terminados: number; // finalizados o cerrados
  /** % de terminados a tiempo (finished_at <= due_at). null si no hay terminados. */
  cumplimiento: number | null;
  /** Promedio en horas de creación → toma. */
  horasHastaTomar: number | null;
  /** Promedio en horas de toma → finalización. */
  horasHastaFinalizar: number | null;
  /** Tickets que usaron su único cambio de fecha. */
  fechasCambiadas: number;
  /** Corrimiento promedio en días de los que cambiaron fecha. */
  diasCorrimiento: number | null;
  semaforoAbiertos: Record<Semaforo, number>;
  /** Carga actual por responsable (solo tickets no terminados). */
  carga: { assignee_id: string | null; total: number; semaforo: Record<Semaforo, number> }[];
};

const HOUR = 3_600_000;
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
const ms = (iso: string) => new Date(iso).getTime();
const emptySem = (): Record<Semaforo, number> => ({ verde: 0, amarillo: 0, rojo: 0 });

export function computeMetrics(tickets: MetricTicket[], now: Date = new Date()): TicketMetrics {
  const done = tickets.filter((t) => t.status === "finalizado" || t.status === "cerrado");
  const open = tickets.filter((t) => t.status !== "finalizado" && t.status !== "cerrado");

  const doneWithDate = done.filter((t) => t.finished_at);
  const onTime = doneWithDate.filter((t) => ms(t.finished_at!) <= ms(t.due_at)).length;

  const toTake = tickets.filter((t) => t.taken_at).map((t) => (ms(t.taken_at!) - ms(t.created_at)) / HOUR);
  const toFinish = done
    .filter((t) => t.taken_at && t.finished_at)
    .map((t) => (ms(t.finished_at!) - ms(t.taken_at!)) / HOUR);

  const changed = tickets.filter((t) => t.due_changed);
  const shifts = changed.map((t) => (ms(t.due_at) - ms(t.original_due_at)) / (24 * HOUR));

  const semaforoAbiertos = emptySem();
  const byAssignee = new Map<string | null, { total: number; semaforo: Record<Semaforo, number> }>();
  for (const t of open) {
    const s = semaforo(t, now);
    semaforoAbiertos[s]++;
    const row = byAssignee.get(t.assignee_id) ?? { total: 0, semaforo: emptySem() };
    row.total++;
    row.semaforo[s]++;
    byAssignee.set(t.assignee_id, row);
  }

  const round = (x: number | null, d = 1) => (x === null ? null : Math.round(x * 10 ** d) / 10 ** d);

  return {
    total: tickets.length,
    abiertos: open.length,
    terminados: done.length,
    cumplimiento: doneWithDate.length ? Math.round((onTime / doneWithDate.length) * 100) : null,
    horasHastaTomar: round(avg(toTake)),
    horasHastaFinalizar: round(avg(toFinish)),
    fechasCambiadas: changed.length,
    diasCorrimiento: round(avg(shifts)),
    semaforoAbiertos,
    carga: [...byAssignee.entries()]
      .map(([assignee_id, v]) => ({ assignee_id, ...v }))
      .sort((a, b) => b.total - a.total),
  };
}

/** Horas → texto corto ("5 h", "2,5 días"). */
export function fmtDuration(hours: number | null): string {
  if (hours === null) return "—";
  if (hours < 48) return `${hours.toLocaleString("es-AR", { maximumFractionDigits: 1 })} h`;
  return `${(hours / 24).toLocaleString("es-AR", { maximumFractionDigits: 1 })} días`;
}
