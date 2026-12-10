-- =============================================
-- 056 — Ticketera interna (solo owners)
-- =============================================
-- Tickets con especificación (Markdown + imágenes), estados, responsable,
-- fecha de alcance (modificable UNA vez por quien lo toma) e historial.
-- Todo es visible solo para usuarios con profiles.role = 'owner'
-- (función public.is_owner_user(), definida en 019_citas_v2.sql).
-- Las reglas de transición de estado se validan en la API
-- (src/lib/tickets/rules.ts); RLS es la segunda barrera.

-- 1. Tipos
DO $$ BEGIN
  CREATE TYPE public.ticket_status AS ENUM ('abierto', 'en_curso', 'bloqueado', 'finalizado', 'cerrado');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.ticket_priority AS ENUM ('baja', 'media', 'alta', 'urgente');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. Tickets
CREATE TABLE IF NOT EXISTS public.tickets (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number             bigint GENERATED ALWAYS AS IDENTITY UNIQUE,
  title              text NOT NULL CHECK (char_length(title) BETWEEN 3 AND 200),
  spec               text NOT NULL DEFAULT '',
  status             public.ticket_status NOT NULL DEFAULT 'abierto',
  priority           public.ticket_priority NOT NULL DEFAULT 'media',
  created_by         uuid NOT NULL REFERENCES public.profiles(id),
  assignee_id        uuid REFERENCES public.profiles(id),
  due_at             timestamptz NOT NULL,
  original_due_at    timestamptz NOT NULL,
  due_changed        boolean NOT NULL DEFAULT false,
  due_change_reason  text,
  taken_at           timestamptz,
  finished_at        timestamptz,
  closed_at          timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_due_after_creation CHECK (original_due_at > created_at),
  CONSTRAINT chk_due_change_reason CHECK (NOT due_changed OR due_change_reason IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS idx_tickets_status   ON public.tickets(status);
CREATE INDEX IF NOT EXISTS idx_tickets_assignee ON public.tickets(assignee_id);
CREATE INDEX IF NOT EXISTS idx_tickets_due      ON public.tickets(due_at);

-- La fecha de alcance solo puede cambiarse una vez después de tomado el ticket:
-- una vez que due_changed = true, due_at queda fija.
CREATE OR REPLACE FUNCTION public.tickets_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.due_changed AND NEW.due_at IS DISTINCT FROM OLD.due_at THEN
    RAISE EXCEPTION 'La fecha de alcance ya fue modificada una vez';
  END IF;
  IF OLD.due_changed AND NOT NEW.due_changed THEN
    RAISE EXCEPTION 'due_changed no puede volver a false';
  END IF;
  NEW.created_by := OLD.created_by;
  NEW.original_due_at := OLD.original_due_at;
  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS trg_tickets_guard ON public.tickets;
CREATE TRIGGER trg_tickets_guard BEFORE UPDATE ON public.tickets
  FOR EACH ROW EXECUTE FUNCTION public.tickets_guard();

-- 3. Historial / seguimiento
CREATE TABLE IF NOT EXISTS public.ticket_events (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id   uuid NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  actor_id    uuid NOT NULL REFERENCES public.profiles(id),
  kind        text NOT NULL CHECK (kind IN ('creado', 'estado', 'tomado', 'fecha', 'editado', 'comentario', 'adjunto')),
  from_status public.ticket_status,
  to_status   public.ticket_status,
  body        text,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_events_ticket ON public.ticket_events(ticket_id, created_at);

-- 4. Adjuntos (imágenes / capturas en Storage, bucket privado 'tickets')
CREATE TABLE IF NOT EXISTS public.ticket_attachments (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ticket_id     uuid NOT NULL REFERENCES public.tickets(id) ON DELETE CASCADE,
  storage_path  text NOT NULL UNIQUE,
  file_name     text NOT NULL,
  mime_type     text NOT NULL CHECK (mime_type IN ('image/png', 'image/jpeg', 'image/webp', 'image/gif')),
  size_bytes    integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  uploaded_by   uuid NOT NULL REFERENCES public.profiles(id),
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_ticket_attachments_ticket ON public.ticket_attachments(ticket_id);

-- 5. RLS: solo owners
ALTER TABLE public.tickets            ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_events      ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ticket_attachments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS tickets_select ON public.tickets;
CREATE POLICY tickets_select ON public.tickets FOR SELECT
  USING (public.is_owner_user());

DROP POLICY IF EXISTS tickets_insert ON public.tickets;
CREATE POLICY tickets_insert ON public.tickets FOR INSERT
  WITH CHECK (public.is_owner_user() AND created_by = auth.uid());

-- Editan el creador y el responsable; un owner puede además tomar un ticket sin responsable.
DROP POLICY IF EXISTS tickets_update ON public.tickets;
CREATE POLICY tickets_update ON public.tickets FOR UPDATE
  USING (public.is_owner_user() AND (created_by = auth.uid() OR assignee_id = auth.uid() OR assignee_id IS NULL))
  WITH CHECK (public.is_owner_user() AND (created_by = auth.uid() OR assignee_id = auth.uid()));

-- Solo borra quien lo creó.
DROP POLICY IF EXISTS tickets_delete ON public.tickets;
CREATE POLICY tickets_delete ON public.tickets FOR DELETE
  USING (public.is_owner_user() AND created_by = auth.uid());

DROP POLICY IF EXISTS ticket_events_select ON public.ticket_events;
CREATE POLICY ticket_events_select ON public.ticket_events FOR SELECT
  USING (public.is_owner_user());
DROP POLICY IF EXISTS ticket_events_insert ON public.ticket_events;
CREATE POLICY ticket_events_insert ON public.ticket_events FOR INSERT
  WITH CHECK (public.is_owner_user() AND actor_id = auth.uid());

DROP POLICY IF EXISTS ticket_attachments_select ON public.ticket_attachments;
CREATE POLICY ticket_attachments_select ON public.ticket_attachments FOR SELECT
  USING (public.is_owner_user());
DROP POLICY IF EXISTS ticket_attachments_insert ON public.ticket_attachments;
CREATE POLICY ticket_attachments_insert ON public.ticket_attachments FOR INSERT
  WITH CHECK (public.is_owner_user() AND uploaded_by = auth.uid());

-- 6. Storage: bucket privado, solo owners
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('tickets', 'tickets', false, 10485760, ARRAY['image/png', 'image/jpeg', 'image/webp', 'image/gif'])
ON CONFLICT (id) DO NOTHING;

DROP POLICY IF EXISTS tickets_storage_select ON storage.objects;
CREATE POLICY tickets_storage_select ON storage.objects FOR SELECT
  USING (bucket_id = 'tickets' AND public.is_owner_user());
DROP POLICY IF EXISTS tickets_storage_insert ON storage.objects;
CREATE POLICY tickets_storage_insert ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'tickets' AND public.is_owner_user());
DROP POLICY IF EXISTS tickets_storage_delete ON storage.objects;
CREATE POLICY tickets_storage_delete ON storage.objects FOR DELETE
  USING (bucket_id = 'tickets' AND public.is_owner_user());
