# Diseño común PS (estilo B, guinda y dorado)

Una sola pieza para hotel, muelle y panel. La carpeta que manda es `_archivo/ps-renovacion/diseno-comun/`.
En cada app vive una copia idéntica en `diseno-comun/`. No se edita la copia: se cambia aquí, se sella y se copia a las tres.

    node revisar-diseno.mjs --sellar                    # aquí, tras un cambio
    cp -r . <repo>/diseno-comun                         # a cada app
    node <repo>/diseno-comun/revisar-diseno.mjs         # avisa si alguna se separó

Qué trae: colores, letras (Inter, Space Grotesk, JetBrains Mono; licencia OFL en `letras/`), íconos de las apps,
botones, campos, tarjetas, hojas, avisos, barra inferior, firma LevoDev y ticket.
Se enciende con `<html data-ps="b" data-app="hotel|muelle|panel">`. Sin `data-ps`, la app se ve como antes.

## Cómo usarla en una app

1. Copiar la carpeta entera a `diseno-comun/` en la raíz de la app. Sin bundler: enlazar `diseno-comun/ps-diseno.css`
   después de la hoja propia y cargar `<script type="module" src="diseno-comun/ps-diseno.mjs">` (deja `window.PSDiseno`;
   los módulos corren después de los scripts clásicos, así que se usa al pintar, no al cargar).
2. En `<html>`: `data-app="hotel|muelle|panel"`, y en `<head>` `<script src="diseno-comun/ps-interruptor.js"></script>`, que pone `data-ps="b"` y deja volver atrás
   (hotel: `lib/diseno.ts`; `?diseno=anterior` y clave `ps_diseno` en localStorage). Muelle y panel usan la misma dirección y clave.
3. Nada de rutas que empiecen en `/`: todo relativo, para que funcione también dentro de una subcarpeta.
4. Si el service worker guarda archivos para funcionar sin señal, agregar la carpeta a su lista y subir su versión.

## Clases

| Pieza | Clases |
|---|---|
| Cabecera e ícono de la app | `ps-cab`, `ps-k` (`ps-k-grande`) + `iconoApp('muelle')` |
| Botones | `ps-btn` + `ps-pri` (acción principal), `ps-ok` (cobrar), `ps-sec`, `ps-peligro` |
| Opciones para elegir | `ps-opcion` (+ `on`) |
| Campos y tarjetas | `ps-campo`, `ps-tarjeta` |
| Hojas | `ps-velo`, `ps-hoja` |
| Avisos | `ps-aviso` (+ `err`) con `TRAZOS.alerta` en el error |
| Barra de abajo | `ps-barra` (botón activo: `on`) |
| Firma al pie de pantallas y hojas | `<div class="ps-firma">` + `firma('Nombre de la app')` |
| Ticket | `ps-ticket`, `ps-banda` (marca del cliente), `<div class="ps-franja">` + `franjaTicket(...)` |

## Reglas

- La copia no se edita. Si falta algo común, se pide el cambio en la carpeta que manda; lo propio de una app va en su hoja
  aparte, colgando de `html[data-ps="b"]`, con las variables `--ps-*`.
- La hoja anterior de la app no se toca: es la vuelta atrás. Con el interruptor en «anterior» no se agrega nada a la pantalla.
- Mandan los pasos, nombres y funciones de la app real; lo distinto de la maqueta se anota.
- Ninguna llamada a la base cambia. Sin emojis; letra de 12 px o más; botones de 44 px o más.
- Los colores que no estén en las variables van con su fuente en `SELLO.json`.
