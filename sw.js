// Service Worker — Operaciones PS
const CACHE_NAME = 'ops-v111';
const SHELL = [
    './index.html',
    './app.js?v=72',
    './supabase-data.js?v=72',
    './supabase-shim.js?v=72',
    './comprobante-share.js?v=72',
    './logo.png',
    './manifest.json',
    './icon.svg',
    './logos/icono.svg',
    './logos/icono-192.png',
    './logos/ficha-640.png',
    './logos/favicon.svg',
    './logos/logo-fondo-oscuro.svg',
    './muelle-diseno.js?v=72',
    './muelle-diseno.css?v=72',
    './muelle-iconos.css?v=72',
    './diseno-comun/ps-interruptor.js?v=72',
    './diseno-comun/ps-diseno.css?v=72',
    './diseno-comun/ps-diseno.mjs?v=72',
    './diseno-comun/letras/inter.woff2',
    './diseno-comun/letras/jetbrains-mono.woff2',
    './diseno-comun/letras/space-grotesk.woff2'
];

// Instalación: cachear la shell de la app
self.addEventListener('install', e => {
    e.waitUntil(
        caches.open(CACHE_NAME).then(cache => cache.addAll(SHELL.map(u => new Request(u, { cache: 'reload' }))))
    );
    // Sin skipWaiting: la página pide el relevo cuando no hay nada a medias (ver index.html).
});
self.addEventListener('message', e => { if (e.data === 'activar') self.skipWaiting(); });

// Activación: limpiar caches viejos
self.addEventListener('activate', e => {
    e.waitUntil(
        caches.keys().then(keys =>
            Promise.all(keys.filter(k => k.startsWith('ops-') && k !== CACHE_NAME).map(k => caches.delete(k)))
        )
    );
    self.clients.claim();
});

// Fetch: estrategia mixta
self.addEventListener('fetch', e => {
    let url = e.request.url;

    // Solo GET es cacheable. HEAD/POST/etc → red nativa (Cache.put revienta con HEAD).
    if (e.request.method !== 'GET') return;

    // En desarrollo local (localhost / 127.0.0.1) → siempre red, nunca cache
    if (url.includes('localhost') || url.includes('127.0.0.1')) {
        e.respondWith(fetch(e.request));
        return;
    }

    // Supabase → NO interceptar: que el navegador la maneje nativo. Si el SW hace
    // respondWith(fetch(...)), el abort/timeout de la página no se propaga y la
    // petición queda colgada ("Conectando..." infinito). Sin respondWith = nativo.
    if (url.includes('supabase.co')) return;

    // Llamadas a APIs externas → siempre red (nunca cachear respuestas del servidor)
    if (url.includes('googleapis.com')) {
        e.respondWith(fetch(e.request).catch(() =>
            new Response(JSON.stringify({ error: 'Sin conexión' }), {
                headers: { 'Content-Type': 'application/json' }
            })
        ));
        return;
    }

    // CDN externos (Tailwind, Font Awesome) → red primero, cache como respaldo
    if (url.includes('cdn.tailwindcss.com') || url.includes('cdnjs.cloudflare.com')) {
        e.respondWith(
            fetch(e.request)
                .then(res => {
                    let clone = res.clone();
                    if (e.request.method === "GET") caches.open(CACHE_NAME).then(c => c.put(e.request, clone)).catch(() => {});
                    return res;
                })
                .catch(() => caches.match(e.request))
        );
        return;
    }

    // Piezas del diseño → del caché de ESTA versión, para no mezclar hojas viejas con nuevas.
    if (/\/(diseno-comun\/|muelle-diseno\.|muelle-iconos\.|logos\/)/.test(url)) {
        e.respondWith(caches.open(CACHE_NAME).then(async c => (await c.match(e.request)) || fetch(e.request)));
        return;
    }

    // Shell local (index.html, app.js) → red primero CON TIMEOUT de 4s, cache como respaldo.
    // Sin el timeout, al reabrir la PWA en iPhone con la red "despertando" el fetch del
    // index.html podía colgarse → pantalla en blanco/congelada. Ahora: 4s y arranca del
    // caché (y la red fresca actualiza el caché para la próxima).
    e.respondWith((async () => {
        const network = fetch(e.request).then(res => {
            if (res.ok) {
                const clone = res.clone();
                if (e.request.method === "GET") caches.open(CACHE_NAME).then(c => c.put(e.request, clone)).catch(() => {});
            }
            return res;
        });
        const timeout = new Promise(resolve => setTimeout(() => resolve(null), 4000));
        const winner = await Promise.race([network, timeout.then(() => null)]).catch(() => null);
        if (winner) return winner;
        // index.html solo sirve de respaldo para abrir la página, nunca en lugar de un script o una hoja
        const cached = await caches.match(e.request) || (e.request.mode === 'navigate' ? await caches.match('./index.html') : null);
        if (cached) { network.catch(() => {}); return cached; }   // red sigue en 2º plano actualizando caché
        return network.catch(() => new Response('Sin conexión', { status: 503 }));
    })());
});

// ── Web Push del VIGÍA del muelle (8-nov-2026): recordatorios al operador ──
self.addEventListener('push', e => {
    let d = {};
    try { d = e.data ? e.data.json() : {}; } catch (_) { d = { title: 'Operaciones PS', body: e.data ? e.data.text() : '' }; }
    e.waitUntil(self.registration.showNotification(d.title || 'Operaciones PS', {
        body: d.body || '',
        icon: d.icon || './logos/icono-192.png',
        badge: d.badge || './logo.png',
        tag: d.tag || 'muelle-recordatorio',   // el nuevo reemplaza al anterior (no se apilan)
        renotify: true,
        requireInteraction: !!d.requireInteraction,
        vibrate: [120, 60, 120, 60, 200],
        data: { url: d.url || './' }
    }));
});
self.addEventListener('notificationclick', e => {
    e.notification.close();
    const target = new URL((e.notification.data && e.notification.data.url) || './', self.location.href).href;
    e.waitUntil(clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
        for (const c of list) { if ('focus' in c) return c.focus(); }
        return clients.openWindow(target);
    }));
});
