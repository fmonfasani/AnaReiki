import { NextResponse } from "next/server";
import { requireOwner, fail, logEvent, TICKET_COLUMNS, SIGNED_URL_TTL } from "@/lib/tickets/server";
import { canDo, type TicketLike } from "@/lib/tickets/rules";

type Params = { params: Promise<{ id: string }> };

const ALLOWED: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};
const MAX_BYTES = 10 * 1024 * 1024;

// POST multipart (campo "file"): sube una imagen/captura al bucket privado.
// Devuelve { id, url, markdown } para insertar en la especificación.
export async function POST(request: Request, { params }: Params) {
  const ctx = await requireOwner();
  if (ctx instanceof NextResponse) return ctx;
  const { id } = await params;

  const { data: ticket } = await ctx.supabase.from("tickets").select(TICKET_COLUMNS).eq("id", id).single();
  if (!ticket) return fail("Ticket no encontrado", 404);
  if (!canDo("editar", ticket as TicketLike, ctx.user.id)) {
    return fail("Solo quien lo creó o quien lo tomó puede adjuntar imágenes", 403);
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) return fail("Falta el archivo");
  const ext = ALLOWED[file.type];
  if (!ext) return fail("Solo se aceptan imágenes PNG, JPG, WEBP o GIF");
  if (file.size > MAX_BYTES) return fail("La imagen supera los 10 MB");

  const attachmentId = crypto.randomUUID();
  const path = `${id}/${attachmentId}.${ext}`;
  const { error: upErr } = await ctx.supabase.storage
    .from("tickets")
    .upload(path, file, { contentType: file.type, upsert: false });
  if (upErr) return fail(upErr.message, 500);

  const fileName = (file.name || `captura.${ext}`).slice(0, 200);
  const { error } = await ctx.supabase.from("ticket_attachments").insert({
    id: attachmentId,
    ticket_id: id,
    storage_path: path,
    file_name: fileName,
    mime_type: file.type,
    size_bytes: file.size,
    uploaded_by: ctx.user.id,
  });
  if (error) {
    await ctx.supabase.storage.from("tickets").remove([path]);
    return fail(error.message, 500);
  }

  await logEvent(ctx.supabase, id, ctx.user.id, "adjunto", { body: fileName });
  const { data: signed } = await ctx.supabase.storage.from("tickets").createSignedUrl(path, SIGNED_URL_TTL);
  const alt = fileName.replace(/[\[\]()]/g, "");
  return NextResponse.json(
    { id: attachmentId, url: signed?.signedUrl ?? null, markdown: `![${alt}](adjunto:${attachmentId})` },
    { status: 201 },
  );
}
