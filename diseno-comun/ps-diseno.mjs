// PS · Diseño común: signo LevoDev, íconos de las apps y firma. Sin dependencias; igual en hotel, muelle y panel.
// Todo son constantes fijas: nada de lo que escribe una persona pasa por aquí.

export const SIGNO = '<svg class="ps-signo" viewBox="120 120 272 272" fill="currentColor" aria-hidden="true"><rect x="120" y="120" width="80" height="80" rx="14"/><rect x="120" y="216" width="80" height="80" rx="14"/><rect x="120" y="312" width="80" height="80" rx="14"/><rect x="216" y="312" width="80" height="80" rx="14"/><rect x="312" y="312" width="80" height="80" rx="14"/><circle cx="352" cy="160" r="40"/></svg>';

// familia K: cuadro 512, radio 112, un signo de la app y el punto dorado
const APPS = {
  muelle: ['#0B1A3A', '#93C5FD', 'M120 318h272l-44 74H164zM244 112v174H132zM278 176l92 110h-92z'],
  hotel: ['#23092A', '#F0ABFC', 'M104 168h40v120h120v-72h90a54 54 0 0 1 54 54v122h-44v-48H148v48h-44zM204 208a36 36 0 1 0 0 72a36 36 0 0 0 0-72z'],
  panel: ['#14200A', '#BEF264', 'M128 248h64v144h-64zM224 168h64v224h-64zM320 232h64v160h-64z'],
};
export function iconoApp(app) {
  const [fondo, claro, d] = APPS[app];
  return `<svg viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="112" fill="${fondo}"/><path d="${d}" fill="${claro}"/><circle cx="388" cy="124" r="36" fill="#FBBF24"/></svg>`;
}

// íconos de trazo (viewBox 24)
export const TRAZOS = {
  alerta: 'M12 3.5 21.5 20h-19zM12 10v4.5M12 17.5h.01',
};

export const firma = (nombreApp) => `<span>${SIGNO}Hecho con ${nombreApp} · LevoDev</span><small>levodev.app</small>`;
export const franjaTicket = (nombreApp) => `${SIGNO}<b>Hecho con ${nombreApp} · levodev.app</b><small>Tu negocio, inteligente y bajo control.</small>`;

// Apps sin empaquetador: <script type="module" src="diseno-comun/ps-diseno.mjs"></script> deja window.PSDiseno.
if (typeof window !== 'undefined') window.PSDiseno = { SIGNO, TRAZOS, iconoApp, firma, franjaTicket };
