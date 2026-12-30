// Si un caché viejo sirve un index.html sin muelle-diseno.js, la app sigue como hoy.
window.PSM = window.PSM || { on: false, n: a => a, ic: e => e, t: s => s, m: s => s, firma: () => '', svg: () => '', papel() {} };
// ============================================================
// OperacionesPS · shim de cutover a Supabase (camino B)
// Cargar en index.html en este orden, ANTES de app.js:
//   <script src="https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2"></script>
//   <script src="supabase-data.js"></script>
//   <script src="supabase-shim.js"></script>
//   <script src="app.js"></script>
//
// Con USE_SUPABASE=false NO cambia NADA (la app sigue hablando con GAS).
// Con true: (1) reenruta las llamadas fetch(GAS_URL ...) a window.SupaAPI sin
// tocar los call-sites de app.js; (2) exige PIN al elegir operador (login real
// contra Supabase Auth). Probar en navegador antes de dejarlo en true en prod.
// ============================================================
(function () {
  const USE_SUPABASE = true;    // cutover activo (datos + login + horario via Supabase)
  if (!USE_SUPABASE) { window.__SUPA_CUTOVER__ = false; return; }
  window.__SUPA_CUTOVER__ = true;

  const _jsonResp = (obj) => new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
  const _gas = () => (typeof GAS_URL !== 'undefined' ? GAS_URL : (window.GAS_URL || ''));

  // ── (1) reenrutado de fetch(GAS_URL ...) -> SupaAPI ──────────
  const _origFetch = window.fetch.bind(window);
  window.fetch = async function (url, opts) {
    try {
      const gas = _gas();
      if (gas && typeof url === 'string' && url.indexOf(gas) === 0) {
        const method = ((opts && opts.method) || 'GET').toUpperCase();
        if (method === 'GET') {
          const action = (new URL(url)).searchParams.get('action') || 'getDashboardData';
          if (action === 'getPersonal') return _jsonResp(await window.SupaAPI.getPersonal());
          return _jsonResp(await window.SupaAPI.getDashboardData());
        }
        const parsed = JSON.parse((opts && opts.body) || '{}');
        const res = await window.SupaAPI.post(parsed.action, parsed.payload);
        // Sin red / timeout: NO es un rechazo del servidor → rechazar el fetch (como hacía GAS sin
        // red) para que fetchPostBg lo guarde en el diario y lo reenvíe. Antes se devolvía
        // {status:'error'} → la app lo revertía y el registro se PERDÍA (bug 8-nov-2026).
        if (res && res._red) { const er = new TypeError('Failed to fetch (sin red)'); er._sinRed = true; er._foto = !!res._foto; throw er; }
        return _jsonResp(res);
      }
    } catch (e) {
      if (e && e._sinRed) throw e;
      return _jsonResp({ status: 'error', message: (e && e.message) || 'Error' });
    }
    return _origFetch(url, opts);
  };

  // ── (1b) horario/estado de la app desde Supabase (reemplaza el lock 8 PM) ──
  // Desactiva el lock horario hardcodeado de app.js; ahora manda app_config (editable desde PS).
  // OJO: hay que reasignar DENTRO de un listener DOMContentLoaded — la *declaración*
  // `function isJornadaCerrada()` de app.js (que carga después) pisa cualquier asignación
  // hecha en el top-level del shim. Este listener se registra antes que el de app.js → corre antes.
  window.addEventListener('DOMContentLoaded', function () { window.isJornadaCerrada = function () { return false; }; });
  let _esAdminMuelle = false;   // admin del muelle: entra siempre (igual que MunayOps)
  async function gateHorario() {
    try {
      const e = await window.SupaAPI.estadoApp();
      const ol = document.getElementById('lock-overlay');
      if (!e || e.abierta_ahora || _esAdminMuelle) { if (ol) ol.classList.remove('active'); return true; }
      // cerrada / fuera de horario → mostrar lock con el HORARIO DINÁMICO (Supabase)
      if (typeof activarLock === 'function') activarLock();
      else if (ol) ol.classList.add('active');
      // Texto principal dinámico (reemplaza el "8:00 PM" hardcodeado)
      const msgEl = document.getElementById('lock-msg');
      if (msgEl) {
        msgEl.innerHTML = e.estado === 'mantenimiento'
            ? 'El sistema está <b style="color:#e8b840">en mantenimiento</b>.'
          : e.mensaje ? e.mensaje
          : (e.hora_cierre)
              ? ('Horario de operaciones hasta las <b style="color:#e8b840">' + e.hora_cierre + '</b>.'
                 + (e.hora_apertura ? '<br>Reabre a las <b style="color:#e8b840">' + e.hora_apertura + '</b>.' : ''))
          : 'No se puede registrar actividad fuera del horario de operaciones.';
      }
      // Subtítulo: rango configurado (o la fecha que ya puso activarLock)
      const fd = document.getElementById('lock-fecha');
      if (fd && e.hora_apertura && e.hora_cierre) fd.textContent = 'Horario: ' + e.hora_apertura + ' a ' + e.hora_cierre;
      return false;
    } catch (err) { return true; }   // ante error, no bloquear
  }
  window.addEventListener('DOMContentLoaded', gateHorario);

  // ════════════════════════════════════════════════════════════
  //  LOGIN MODERNO (selección de usuario + teclado PIN)
  //  Paleta guinda #56070c / dorado #e8b840. Sonidos + animaciones.
  // ════════════════════════════════════════════════════════════
  let origSeleccionar = null;

  // ── sonido (WebAudio, iOS-safe) ──
  let _ac;
  function ac() { try { if (!_ac) _ac = new (window.AudioContext || window.webkitAudioContext)(); if (_ac.state === 'suspended') _ac.resume(); } catch (e) {} return _ac; }
  function beep(freq, dur, type, vol) {
    const a = ac(); if (!a) return;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type || 'sine'; o.frequency.value = freq; o.connect(g); g.connect(a.destination);
    const t = a.currentTime; g.gain.setValueAtTime(vol || 0.05, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 0.12));
    o.start(t); o.stop(t + (dur || 0.12));
  }
  const sTap = () => beep(420, 0.05, 'sine', 0.035);
  const sOk  = () => { beep(680, 0.1, 'sine', 0.05); setTimeout(() => beep(1020, 0.16, 'sine', 0.05), 95); };
  const sErr = () => { beep(170, 0.22, 'square', 0.05); };
  const ini  = (n) => (n || '?').split(' ').filter(Boolean).map(w => w[0]).join('').slice(0, 2).toUpperCase();

  function injectCSS() {
    if (document.getElementById('sl-css')) return;
    const st = document.createElement('style'); st.id = 'sl-css';
    st.textContent = `
      #modal-login{display:none!important}
      .sl-ov{position:fixed;top:0;left:0;width:100%;height:100%;z-index:100000;display:flex;flex-direction:column;align-items:center;justify-content:flex-start;
        background:radial-gradient(circle at 50% -8%,#6b0e12 0%,#2e0406 46%,#0a0608 100%);color:#fff;font-family:inherit;padding:max(34px,8vh) 18px 28px;overflow-y:auto;-webkit-overflow-scrolling:touch}
      .sl-ov.sl-hide{display:none}
      .sl-brand{width:76px;height:76px;border-radius:22px;margin-bottom:14px;box-shadow:0 10px 30px rgba(0,0,0,.55);display:block}
      .sl-logo{font-size:12px;letter-spacing:.28em;text-transform:uppercase;color:#e8b840;font-weight:800;margin-bottom:6px;text-align:center}
      .sl-h{font-size:23px;font-weight:900;text-align:center;margin:0 0 3px}
      .sl-sub{font-size:13px;color:rgba(255,255,255,.6);text-align:center;margin-bottom:24px}
      .sl-last{display:flex;flex-direction:column;align-items:center;gap:9px;margin-bottom:8px;cursor:pointer;animation:slpop .4s ease}
      .sl-last .sl-av{width:92px;height:92px;font-size:33px;box-shadow:0 0 0 3px rgba(232,184,64,.5),0 10px 30px rgba(0,0,0,.5)}
      .sl-last .sl-nm{font-size:16px;font-weight:800}
      .sl-cont{font-size:11px;color:#e8b840;font-weight:800;text-transform:uppercase;letter-spacing:.08em}
      .sl-div{display:flex;align-items:center;gap:10px;width:100%;max-width:380px;margin:18px 0 14px;color:rgba(255,255,255,.35);font-size:11px;text-transform:uppercase;letter-spacing:.1em}
      .sl-div::before,.sl-div::after{content:"";flex:1;height:1px;background:rgba(255,255,255,.12)}
      .sl-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;width:100%;max-width:380px}
      .sl-card{display:flex;flex-direction:column;align-items:center;gap:7px;padding:15px 6px;border-radius:18px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.08);cursor:pointer;transition:transform .12s,background .2s,border-color .2s}
      .sl-card:active{transform:scale(.92);background:rgba(232,184,64,.12);border-color:rgba(232,184,64,.4)}
      .sl-av{width:54px;height:54px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:19px;background:linear-gradient(135deg,#a51d23,#56070c);color:#fff;box-shadow:0 4px 14px rgba(0,0,0,.45)}
      .sl-av.gold{background:linear-gradient(135deg,#f0c659,#c8920f);color:#2e0406}
      .sl-nm{font-size:12px;font-weight:700;text-align:center;line-height:1.2}
      .sl-pinwrap{display:flex;flex-direction:column;align-items:center;width:100%;max-width:330px;margin:0 auto;animation:slslide .35s ease}
      .sl-dots{display:flex;gap:15px;margin:20px 0 26px}
      .sl-dot{width:15px;height:15px;border-radius:50%;border:2px solid rgba(255,255,255,.3);transition:all .15s}
      .sl-dot.on{background:#e8b840;border-color:#e8b840;transform:scale(1.15);box-shadow:0 0 10px rgba(232,184,64,.6)}
      .sl-keys{display:grid;grid-template-columns:repeat(3,1fr);gap:15px;width:100%}
      .sl-key{aspect-ratio:1;max-width:76px;width:100%;margin:0 auto;border-radius:50%;border:1px solid rgba(255,255,255,.12);background:rgba(255,255,255,.05);color:#fff;font-size:25px;font-weight:700;cursor:pointer;display:flex;align-items:center;justify-content:center;transition:transform .1s,background .15s;-webkit-tap-highlight-color:transparent;user-select:none}
      .sl-key:active{transform:scale(.88);background:rgba(232,184,64,.25)}
      .sl-key.sl-ghost{background:none;border:none;cursor:default}
      .sl-back{position:absolute;top:20px;left:18px;background:none;border:none;color:#fff;font-size:26px;cursor:pointer;opacity:.7;padding:6px}
      .sl-err{color:#fca5a5;font-size:13px;height:18px;margin-top:14px;font-weight:600}
      .sl-shake{animation:slshake .4s}
      .sl-okflash{animation:slok .5s ease}
      @keyframes slshake{0%,100%{transform:translateX(0)}20%{transform:translateX(-10px)}40%{transform:translateX(10px)}60%{transform:translateX(-7px)}80%{transform:translateX(7px)}}
      @keyframes slpop{from{transform:scale(.8);opacity:0}to{transform:scale(1);opacity:1}}
      @keyframes slslide{from{transform:translateX(28px);opacity:0}to{transform:translateX(0);opacity:1}}
      @keyframes slok{0%{box-shadow:0 0 0 0 rgba(74,222,128,0)}50%{box-shadow:0 0 0 14px rgba(74,222,128,.25)}100%{box-shadow:0 0 0 0 rgba(74,222,128,0)}}
      .sl-goog{width:100%;max-width:380px;display:flex;align-items:center;justify-content:center;gap:10px;background:#fff;color:#222;border:none;border-radius:16px;padding:14px;font-weight:800;font-size:14px;cursor:pointer;box-shadow:0 8px 24px rgba(0,0,0,.45);transition:transform .12s}
      .sl-goog:active{transform:scale(.95)}
    `;
    document.head.appendChild(st);
  }

  let _gerr = '';

  // ════════════════════════════════════════════════════════════
  //  VIGÍA DEL MUELLE (8-nov-2026)
  //  · ping de presencia (quién abrió la app y a qué hora) → alerta a admins si no registró
  //  · notificaciones push OBLIGATORIAS: sin permiso no se puede usar la app (recordatorios
  //    de las 7 am, cada hora y antes del cierre llegan por aquí)
  // ════════════════════════════════════════════════════════════
  const VAPID_PUB = 'BPkQPrB4ngVzP-8NZlNmSMA2DgpKGRwgpdRPuHaqKkobiGvyPWxbvPaA7MPe9ekyIicnQrNZL1SYMUu9H3fpMNE';
  let _lastPing = 0;
  function pingPresencia(forzar) {
    if (!forzar && Date.now() - _lastPing < 10 * 60 * 1000) return;
    _lastPing = Date.now();
    try { window.SupaAPI.ping(); } catch (e) {}
  }
  const _pushSoportado = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
  function _b64u8(b64) { const p = '='.repeat((4 - b64.length % 4) % 4); const raw = atob((b64 + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...raw].map(ch => ch.charCodeAt(0))); }
  // Asegura que ESTE celular esté suscrito y registrado en la base (sin red: no bloquea, reintenta luego)
  async function asegurarSuscripcion() {
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: _b64u8(VAPID_PUB) });
    const est = await window.SupaAPI.pushEstado(sub.endpoint);
    if (!est || !est.suscrito) await window.SupaAPI.pushSuscribir(sub.toJSON());
    return true;
  }
  function gatePushOverlay(modo) {
    let ov = document.getElementById('push-gate');
    if (!ov) {
      ov = document.createElement('div'); ov.id = 'push-gate';
      ov.style.cssText = 'position:fixed;inset:0;z-index:2147482000;background:linear-gradient(160deg,#56070c,#2a0306);color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:28px 22px;text-align:center;font-family:system-ui,sans-serif;overflow:auto;';
      document.body.appendChild(ov);
    }
    const esIOS = /iPhone|iPad|iPod/.test(navigator.userAgent);
    const pasos = modo === 'bloqueado'
      ? (esIOS ? 'Abre <b>Ajustes → Notificaciones → Operaciones PS</b> y activa <b>Permitir notificaciones</b>.'
               : 'Toca el <b>candado ' + PSM.ic('🔒', 'candado') + '</b> (o los <b>⋮</b>) junto a la dirección → <b>Configuración del sitio / Permisos</b> → <b>Notificaciones → Permitir</b>.<br><br>Si usas la app instalada: mantén presionado su ícono → <b>Información de la app → Notificaciones → Permitir</b>.')
      : modo === 'nosoporta'
        ? (esIOS ? 'En iPhone primero instala la app: toca <b>Compartir ' + PSM.ic('⬆️', 'compartir') + ' → Agregar a inicio</b> y ábrela desde ese ícono.' : 'Este navegador no admite notificaciones. Abre la app en <b>Google Chrome</b>.')
        : 'Te avisaremos a las <b>7 am</b> para empezar, te recordaremos <b>cada hora</b> si aún no registras nada y <b>antes del cierre</b> para que subas todo.';
    const BTN = 'margin-top:22px;background:#e8b840;color:#2a0306;border:0;border-radius:16px;padding:16px 26px;font:800 16px system-ui;width:100%;max-width:340px;';
    const btn = '<button id="pg-ok" style="' + BTN + '">' + (modo === 'pedir' ? PSM.ic('🔔', 'campana') + ' Activar notificaciones' : 'Ya lo activé') + '</button>';
    ov.innerHTML = '<div class="m-gate-ic" style="font-size:54px;line-height:1">' + PSM.ic('🔔', 'campana') + '</div>'
      + '<div style="font:800 22px system-ui;margin-top:14px">Activa las notificaciones</div>'
      + '<div style="opacity:.9;margin-top:10px;max-width:360px;font-size:15px;line-height:1.45">Para usar Operaciones PS es <b>obligatorio</b> recibir los avisos del muelle.</div>'
      + '<div style="background:rgba(255,255,255,.1);border-radius:14px;padding:14px;margin-top:18px;max-width:360px;font-size:14px;line-height:1.5">' + pasos + '</div>'
      + btn + '<div id="pg-msg" style="margin-top:12px;font-size:13px;opacity:.85;min-height:18px"></div>' + PSM.firma();
    ov.querySelector('#pg-ok').onclick = async () => {
      try { sTap(); } catch (e) {}
      const msg = ov.querySelector('#pg-msg');
      if (modo !== 'pedir') { location.reload(); return; }
      try {
        const perm = await Notification.requestPermission();
        if (perm !== 'granted') { gatePushOverlay(perm === 'denied' ? 'bloqueado' : 'pedir'); return; }
        msg.textContent = 'Activando…';
        await asegurarSuscripcion();
        ov.remove(); try { sOk(); } catch (e) {}
      } catch (e) {
        // con permiso dado, un fallo de red al registrar NO bloquea: se reintenta en el próximo ingreso
        if (Notification.permission === 'granted') { ov.remove(); setTimeout(() => gatePush(), 60000); }
        else msg.textContent = PSM.t('⚠️ ' + ((e && e.message) || 'No se pudo activar'));
      }
    };
  }
  async function gatePush() {
    if (!_pushSoportado()) { gatePushOverlay('nosoporta'); return; }
    if (Notification.permission !== 'granted') { gatePushOverlay(Notification.permission === 'denied' ? 'bloqueado' : 'pedir'); return; }
    const ov = document.getElementById('push-gate'); if (ov) ov.remove();
    try { await asegurarSuscripcion(); } catch (e) { /* sin red: se reintenta al volver */ }
  }
  window._gatePush = gatePush;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible' || !window._muelleLogueado) return;
    pingPresencia(false);
    gatePush();   // si revocó el permiso, vuelve a bloquear
  });

  const G_SVG = '<svg width="18" height="18" viewBox="0 0 48 48"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9 3.5l6.7-6.7C35.6 2.4 30.2 0 24 0 14.6 0 6.5 5.4 2.5 13.2l7.8 6.1C12.2 13.4 17.6 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17.5z"/><path fill="#FBBC05" d="M10.3 28.7a14.5 14.5 0 0 1 0-9.4l-7.8-6.1a24 24 0 0 0 0 21.6l7.8-6.1z"/><path fill="#34A853" d="M24 48c6.2 0 11.4-2 15.2-5.5l-7.5-5.8c-2.1 1.4-4.7 2.2-7.7 2.2-6.4 0-11.8-3.9-13.7-9.8l-7.8 6.1C6.5 42.6 14.6 48 24 48z"/></svg>';

  // Equipo Único: entrada con Gmail por invitación
  async function loginGoogleOps() {
    try { sTap(); } catch (e) {}
    await window.SupaAPI.sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: location.origin + location.pathname } });
  }

  function ensureOverlay() {
    let ov = document.getElementById('sl-ov');
    if (!ov) { ov = document.createElement('div'); ov.id = 'sl-ov'; ov.className = 'sl-ov sl-hide'; document.body.appendChild(ov); }
    return ov;
  }
  const hideLogin = () => { const ov = document.getElementById('sl-ov'); if (ov) ov.classList.add('sl-hide'); };

  function renderPick() {
    const ov = ensureOverlay();
    ov.innerHTML = '<img class="sl-brand" src="' + (PSM.on ? 'logos/logo-fondo-oscuro.svg' : 'icon.svg') + '" alt="OPS">' +
      '<div class="sl-logo">Operaciones PS</div><div class="sl-h">Bienvenido</div>' +
      '<div class="sl-sub">Entra con tu cuenta de Google invitada</div>' +
      '<button class="sl-goog" id="sl-goog">' + G_SVG + ' Entrar con Google</button>' +
      '<div class="sl-err" style="max-width:340px;text-align:center;margin-top:14px;">' + (_gerr || '') + '</div>' + PSM.firma();
    const gb = ov.querySelector('#sl-goog'); if (gb) gb.addEventListener('click', loginGoogleOps);
    ov.classList.remove('sl-hide');
  }

  async function abrirLogin() {
    injectCSS(); ensureOverlay();
    renderPick();
  }

  window.addEventListener('DOMContentLoaded', async function () {
    injectCSS();
    origSeleccionar = window.seleccionarOperador;          // el real de app.js
    window.mostrarModalLogin = function () { abrirLogin(); };   // cualquier intento de login → mi overlay
    // cerrar sesión Supabase al cerrar sesión local
    ['cerrarSesion', 'logout'].forEach(n => {
      const o = window[n];
      if (typeof o === 'function') window[n] = function () { try { window.SupaAPI.logout(); } catch (e) {} try { localStorage.removeItem('sot_last_op_id'); } catch (e) {} return o.apply(this, arguments); };
    });
    const tag = document.getElementById('ver-tag'); if (tag && typeof OPS_VERSION !== 'undefined') tag.textContent = OPS_VERSION;
    let sesion = null; try { sesion = await window.SupaAPI.sesion(); } catch (e) {}
    // Equipo Único: sesión Google → resolver identidad (requiere acceso 'muelle')
    // 'provider' es solo el PRIMER modo de ingreso: quien empezó con correo y luego usó Google trae ambos en 'providers'.
    const _am = ((sesion || {}).user || {}).app_metadata || {};
    if (sesion && (_am.provider === 'google' || (_am.providers || []).includes('google'))) {
      try {
        const { data: j, error } = await window.SupaAPI.sb.rpc('equipo_login');
        if (!error && j && j.ok && (j.accesos || {}).muelle) {
          _esAdminMuelle = (j.accesos || {}).muelle === 'admin';
          window._esAdminMuelle = _esAdminMuelle;   // app.js: caja por operador (admin ve todo)
          hideLogin();
          if (typeof origSeleccionar === 'function') origSeleccionar(j.nombre);
          window._muelleLogueado = true;
          pingPresencia(true);
          try { gatePush(); } catch (e) {}
          try { gateHorario(); } catch (e) {}
          if (typeof fetchDashboardData === 'function') fetchDashboardData();
          return;
        }
        _gerr = ((sesion.user && sesion.user.email) || 'Tu Gmail') +
          (j && j.ok ? ' no tiene acceso al Muelle. Pide acceso al administrador.'
            : j && j.error === 'CUENTA_CON_CLAVE' ? ' sí está invitado, pero ese correo ya tenía una cuenta antigua con contraseña y por seguridad no se vinculó. Pide al administrador que borre esa cuenta antigua en Supabase (Authentication → Users) y vuelve a entrar con Google.'
            : ' no está invitado. Pide acceso al administrador.');
        try { await window.SupaAPI.logout(); } catch (e) {}
      } catch (e) {}
      try { localStorage.removeItem('sot_operador'); } catch (e) {}
      abrirLogin();
      return;
    }
    if (sesion) { try { await window.SupaAPI.logout(); } catch (e) {} }   // sesión PIN vieja: no sirve
    try { localStorage.removeItem('sot_operador'); } catch (e) {}
    abrirLogin();
  });
})();
