/* «Eso ya existe»: cuando la app lo dice, un botón abre justo eso. Va después de llegar.js, de donde toma la hoja.
   Todo sale encima y solo se lee: lo que la persona estaba llenando queda como estaba. */
window.Ya = (() => {
  const L = window.Llegar; if (!L) return null;
  let ultimo = 0;
  // ver() puede devolver una frase: por qué no se pudo mostrar
  async function abrir(ver) {
    try { const no = navigator.onLine || ver.sinSenal ? await ver() : 'No hay señal. Prueba cuando vuelva.'; if (typeof no === 'string') L.decir(no); }
    catch (e) { L.decir('No se pudo abrir. Prueba otra vez.'); }
  }
  async function hay(titulo, frase, boton, ver) {
    ultimo = Date.now();
    if (await L.hoja(titulo, `<p>${L.esc(frase)}</p>`, [[boton, 'ver'], ['Seguir aquí', '']]) === 'ver') await abrir(ver);
  }
  const filas = (xs) => { const l = xs.filter((x) => x && x[1] !== '' && x[1] != null); return l.length ? `<ul>${l.map(([a, b]) => `<li><b>${L.esc(a)}</b><span>${L.esc(b)}</span></li>`).join('')}</ul>` : ''; };
  // grupos: [[subtítulo, filas], …] · accion: [texto, función]
  async function ficha(titulo, grupos, accion) {
    const h = grupos.map(([t, xs]) => { const f = filas(xs); return f && (t ? `<h3>${L.esc(t)}</h3>` : '') + f; }).join('');
    if (await L.hoja(titulo, h || '<p>No hay más datos.</p>', [...(accion ? [[accion[0], 'a']] : []), ['Cerrar', '']]) === 'a') await accion[1]();
  }
  const soles = (n, usd) => (usd ? 'US$ ' : 'S/ ') + (Number(n) || 0).toFixed(2);
  return { hay, ficha, abrir, soles, dijo: () => Date.now() - ultimo < 1500 };   // dijo: ya salió la hoja, no hace falta otra ventana con lo mismo
})();
