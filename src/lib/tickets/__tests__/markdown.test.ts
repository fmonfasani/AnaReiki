import { describe, it, expect } from "vitest";
import { renderSpec } from "../markdown";

const ID = "11111111-2222-3333-4444-555555555555";

describe("renderSpec", () => {
  it("escapa HTML (no XSS)", () => {
    const html = renderSpec('<script>alert(1)</script> <img src=x onerror="x">');
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<img src=x");
    expect(html).toContain("&lt;script&gt;");
  });

  it("resuelve imágenes adjuntas con la URL firmada", () => {
    const html = renderSpec(`![captura](adjunto:${ID})`, { [ID]: "https://x.supabase.co/signed?t=1" });
    expect(html).toContain('<img src="https://x.supabase.co/signed?t=1" alt="captura"');
  });

  it("marca imágenes que ya no existen", () => {
    expect(renderSpec(`![c](adjunto:${ID})`)).toContain("imagen no disponible");
  });

  it("solo enlaza https", () => {
    expect(renderSpec("[ok](https://a.com)")).toContain('<a href="https://a.com"');
    expect(renderSpec("[x](javascript:alert(1))")).not.toContain("<a ");
  });

  it("títulos, listas y negrita", () => {
    const html = renderSpec("# Alcance\n- uno **importante**\n- dos\n\ntexto");
    expect(html).toContain("<h3>Alcance</h3>");
    expect(html).toContain("<ul>\n<li>uno <strong>importante</strong></li>\n<li>dos</li>\n</ul>");
    expect(html).toContain("<p>texto</p>");
  });
});
