// Markdown mínimo y seguro para las especificaciones de tickets.
// Primero se escapa TODO el HTML; después se aplican solo estas marcas:
//   # / ## / ### títulos, "- " listas, **negrita**, _cursiva_, `código`,
//   [texto](https://...) enlaces, ![alt](adjunto:<id>) imágenes del ticket.
// Las imágenes `adjunto:` se resuelven con las URLs firmadas que da la API.

const escapeHtml = (s: string) =>
  s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

function inline(text: string, images: Record<string, string | null>): string {
  return text
    .replace(/!\[([^\]]*)\]\(adjunto:([0-9a-f-]{36})\)/g, (_m, alt: string, id: string) => {
      const url = images[id];
      return url
        ? `<a href="${url}" target="_blank" rel="noopener noreferrer"><img src="${url}" alt="${alt}" class="ticket-img" loading="lazy" /></a>`
        : `<span class="ticket-img-missing">[imagen no disponible: ${alt}]</span>`;
    })
    .replace(/\[([^\]]+)\]\((https:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>')
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])_([^_]+)_(?=$|[\s.,;:!?)])/g, "$1<em>$2</em>");
}

export function renderSpec(source: string, images: Record<string, string | null> = {}): string {
  const lines = escapeHtml(source.replace(/\r\n/g, "\n")).split("\n");
  const out: string[] = [];
  let list = false;
  let para: string[] = [];

  const flushPara = () => {
    if (para.length) out.push(`<p>${para.map((l) => inline(l, images)).join("<br />")}</p>`);
    para = [];
  };
  const closeList = () => {
    if (list) out.push("</ul>");
    list = false;
  };

  for (const line of lines) {
    const heading = /^(#{1,3})\s+(.*)$/.exec(line);
    const item = /^\s*[-*]\s+(.*)$/.exec(line);
    if (heading) {
      flushPara();
      closeList();
      const level = heading[1].length + 2; // # → h3 dentro del panel
      out.push(`<h${level}>${inline(heading[2], images)}</h${level}>`);
    } else if (item) {
      flushPara();
      if (!list) out.push("<ul>");
      list = true;
      out.push(`<li>${inline(item[1], images)}</li>`);
    } else if (line.trim() === "") {
      flushPara();
      closeList();
    } else {
      closeList();
      para.push(line);
    }
  }
  flushPara();
  closeList();
  return out.join("\n");
}
