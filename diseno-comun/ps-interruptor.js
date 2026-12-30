/* PS · Interruptor del diseño para apps sin empaquetador. Va en <head>, sin defer, ANTES de las hojas de estilo:
     <script src="diseno-comun/ps-interruptor.js"></script>
   ?diseno=anterior o ?diseno=b se guarda en el equipo (ps_diseno). Sin elección manda POR_DEFECTO.
   Para devolver a todos al estilo anterior: cambiar POR_DEFECTO en la carpeta que manda, sellar, copiar y publicar;
   o en una sola app, <script src="..." data-por-defecto="anterior">. */
(function () {
  var POR_DEFECTO = (document.currentScript && document.currentScript.getAttribute('data-por-defecto')) || 'b';
  try {
    var q = new URLSearchParams(location.search).get('diseno'), k = 'ps_diseno';
    if (q === 'b' || q === 'anterior') localStorage.setItem(k, q);
    var v = localStorage.getItem(k) || POR_DEFECTO, h = document.documentElement;
    if (v === 'b') h.setAttribute('data-ps', 'b'); else h.removeAttribute('data-ps');
  } catch (e) {}
})();
