// ============================================================
// Edge Function: enviar-comprobante
// Envía el CPE por CORREO (Resend) con el PDF profesional adjunto (generado en el cliente).
// 100% Supabase (Deno) — cero GAS. JWT verificado (usa el mismo patrón que las demás Edge).
//
// Request (POST, Authorization: Bearer <jwt>):
//   { to, nombre?, subject?, html?, pdf_base64, filename? }
// Response: { ok:true, id } | { ok:false, error }
//
// Secrets (Supabase):
//   supabase secrets set RESEND_API_KEY="re_..." --project-ref lintmcxqxnrholslatul
//   supabase secrets set RESEND_FROM="PS Paracas <ventas@TU-DOMINIO.com>" --project-ref lintmcxqxnrholslatul
//   (para enviar desde el dominio de la empresa hay que verificarlo en Resend una vez: SPF/DKIM)
// Deploy:
//   supabase functions deploy enviar-comprobante --project-ref lintmcxqxnrholslatul
// ============================================================
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const j = (o: unknown, s = 200) =>
  new Response(JSON.stringify(o), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return j({ ok: false, error: "method" }, 405);

  // Auth: exige un JWT (el verify-jwt de la plataforma ya lo valida; chequeo defensivo).
  const auth = req.headers.get("authorization") || "";
  if (!auth.toLowerCase().startsWith("bearer ")) return j({ ok: false, error: "no_auth" }, 401);

  const KEY = Deno.env.get("RESEND_API_KEY");
  const FROM = Deno.env.get("RESEND_FROM");
  if (!KEY || !FROM) return j({ ok: false, error: "RESEND_NO_CONFIG: falta RESEND_API_KEY / RESEND_FROM" }, 503);

  let body: any;
  try { body = await req.json(); } catch { return j({ ok: false, error: "bad_json" }, 400); }
  const to = String(body?.to || "").trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return j({ ok: false, error: "correo_invalido" }, 400);

  const subject = String(body?.subject || "Su comprobante electrónico").slice(0, 200);
  const nombre = String(body?.nombre || "").slice(0, 120);
  const html = String(body?.html || `<p>Estimado(a) ${nombre || "cliente"},</p><p>Adjuntamos su comprobante electrónico. Gracias por su preferencia.</p>`);
  const pdf = String(body?.pdf_base64 || "").replace(/^data:.*?;base64,/, "");
  const filename = String(body?.filename || "comprobante.pdf").slice(0, 80);

  const payload: any = { from: FROM, to: [to], subject, html };
  if (pdf) payload.attachments = [{ filename, content: pdf }];

  try {
    const r = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { "Authorization": `Bearer ${KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await r.json().catch(() => ({}));
    if (!r.ok) return j({ ok: false, error: data?.message || `resend_${r.status}` }, 502);
    return j({ ok: true, id: data?.id || null });
  } catch (e) {
    return j({ ok: false, error: String((e as Error)?.message || e) }, 502);
  }
});
