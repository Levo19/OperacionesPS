// Diseño B del MUELLE: íconos de trazo, emojis cambiados en su origen y lo que se añade a la pantalla.
// No lee ni escribe datos y no toca ninguna llamada. Con ?diseno=anterior no hace nada:
// PSM.ic() devuelve el emoji de hoy y PSM.t() el texto igual.
(function () {
    // Trazos de la maqueta aprobada (maqueta-2/fuente/base.js), viewBox 24. Se definen solo aquí.
    var ICONOS = {
        barco: 'M3 16h18l-2.5 4h-13zM12 3v11M12 3l7 10h-7M12 6l-5 7h5',
        ancla: 'M12 8a2.5 2.5 0 1 0 0-5a2.5 2.5 0 1 0 0 5M12 8v13M5 13c0 5 4 8 7 8s7-3 7-8M9 11h6',
        lista: 'M8 6h12M8 12h12M8 18h12M4 6h.1M4 12h.1M4 18h.1',
        grafico: 'M4 17l5-5 4 4 7-8M15 8h5v5',
        barras: 'M4 18V8h4v10M10 18V5h4v13M16 18v-7h4v7',
        calendario: 'M4 6h16v14H4zM4 10h16M8 3v5M16 3v5',
        billete: 'M3 7h18v10H3zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
        cartera: 'M4 7h15v13H4zM4 7l11-4v4M19 12h-4v3h4',
        tarjeta: 'M3 6h18v12H3zM3 10h18M7 15h4',
        celular: 'M7 3h10v18H7zM11 18h2',
        banco: 'M3 10l9-6 9 6zM5 10v8M10 10v8M14 10v8M19 10v8M3 20h18',
        mas: 'M12 5v14M5 12h14',
        menos: 'M5 12h14',
        x: 'M6 6l12 12M18 6L6 18',
        ok: 'M5 12l5 5L20 7',
        okd: 'M2 13l4 4 8-10M10 16l1 1 9-11',
        okc: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M8 12l3 3 5-6',
        lapiz: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3',
        basura: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
        camara: 'M4 8h3l2-3h6l2 3h3v11H4zM12 9.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z',
        imagen: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
        lupa: 'M11 4.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13zM16 16l4 4',
        persona: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
        gente: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2.5 20c0-4 3-6 6.5-6s6.5 2 6.5 6M16 4.5a3.5 3.5 0 0 1 0 6.5M18 14.5c2.5.8 3.5 3 3.5 5.5',
        edificio: 'M5 21V3h10v18M15 9h4v12M3 21h18M8 7h4M8 11h4M8 15h4',
        manos: 'M3 8l5-2 4 3 4-3 5 2v7l-4 1-5 4-5-4-4-1zM12 9l-3 4 2 2 4-3',
        maletin: 'M4 8h16v12H4zM9 8V5h6v3M4 13h16',
        rayo: 'M13 3L5 13h6l-1 8 8-10h-6z',
        adelante: 'M5 12h14M13 6l6 6-6 6',
        subir: 'M12 20V5M6 11l6-6 6 6',
        bajar: 'M12 4v15M6 13l6 6 6-6',
        abajo: 'M5 9l7 7 7-7',
        arriba: 'M5 15l7-7 7 7',
        compartir: 'M12 15V3M7 8l5-5 5 5M5 12v9h14v-9',
        chat: 'M4 5h16v11H9l-5 4zM8 9h8M8 12h5',
        ticket: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
        documento: 'M6 3h9l4 4v14H6zM9 11h7M9 15h7',
        candado: 'M6 11h12v10H6zM8 11V8a4 4 0 0 1 8 0v3',
        campana: 'M4 17h16l-2-3v-4a6 6 0 0 0-12 0v4zM10 20.5h4',
        alerta: 'M12 4l9 16H3zM12 10v4M12 17h.1',
        info: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 11v6M12 7.5v.1',
        refrescar: 'M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7',
        reloj: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l4 2',
        arena: 'M7 3h10M7 21h10M8 3c0 6 8 6 8 9s-8 3-8 9M16 3c0 6-8 6-8 9s8 3 8 9',
        bandera: 'M5 21V4h13l-3 4 3 4H5',
        mapa: 'M12 21s7-6 7-12a7 7 0 0 0-14 0c0 6 7 12 7 12M12 7a2 2 0 1 0 0 4a2 2 0 1 0 0-4',
        ola: 'M3 9q3-3 6 0t6 0t6 0M3 15q3-3 6 0t6 0t6 0',
        globo: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M3 12h18M12 3a14 14 0 0 1 0 18a14 14 0 0 1 0-18',
        deshacer: 'M9 4L4 9l5 5M4 9h10a6 6 0 0 1 0 12h-3',
        compartirFlecha: 'M14 4h6v6M20 4l-9 9M18 14v6H4V6h6',
        sinred: 'M3 3l18 18M5 12a10 10 0 0 1 4-2M9 16a4 4 0 0 1 5-1M12 20v.1M15 10a10 10 0 0 1 4 2',
        red: 'M4 10a12 12 0 0 1 16 0M7 14a7.5 7.5 0 0 1 10 0M12 19h.1',
        regalo: 'M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7C9 7 7 3 10 3s2 4 2 4s0-4 2-4s1 4-2 4',
        etiqueta: 'M3 3h9l9 9-9 9-9-9zM8 8v.1',
        cambiar: 'M4 9h15M15 5l4 4-4 4M20 16H5M9 12l-4 4 4 4',
        prohibido: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M6 6l12 12',
        salvavidas: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18M12 8a4 4 0 1 0 0 8a4 4 0 0 0 0-8M5.6 5.6l3.6 3.6M14.8 14.8l3.6 3.6M18.4 5.6l-3.6 3.6M9.2 14.8l-3.6 3.6',
        punto: 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6'
    };

    // Clase de Font Awesome que usa la app → trazo de la casa (la hoja la genera muelle-iconos.gen.mjs).
    var FA = {
        ship: 'barco', times: 'x', 'sync-alt': 'refrescar', redo: 'refrescar', spinner: 'refrescar', 'circle-notch': 'refrescar',
        store: 'edificio', 'share-square': 'compartirFlecha', 'people-carry': 'manos', clock: 'reloj', history: 'reloj', 'hourglass-half': 'arena',
        'check-circle': 'okc', check: 'ok', 'check-double': 'okd', camera: 'camara', images: 'imagen', users: 'gente', 'user-friends': 'gente',
        'trash-alt': 'basura', 'money-bill-wave': 'billete', 'hand-holding-usd': 'billete', wallet: 'cartera',
        'arrow-up': 'subir', 'arrow-down': 'bajar', 'arrow-right': 'adelante', 'undo-alt': 'deshacer', save: 'ok',
        plus: 'mas', 'plus-circle': 'mas', minus: 'menos', 'minus-circle': 'menos', pen: 'lapiz', 'user-pen': 'lapiz', 'user-edit': 'lapiz',
        'file-invoice-dollar': 'documento', 'exclamation-triangle': 'alerta', 'triangle-exclamation': 'alerta', 'info-circle': 'info',
        bolt: 'rayo', anchor: 'ancla', wifi: 'red', 'wifi-slash': 'sinred', 'satellite-dish': 'red', water: 'ola',
        'user-tie': 'persona', 'user-tag': 'etiqueta', 'user-check': 'persona', tag: 'etiqueta', 'map-marker-alt': 'mapa', lock: 'candado',
        handshake: 'manos', 'clipboard-list': 'lista', 'clipboard-check': 'lista', list: 'lista', whatsapp: 'chat', search: 'lupa',
        'ticket-alt': 'ticket', circle: 'punto', 'chevron-up': 'arriba', 'chevron-down': 'abajo',
        'chart-line': 'grafico', 'chart-bar': 'barras', 'calendar-plus': 'calendario', 'calendar-day': 'calendario',
        building: 'edificio', ban: 'prohibido', 'flag-checkered': 'bandera', download: 'bajar'
    };

    if (typeof module !== 'undefined' && module.exports) { module.exports = { ICONOS: ICONOS, FA: FA }; return; }

    var on = document.documentElement.getAttribute('data-ps') === 'b';
    var EMOJI = /(?![©®™])\p{Extended_Pictographic}️?‍?/gu;
    // La firma oficial, escrita una sola vez para pantallas, hojas y papeles (ESTANDAR_LEVODEV).
    var FIRMA = 'Hecho con LevoDev', WEB = 'levodev.app';
    var svg = function (n) {
        return '<svg class="ps-ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="' + ICONOS[n] + '"/></svg>';
    };
    // Importes: «S/» y la cifra nunca se separan y van como S/ 1,234.50 (solo en el diseño B)
    var dinero = function (s) { if (!on) return s; return String(s).replace(/(S\/|US\$)\s*(-?\d+(?:\.\d+)?)(?![\d,])/g,
    function (_, sim, v) { return sim + '\u00a0' + Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); });
    };
    var PSM = window.PSM = {
    m: dinero,
        on: on,
        svg: svg,
        ic: function (emoji, n) { return on ? svg(n) : emoji; },
        t: function (s) { return on ? String(s).replace(EMOJI, '').replace(/ {2,}/g, ' ').trim() : s; },
        // Palabras nuevas, solo a la vista y solo en el diseño B (ningún valor que se guarde pasa por aquí).
        n: function (antes, ahora) { return on ? ahora : antes; },
        firmaTexto: FIRMA + ' · ' + WEB,
        firma: function () { return on && window.PSDiseno ? '<div class="ps-firma"><span>' + window.PSDiseno.SIGNO + FIRMA + '</span><small>' + WEB + '</small></div>' : ''; },
        // Papel que se manda por WhatsApp: la marca del cliente arriba y la franja LevoDev al pie.
        papel: function (host) {
            if (!on || !window.PSDiseno) return;
            var p = host.querySelector('.fpdf-paper');
            if (p) p.insertAdjacentHTML('beforeend', '<div class="ps-franja">' + window.PSDiseno.SIGNO + '<b>' + PSM.firmaTexto + '</b><small>Tu negocio, inteligente y bajo control.</small></div>');
        }
    };
    if (!on) return;

    var $ = function (s) { return document.querySelector(s); };
    var poner = function (sel, donde, html) { var el = $(sel); if (el) el.insertAdjacentHTML(donde, html); };

    // Emojis escritos en el HTML fijo (lo demás cambia en su origen con PSM.ic / PSM.t).
    var lock = $('#lock-overlay > div'); if (lock) lock.innerHTML = svg('candado');
    var upd = $('#modal-update .text-2xl'); if (upd) upd.innerHTML = svg('subir');
    document.querySelectorAll('select option').forEach(function (o) { o.textContent = PSM.t(o.textContent); });
    // Palabras del HTML fijo: se cambia solo el texto del botón o título, el ícono queda.
    var palabra = function (sel, texto) {
        var el = $(sel); if (!el) return;
        var t = [].filter.call(el.childNodes, function (n) { return n.nodeType === 3 && n.textContent.trim(); }).pop();
        if (t) t.textContent = ' ' + texto;
    };
    palabra('#modal-nueva-reserva h3', 'Nueva reserva');
    palabra('#tab-reservas h2', 'Sala de espera');
    palabra('#tab-reservas button[onclick*="modal-nueva-reserva"]', 'Nueva reserva');
    palabra('#tab-operaciones button[onclick*="modal-abrir-bote"]', 'Abrir lancha');
    palabra('#btn-submit-venta', 'Subir a lancha');
    palabra('#modal-abrir-bote button[onclick="confirmarAbrirBote()"]', 'Abrir lancha');
    poner('button[onclick="abrirModalCaja(\'ingreso\')"]', 'beforeend', '<span class="m-rotulo">Ingreso</span>');
    poner('button[onclick="abrirModalCaja(\'salida\')"]', 'beforeend', '<span class="m-rotulo">Salida</span>');
    var barra = $('body > nav'); if (barra) barra.classList.add('ps-barra');
    var fav = $('link[rel="icon"]'), apple = $('link[rel="apple-touch-icon"]');
    if (fav) fav.href = 'logos/favicon.svg';
    if (apple) apple.href = 'logos/icono-192.png';

    // La pieza común llega como módulo: está lista en DOMContentLoaded.
    document.addEventListener('DOMContentLoaded', function () {
        var P = window.PSDiseno; if (!P) return;
        // Logos aprobados: el muelle es parte de la agencia (ps-renovacion/logos/agencia).
        var icono = '<span class="ps-k"><img src="logos/icono.svg" alt=""></span>';
        poner('#app-title', 'beforebegin', icono);
        var t = $('#app-title');
        if (t) {   // switchTab solo cambia #app-title: la marca del cliente queda debajo
            var caja = document.createElement('div'); caja.className = 'ps-titular';
            t.parentNode.insertBefore(caja, t); caja.appendChild(t);
            caja.insertAdjacentHTML('beforeend', '<small>Paracas Sights &amp; Tours</small>');
        }
        poner('#loading-overlay .lo-ship', 'beforeend', '<img class="m-logo" src="logos/logo-fondo-oscuro.svg" alt="Paracas Sights &amp; Tours">');
        ['#tab-operaciones', '#tab-reservas', '#tab-caja', '#loading-overlay', '#lock-overlay'].forEach(function (s) { poner(s, 'beforeend', PSM.firma()); });
        document.querySelectorAll('body > [id^="modal-"]:not(#modal-backdrop):not(#modal-update):not(#modal-login)').forEach(function (m) {
            m.insertAdjacentHTML('beforeend', PSM.firma());
        });
    });

    // Toque: una vibración corta al apoyar el dedo (la app añade la suya en lo importante).
    var quieto = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    document.addEventListener('pointerdown', function (e) {
        if (quieto || !navigator.vibrate || !e.target.closest || !e.target.closest('button,.nav-item')) return;
        try { navigator.vibrate(8); } catch (_) {}
    }, { passive: true });
})();
