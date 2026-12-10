import { describe, it, expect } from "vitest";
import { computeMetrics, fmtDuration, type MetricTicket } from "../metrics";

const t = (over: Partial<MetricTicket>): MetricTicket => ({
  status: "abierto",
  created_by: "c",
  assignee_id: null,
  created_at: "2026-12-01T00:00:00Z",
  due_at: "2026-12-11T00:00:00Z",
  original_due_at: "2026-12-11T00:00:00Z",
  due_changed: false,
  finished_at: null,
  taken_at: null,
  ...over,
});

const NOW = new Date("2026-12-05T00:00:00Z");

describe("computeMetrics", () => {
  const tickets = [
    // a tiempo: tomado a las 10 h, finalizado 20 h después
    t({ status: "cerrado", assignee_id: "a", taken_at: "2026-12-01T10:00:00Z", finished_at: "2026-12-02T06:00:00Z" }),
    // tarde, con fecha corrida 2 días
    t({
      status: "finalizado",
      assignee_id: "a",
      taken_at: "2026-12-01T02:00:00Z",
      finished_at: "2026-12-14T02:00:00Z",
      due_at: "2026-12-13T00:00:00Z",
      due_changed: true,
    }),
    // abiertos
    t({ status: "en_curso", assignee_id: "b", taken_at: "2026-12-01T06:00:00Z" }),
    t({ status: "en_curso", assignee_id: "b", taken_at: "2026-12-01T00:00:00Z", due_at: "2026-12-04T00:00:00Z" }), // rojo
    t({}),
  ];
  const m = computeMetrics(tickets, NOW);

  it("cuenta totales y cumplimiento", () => {
    expect(m.total).toBe(5);
    expect(m.abiertos).toBe(3);
    expect(m.terminados).toBe(2);
    expect(m.cumplimiento).toBe(50);
  });

  it("promedia tiempos", () => {
    expect(m.horasHastaTomar).toBe(4.5); // (10 + 2 + 6 + 0) / 4
    expect(m.horasHastaFinalizar).toBe((20 + 312) / 2);
  });

  it("mide cambios de fecha", () => {
    expect(m.fechasCambiadas).toBe(1);
    expect(m.diasCorrimiento).toBe(2);
  });

  it("arma semáforo y carga por responsable", () => {
    expect(m.semaforoAbiertos).toEqual({ verde: 2, amarillo: 0, rojo: 1 });
    expect(m.carga[0]).toEqual({ assignee_id: "b", total: 2, semaforo: { verde: 1, amarillo: 0, rojo: 1 } });
  });

  it("sin datos devuelve null", () => {
    const e = computeMetrics([], NOW);
    expect(e.cumplimiento).toBeNull();
    expect(e.horasHastaTomar).toBeNull();
  });
});

describe("fmtDuration", () => {
  it("formatea horas y días", () => {
    expect(fmtDuration(5)).toBe("5 h");
    expect(fmtDuration(60)).toBe("2,5 días");
    expect(fmtDuration(null)).toBe("—");
  });
});
