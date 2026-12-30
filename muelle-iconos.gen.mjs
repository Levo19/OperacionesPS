// Genera muelle-iconos.css desde la tabla de muelle-diseno.js:  node muelle-iconos.gen.mjs
// Cambia el dibujo de cada ícono Font Awesome por el trazo de la casa, sin tocar el HTML de la app.
import fs from 'node:fs';
import { createRequire } from 'node:module';
const { ICONOS, FA } = createRequire(import.meta.url)('./muelle-diseno.js');

const url = (d) => `url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='black' stroke-width='2' stroke-linecap='round' stroke-linejoin='round'><path d='${d}'/></svg>`)}")`;
const B = 'html[data-ps="b"]';
const porTrazo = {};
for (const [fa, n] of Object.entries(FA)) {
  if (!ICONOS[n]) throw new Error(`falta el trazo ${n} (fa-${fa})`);
  (porTrazo[n] ||= []).push(fa);
}
const css = [
  '/* GENERADO por muelle-iconos.gen.mjs desde muelle-diseno.js: no se edita a mano. */',
  `${B} :is(.fas,.fab,.far)::before{content:""!important;display:inline-block;width:1.15em;height:1.15em;vertical-align:-.18em;background:currentColor;-webkit-mask:var(--ps-trazo) center/contain no-repeat;mask:var(--ps-trazo) center/contain no-repeat}`,
  ...Object.entries(porTrazo).map(([n, fas]) => `${B} :is(${fas.map((f) => `.fa-${f}`).join(',')}){--ps-trazo:${url(ICONOS[n])}}`),
  '',
].join('\n');
fs.writeFileSync(new URL('./muelle-iconos.css', import.meta.url), css);
console.log(`muelle-iconos.css: ${Object.keys(FA).length} clases, ${Object.keys(porTrazo).length} trazos`);
