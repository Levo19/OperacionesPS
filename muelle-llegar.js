/* Qué abre cada aviso en el Muelle. Va después de app.js. */
(() => {
    if (!window.Llegar) return;
    const L = window.Llegar, VENTANAS = 'body > [id^="modal-"]:not(#modal-backdrop):not(#modal-update), #_llegada-bs, #_anular-op-bs, #_stale-ops-bs, [id^="facm-"]';
    const abiertas = () => [...document.querySelectorAll(VENTANAS)].filter(e => e.getClientRects().length);
    const pronto = (p, ms) => Promise.race([p, new Promise(ok => setTimeout(() => ok(null), ms))]).catch(() => null);
    const porSubir = () => { const c = _qRead(), n = Math.max(c.length, pendingPostRequests || 0); return { n, salvo: c.length >= n && !c.some(i => i.sinFoto) }; };
    const rechazados = () => _qPendientes().filter(i => (i.intentos || 0) >= _Q_MAX_INTENTOS_ERR);
    L.iniciar({
        listo: () => !!window._muelleLogueado && !document.querySelector('#push-gate, #ps-avisos'),
        aMedias: () => abiertas().length > 0, porSubir,
        abrir: {
            // «Aún no registras nada hoy»: la pantalla donde se registra. Sin señal también sirve: el registro se guarda y sube solo.
            async registro(dia) {
                if (dia !== L.hoy()) return L.decir('Ese aviso es del ' + L.dia(dia) + '. Ese día ya se cerró.');
                const estado = await pronto(window.SupaAPI.estadoApp(), 4000);
                if (estado && !estado.abierta_ahora && !window._esAdminMuelle) return L.decir('La app ya cerró por hoy. No se puede registrar.');
                const r0 = rechazados().length;
                if (porSubir().n > r0) return L.decir('Ya registraste hoy. Falta que termine de subir.');
                if (r0) return void _verRechazados();
                const r = await pronto(window.SupaAPI.sb.rpc('muelle_mis_registros', { p_fecha: dia }), 4000);
                if (r && !r.error && r.data > 0) return L.decir('Ya registraste hoy. No falta nada.');
                if (!(await L.permiso())) return;
                if (abiertas().length) { cerrarModales(); try { cerrarBoletaMuelle(); } catch (e) {} document.querySelectorAll('#_llegada-bs, #_anular-op-bs, #_stale-ops-bs').forEach(e => e.remove()); }
                switchTab('tab-operaciones', 'El Muelle', document.querySelector('.nav-item[onclick*="tab-operaciones"]')); scrollTo(0, 0);
                L.decir('Registra aquí lo de hoy: abre un bote o toca uno.');
            },
            // «Sube todos tus datos»: lo que falta subir, sin mover nada de la pantalla
            async subir() {
                const r = rechazados().length, n = porSubir().n - r;
                if (n <= 0 && r) return void _verRechazados();
                if (n <= 0) return L.decir('Todo está subido. No falta nada.');
                L.decir((n === 1 ? 'Falta 1 registro' : 'Faltan ' + n + ' registros') + (navigator.onLine ? ' por subir. Subiendo…' : ' por subir. Suben solos cuando vuelva la señal.'));
                if (navigator.onLine) _processOfflineQueue();   // solo lo que espera
                if (r) _verRechazados();
            },
        },
    });
})();
