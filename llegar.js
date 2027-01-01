/* Llegar a lo que avisa un aviso. La dirección solo trae un identificador (?aviso=tipo.cual); cada app dice qué abre con Llegar.iniciar().
   Va ANTES de los demás programas de la página: así puede callar la segunda pregunta del navegador cuando ya se preguntó aquí. */
window.Llegar = (() => {
  const BASE = new URL('./', document.currentScript.src).href, GUARDA = 'ps_llegar:' + new URL(BASE).pathname, COPIA = 'ps-aviso', DURA = 12 * 3600e3;
  const VALE = /^[a-z]{2,12}(\.[\w-]{1,64})?$/, leer = (k) => { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } };
  let cfg = null, reloj = 0, ocupado = false, ultimo = 0, dicho = 0;

  /* ---------- lo pendiente de abrir: sobrevive al ingreso con Google, a recargar y a quedarse sin señal ---------- */
  const poner = (id, t = Date.now()) => {
    if (!VALE.test(id) || t <= ultimo) return;
    ultimo = t; try { localStorage.setItem(GUARDA, JSON.stringify({ id, t })); } catch {} andar();
  };
  const quitar = () => { try { localStorage.removeItem(GUARDA); } catch {} };
  const pendiente = () => { const p = leer(GUARDA); if (!p) return null; if (!VALE.test(p.id) || Date.now() - p.t > DURA) { quitar(); return null; } return p; };
  function andar() { clearInterval(reloj); reloj = setInterval(intentar, 400); intentar(); }
  async function intentar() {
    const p = pendiente(); if (!p) { clearInterval(reloj); return; }
    if (!cfg || ocupado || !cfg.listo()) return;
    clearInterval(reloj); ocupado = true;
    try {
      const [tipo, ...r] = p.id.split('.'), abre = cfg.abrir[tipo];
      if (!abre) { quitar(); decir('Ese aviso ya no está disponible.'); return; }
      const r2 = await abre(r.join('.'));
      if (r2 === 'sin-senal') { if (dicho !== p.t) decir('No hay señal. Se abre cuando vuelva.'); dicho = p.t; setTimeout(andar, 15000); return; }   // sigue pendiente
      if (pendiente()?.t === p.t) quitar();
    } catch (e) { quitar(); decir('No se pudo abrir el aviso. Prueba otra vez.'); } finally { ocupado = false; if (pendiente() && navigator.onLine && pendiente().t !== p.t) andar(); }
  }
  addEventListener('online', () => { if (pendiente()) andar(); });

  /* ---------- lo que manda el service worker ---------- */
  async function recoger() {   // si el teléfono tenía dormida la app, el mensaje puede no llegar: queda anotado aquí
    try { const c = await caches.open(COPIA), r = await c.match(BASE + '__aviso'); if (!r) return; await c.delete(BASE + '__aviso'); const x = await r.json(); if (Date.now() - x.t < DURA) poner(x.id, x.t); } catch {}
  }
  navigator.serviceWorker?.addEventListener('message', (e) => {
    const m = e.data || {};
    if (m.tipo === 'ps-aviso?') e.ports[0]?.postMessage('aqui');
    if (m.tipo === 'ps-aviso') { poner(m.id, m.t); recoger(); }
    if (m.tipo === 'ps-aviso-ir') irse(m.url);
  });
  navigator.serviceWorker?.startMessages?.();
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recoger(); }, true); addEventListener('pageshow', recoger);

  /* ---------- nada escrito se pierde ---------- */
  const tocados = new Set(), flota = (c) => { for (let e = c; e; e = e.parentElement) if (getComputedStyle(e).position === 'fixed') return true; return false; };
  const anota = (e) => {
    const c = e.composedPath()[0]; if (!e.isTrusted || !c?.matches?.('textarea,input,select') || c.type === 'search' || /busc|filtr/i.test([c.placeholder, c.id, c.name, c.ariaLabel].join())) return;
    if (c.matches('textarea,input:not([type=checkbox],[type=radio],[type=date],[type=month],[type=range],[type=file])') || flota(c)) tocados.add(c);   // listas, fechas y casillas: solo dentro de una ventana
  };
  addEventListener('input', anota, true); addEventListener('change', anota, true);
  const aMedias = () => [...tocados].some((c) => c.isConnected && c.checkVisibility() && (/checkbox|radio|file/.test(c.type) || String(c.value).trim())) || !!cfg?.aMedias?.();
  let saliendo = false; addEventListener('beforeunload', (e) => { if (saliendo) e.stopImmediatePropagation(); });
  // true = seguir al aviso; false = quedarse
  const permiso = async () => !aMedias() || (await preguntar('Hay algo a medio llenar', 'Si abres el aviso ahora, se borra lo que no guardaste.', 'Abrir igual')) && (tocados.clear(), true);
  async function irse(url) {   // el aviso es de otra app de la misma dirección
    const u = new URL(url, location.href); if (u.origin !== location.origin || u.href.startsWith(BASE)) return;
    if (!navigator.onLine) return decir('No hay señal. Toca el aviso cuando vuelva.');
    if (!(await permiso())) return;
    const s = cfg?.porSubir?.();
    if (s?.n && !s.salvo) return decir('Falta subir un registro. Abre el aviso cuando termine.');
    if (s?.n && !(await preguntar('Todavía falta subir', 'Queda guardado en este equipo y sube cuando vuelvas aquí.', 'Abrir igual'))) return;
    saliendo = true; location.assign(u.href); setTimeout(() => { saliendo = false; }, 4000);
  }

  /* ---------- lo que se ve ---------- */
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  const CSS = `:host{all:initial}*{box-sizing:border-box;margin:0}dialog{position:fixed;inset:0;width:100%;height:100%;max-width:none;max-height:none;padding:0;border:0;background:none;color:#2B1210;font:500 16px/1.4 'Inter',system-ui,'Segoe UI',Roboto,sans-serif}
    dialog::backdrop{background:rgba(43,18,16,.55)}.h{position:absolute;left:0;right:0;bottom:0;max-height:90%;overflow:auto;overscroll-behavior:contain;padding:18px max(16px,env(safe-area-inset-right)) calc(16px + env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left));background:#FAF4EA;border-radius:26px 26px 0 0;animation:s .22s ease-out both}
    h2{font:700 20px/1.25 'Space Grotesk','Inter',system-ui,sans-serif;margin:0 0 8px;outline:0}h3{font-size:14px;font-weight:700;color:#6D4F47;margin:14px 0 6px}p{margin:0 0 12px;overflow-wrap:anywhere}
    ul{list-style:none;padding:0;border:1.5px solid #EBDCC0;border-radius:16px;background:#FFFDF9}li{display:flex;justify-content:space-between;gap:12px;padding:10px 14px;border-top:1px solid #EBDCC0}li:first-child{border:0}li b{min-width:0;overflow-wrap:anywhere}li span{flex:none;max-width:58%;text-align:right;color:#6D4F47}
    button{width:100%;min-height:48px;margin:8px 0 0;padding:8px 16px;border:1.5px solid #EBDCC0;border-radius:999px;background:#F3E8D3;color:inherit;font:700 15px/1.3 inherit;font-family:inherit;cursor:pointer}.pri{background:#6E0F18;border-color:#6E0F18;color:#FFF3D6}button:focus-visible{outline:3px solid #B88A1E;outline-offset:2px}
    .l{position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:2147483640;max-width:460px;margin:auto;padding:12px 16px;border-radius:16px;background:#2B1210;color:#FFF3D6;font:600 15px/1.35 'Inter',system-ui,sans-serif;text-align:center;box-shadow:0 10px 30px rgba(0,0,0,.4)}
    @keyframes s{from{transform:translateY(40%)}}@media(min-width:720px){.h{left:50%;right:auto;bottom:auto;top:50%;width:440px;border-radius:24px;padding:20px;translate:-50% -50%;animation:none}}@media(prefers-reduced-motion:reduce){*{animation:none!important}}`;
  const caja = (html) => { const h = document.createElement('ps-llegar'), r = h.attachShadow({ mode: 'open' }); r.innerHTML = `<style>${CSS}</style>${html}`; document.body.append(h); return [h, r]; };
  let linea = null;
  function decir(texto) { linea?.remove(); const [h] = caja(`<div class="l" role="status">${esc(texto)}</div>`); linea = h; setTimeout(() => h.remove(), 6000); }
  // hoja con título, contenido y botones [texto, valor]; devuelve el valor tocado, o '' si se cerró
  function hoja(titulo, html, botones) {
    return new Promise((ok) => {
      document.querySelectorAll('ps-llegar[data-hoja]').forEach((x) => x.shadowRoot.querySelector('dialog').close());
      const [h, r] = caja(`<dialog aria-labelledby="t"><div class="h"><h2 id="t" tabindex="-1">${esc(titulo)}</h2>${html}${botones.map(([t, v], i) => `<button type="button" class="${i ? '' : 'pri'}" data-v="${v}">${esc(t)}</button>`).join('')}</div></dialog>`), d = r.querySelector('dialog'); h.dataset.hoja = '1'; let v = '';
      d.addEventListener('click', (e) => { e.stopPropagation(); const b = e.target.closest('button'); if (b) v = b.dataset.v; if (b || e.target === d) d.close(); });
      d.addEventListener('close', () => { h.remove(); ok(v); }); d.showModal(); r.querySelector('h2').focus({ preventScroll: true });
    });
  }
  const preguntar = async (titulo, frase, si) => (await hoja(titulo, `<p>${esc(frase)}</p>`, [['Seguir aquí', ''], [si, 'si']])) === 'si';

  /* ---------- arranque ---------- */
  const u = new URL(location.href), id = u.searchParams.get('aviso') || (u.searchParams.get('fac') === 'guardian' ? 'cpe' : '');
  if (id) { poner(id); u.searchParams.delete('aviso'); u.searchParams.delete('fac'); history.replaceState(history.state, '', u.pathname + u.search + u.hash); }
  recoger(); if (pendiente()) andar();
  return { iniciar(c) { cfg = c; if (pendiente()) andar(); }, decir, hoja, esc, permiso, hoy: () => new Date(Date.now() - 5 * 3600e3).toISOString().slice(0, 10), dia: (f) => f.split('-').reverse().slice(0, 2).join('/') };
})();
