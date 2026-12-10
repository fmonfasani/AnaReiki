import { describe, it, expect } from "vitest";
import { canDo, nextStatus, actionForDrop, semaforo, dueDateToTimestamp, ticketCode, awaitingMe, type TicketLike } from "../rules";

const CREATOR = "u-creator";
const TAKER = "u-taker";
const OTHER = "u-other";

const base = (over: Partial<TicketLike> = {}): TicketLike => ({
  status: "abierto",
  created_by: CREATOR,
  assignee_id: null,
  created_at: "2026-12-01T00:00:00Z",
  due_at: "2026-12-11T00:00:00Z",
  original_due_at: "2026-12-11T00:00:00Z",
  due_changed: false,
  finished_at: null,
  ...over,
});

describe("permisos", () => {
  it("cualquier owner puede tomar un ticket abierto sin responsable", () => {
    expect(canDo("tomar", base(), OTHER)).toBe(true);
    expect(canDo("tomar", base({ status: "en_curso", assignee_id: TAKER }), OTHER)).toBe(false);
  });

  it("solo quien lo tomó lo finaliza", () => {
    const t = base({ status: "en_curso", assignee_id: TAKER });
    expect(canDo("finalizar", t, TAKER)).toBe(true);
    expect(canDo("finalizar", t, CREATOR)).toBe(false);
  });

  it("solo quien lo creó lo cierra y lo borra", () => {
    const t = base({ status: "finalizado", assignee_id: TAKER });
    expect(canDo("cerrar", t, CREATOR)).toBe(true);
    expect(canDo("cerrar", t, TAKER)).toBe(false);
    expect(canDo("borrar", t, CREATOR)).toBe(true);
    expect(canDo("borrar", t, TAKER)).toBe(false);
  });

  it("editan creador y responsable, nadie más", () => {
    const t = base({ status: "en_curso", assignee_id: TAKER });
    expect(canDo("editar", t, CREATOR)).toBe(true);
    expect(canDo("editar", t, TAKER)).toBe(true);
    expect(canDo("editar", t, OTHER)).toBe(false);
    expect(canDo("editar", { ...t, status: "cerrado" }, CREATOR)).toBe(false);
  });

  it("la fecha de alcance la mueve el responsable una sola vez", () => {
    const t = base({ status: "en_curso", assignee_id: TAKER });
    expect(canDo("cambiar_fecha", t, TAKER)).toBe(true);
    expect(canDo("cambiar_fecha", t, CREATOR)).toBe(false);
    expect(canDo("cambiar_fecha", { ...t, due_changed: true }, TAKER)).toBe(false);
  });

  it("reabrir vuelve a en_curso si tiene responsable, si no a abierto", () => {
    expect(nextStatus("reabrir", base({ assignee_id: TAKER }))).toBe("en_curso");
    expect(nextStatus("reabrir", base())).toBe("abierto");
  });

  it("el creador rechaza una finalización (vuelve a en curso); reabrir es solo para cerrados", () => {
    const t = base({ status: "finalizado", assignee_id: TAKER });
    expect(canDo("rechazar", t, CREATOR)).toBe(true);
    expect(canDo("rechazar", t, TAKER)).toBe(false);
    expect(nextStatus("rechazar", t)).toBe("en_curso");
    expect(canDo("reabrir", t, CREATOR)).toBe(false);
    expect(canDo("reabrir", { ...t, status: "cerrado" }, CREATOR)).toBe(true);
    expect(actionForDrop(t, "en_curso")).toBe("rechazar");
  });

  it("soltar en columnas traduce a la acción correcta", () => {
    expect(actionForDrop(base(), "en_curso")).toBe("tomar");
    expect(actionForDrop(base({ status: "bloqueado" }), "en_curso")).toBe("desbloquear");
    expect(actionForDrop(base({ status: "en_curso" }), "finalizado")).toBe("finalizar");
    expect(actionForDrop(base(), "abierto")).toBeNull();
  });
});

describe("semáforo", () => {
  // plazo 10 días → margen = max(2.5 días, 48 h) = 2.5 días
  it("verde con margen", () => {
    expect(semaforo(base(), new Date("2026-12-05T00:00:00Z"))).toBe("verde");
  });
  it("amarillo dentro del 25 % final", () => {
    expect(semaforo(base(), new Date("2026-12-09T00:00:00Z"))).toBe("amarillo");
  });
  it("rojo vencido y sin terminar", () => {
    expect(semaforo(base({ status: "en_curso" }), new Date("2026-12-12T00:00:00Z"))).toBe("rojo");
  });
  it("plazos cortos usan el mínimo de 48 h", () => {
    const t = base({ created_at: "2026-12-10T00:00:00Z", due_at: "2026-12-11T00:00:00Z" });
    expect(semaforo(t, new Date("2026-12-10T01:00:00Z"))).toBe("amarillo");
  });
  it("terminado queda fijo según si llegó a tiempo", () => {
    const late = base({ status: "finalizado", finished_at: "2026-12-12T00:00:00Z" });
    const ok = base({ status: "cerrado", finished_at: "2026-12-10T00:00:00Z" });
    expect(semaforo(late, new Date("2027-01-01"))).toBe("rojo");
    expect(semaforo(ok, new Date("2027-01-01"))).toBe("verde");
  });
});

describe("dueDateToTimestamp", () => {
  it("convierte al fin del día en Argentina", () => {
    expect(dueDateToTimestamp("2026-12-10")).toBe("2026-12-11T02:59:59.000Z");
    expect(dueDateToTimestamp("10/12/2026")).toBeNull();
  });
});

describe("numeración y pendientes", () => {
  it("formatea el número", () => {
    expect(ticketCode(7)).toBe("TK-0007");
    expect(ticketCode(12345)).toBe("TK-12345");
  });
  it("detecta qué espera a cada owner", () => {
    expect(awaitingMe(base({ status: "en_curso", assignee_id: TAKER }), TAKER)).toBe("trabajar");
    expect(awaitingMe(base({ status: "finalizado", assignee_id: TAKER }), CREATOR)).toBe("cerrar");
    expect(awaitingMe(base({ status: "finalizado", assignee_id: TAKER }), TAKER)).toBeNull();
  });
});
