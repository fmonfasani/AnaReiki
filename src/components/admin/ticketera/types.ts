import type { TicketPriority, TicketStatus } from "@/lib/tickets/rules";

export type Ticket = {
  id: string;
  number: number;
  title: string;
  spec: string;
  status: TicketStatus;
  priority: TicketPriority;
  created_by: string;
  assignee_id: string | null;
  due_at: string;
  original_due_at: string;
  due_changed: boolean;
  due_change_reason: string | null;
  taken_at: string | null;
  finished_at: string | null;
  closed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type Owner = { id: string; name: string };

export type TicketEvent = {
  id: string;
  actor_id: string;
  kind: "creado" | "estado" | "tomado" | "asignado" | "rechazado" | "fecha" | "editado" | "comentario" | "adjunto";
  from_status: TicketStatus | null;
  to_status: TicketStatus | null;
  body: string | null;
  created_at: string;
};

export type Attachment = { id: string; file_name: string; url: string | null };
