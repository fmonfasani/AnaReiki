-- =============================================
-- 057 — Ticketera: asignar al crear, rechazar finalización, avisos de semáforo
-- =============================================

-- Nuevos tipos de evento en el historial.
ALTER TABLE public.ticket_events DROP CONSTRAINT IF EXISTS ticket_events_kind_check;
ALTER TABLE public.ticket_events ADD CONSTRAINT ticket_events_kind_check
  CHECK (kind IN ('creado', 'estado', 'tomado', 'asignado', 'rechazado', 'fecha', 'editado', 'comentario', 'adjunto'));

-- Último color de semáforo avisado por mail (para avisar solo cuando cambia).
ALTER TABLE public.tickets ADD COLUMN IF NOT EXISTS alerted_semaforo text
  CHECK (alerted_semaforo IN ('amarillo', 'rojo'));
