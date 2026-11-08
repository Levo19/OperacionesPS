// Edge Function `muelle-vigia` — el VIGÍA del muelle (Web Push VAPID, sin Firebase).
// La dispara pg_cron cada hora (:01) vía `muelle_vigia_disparar()`. Pide a la base qué avisos tocan
// AHORA (`muelle_vigia_plan`, hora Lima, ya sin los enviados hoy) y los manda:
//   destino 'operador' → al/los celular(es) de ese operador en Operaciones PS (push_subs app='muelle')
//   destino 'admins'   → a todos los dispositivos de los admins del PS Panel (push_subs_admins)
// Marca cada aviso enviado (`muelle_vigia_marcar`) para no repetirlo.
// AUTORIZACIÓN: solo service_role. SECRETS: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT (los mismos de cpe-guardian).
import webpush from 'npm:web-push@3.6.7';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' };
const json = (p: unknown, s = 200) => new Response(JSON.stringify(p), { status: s, headers: { ...CORS, 'Content-Type': 'application/json' } });
function claims(tok: string): Record<string, unknown> | null {
  try { const b = tok.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'); return JSON.parse(atob(b.padEnd(Math.ceil(b.length / 4) * 4, '='))); } catch { return null; }
}
const OPS = 'https://operaciones-ps.vercel.app/';
const PS = 'https://ps-panel.vercel.app/';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  const cl = claims((req.headers.get('authorization') || '').replace(/^Bearer\s+/i, ''));
  if (!cl || cl.role !== 'service_role') return json({ ok: false, error: 'solo service_role' }, 401);

  const sb = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const pub = Deno.env.get('VAPID_PUBLIC_KEY') || '', priv = Deno.env.get('VAPID_PRIVATE_KEY') || '';
  if (!pub || !priv) return json({ ok: false, error: 'faltan VAPID keys' }, 500);
  webpush.setVapidDetails(Deno.env.get('VAPID_SUBJECT') || 'mailto:soporte@paracas.local', pub, priv);

  let body: { prueba?: boolean } = {};
  try { body = await req.json(); } catch { /* corrida normal */ }

  let avisos: any[] = [];
  if (body.prueba) {
    avisos = [{ clave: 'prueba', destino: 'admins', titulo: '🛟 Vigía del muelle · prueba OK', cuerpo: 'Los avisos del muelle llegan a este dispositivo.' }];
  } else {
    const { data, error } = await sb.rpc('muelle_vigia_plan');
    if (error) return json({ ok: false, error: 'plan: ' + error.message }, 500);
    avisos = Array.isArray(data) ? data : [];
  }
  if (!avisos.length) return json({ ok: true, avisos: 0, nota: 'nada que avisar' });

  const { data: adm } = await sb.rpc('push_subs_admins');
  const subsAdmins: any[] = Array.isArray(adm) ? adm : [];
  const resultado: any[] = []; const marcar: any[] = [];

  for (const a of avisos) {
    let subs: any[] = subsAdmins;
    if (a.destino === 'operador') {
      const { data } = await sb.rpc('push_subs_de', { p_uid: a.uid, p_app: 'muelle' });
      subs = Array.isArray(data) ? data : [];
    }
    const payload = JSON.stringify({
      title: a.titulo, body: a.cuerpo,
      tag: a.destino === 'operador' ? 'muelle-recordatorio' : 'muelle-vigia',
      url: a.destino === 'operador' ? OPS : PS,
      icon: a.destino === 'operador' ? OPS + 'logo.png' : 'https://levo19.github.io/PS-Panel/icon-192.png',
      requireInteraction: a.destino === 'admins' || String(a.clave).startsWith('fin-') || String(a.clave).startsWith('ult-'),
    });
    let ok = 0;
    for (const s of subs) {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, payload, { TTL: 3600, urgency: 'high' });
        ok++; await sb.rpc('push_marcar', { p_id: s.id, p_ok: true });
      } catch (_e) { await sb.rpc('push_marcar', { p_id: s.id, p_ok: false }); }
    }
    resultado.push({ clave: a.clave, destino: a.destino, dispositivos: subs.length, enviados: ok });
    // Recordatorios horarios: se marcan siempre (cada hora trae su propia clave). Alerta a admins y
    // "última hora": solo si llegó a algún dispositivo — si no, se reintenta la hora siguiente.
    const esUnica = a.destino === 'admins' || String(a.clave).startsWith('ult-');
    if (!body.prueba && (ok > 0 || !esUnica)) marcar.push({ clave: a.clave, enviados: ok });
  }
  if (marcar.length) await sb.rpc('muelle_vigia_marcar', { p: marcar });
  return json({ ok: true, avisos: avisos.length, resultado });
});
