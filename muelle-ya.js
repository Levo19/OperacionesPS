/* Muelle: lo que ya existe y se puede ver. Va después de app.js. */
(() => {
    const Y = window.Ya, L = window.Llegar; if (!Y) return;
    const vistas = new Map();   // las lanchas que pasaron por la pantalla: una anulada o cerrada ya no viene en la lista
    const pintar = window.renderOperaciones;
    window.renderOperaciones = function (ops) { (ops || []).forEach(o => { if (o && o.id) vistas.set(o.id, o); }); return pintar.apply(this, arguments); };
    const ESTADO = { Abierta: 'abierta', En_Viaje: 'ya zarpó', Cerrada: 'cerrada', Cancelada: 'anulada' };
    function lancha(id, estado) {
        const o = (window.operacionesData || []).find(x => x.id === id) || vistas.get(id);
        if (!o) return 'Esa lancha ya no está en la lista de hoy.';
        const gente = (o.manifiesto || []).filter(m => !/cancelado/i.test(m.estado || ''));
        return Y.ficha(o.bote || 'Lancha', [['', [['Estado', ESTADO[estado || o.estado] || estado || o.estado], ['Fecha', o.fecha ? L.dia(o.fecha) : ''], ['Hora', o.hora_salida], ['Capitán', o.capitan], ['Pasajeros', gente.reduce((a, m) => a + (parseInt(m.pax) || 0), 0) + (o.capacidad ? ' de ' + o.capacidad : '')], ['Código', o.id]]],
            ['A bordo', gente.map(m => [m.nombreContacto || m.contacto || 'Sin nombre', (parseInt(m.pax) || 0) + ' pax'])]]);
    }
    function pagos(mov) {
        const todos = (window.cajaData || []).filter(c => c.id_movimiento === mov), l = todos.filter(_cajaEsMia);   // como en Finanzas: cada operador, los suyos
        if (!todos.length) return 'Ese pago no está en la caja de hoy. Pide al administrador que lo revise.';
        if (!l.length) return 'Ese pago lo registró otra persona. Pide al administrador que lo revise.';
        return Y.ficha(todos.length === 1 ? 'El pago de este embarque' : 'Los pagos de este embarque', [['', l.map(c => [(c.categoria || 'Cobro').replace(/_/g, ' ') + (c.operador ? ' · ' + c.operador : ''), Y.soles(c.monto) + (c.metodo_pago ? ' · ' + c.metodo_pago : '')]).concat(l.length < todos.length ? [['Hay otro pago', 'Lo registró otra persona. Pide al administrador que lo revise.']] : [])]]);
    }
    // lo que espera en este celular: se lee del diario, así que sirve sin señal
    const espera = (es) => _qRead().filter(i => i.action === 'registrar_transaccion' && i.payload && (i.intentos || 0) < _Q_MAX_INTENTOS_ERR && es(i.payload));
    const verEspera = (es) => Object.assign(() => {
        const l = espera(es); if (!l.length) return 'Ya subió. Revísalo en Finanzas.';
        return Y.ficha(l.length === 1 ? 'El registro sin subir' : 'Los registros sin subir', l.map(i => [l.length > 1 ? new Date(i.ts).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' }) : '', [
            [(i.payload.categoria || 'Cobro').replace(/_/g, ' '), Y.soles(i.payload.monto)], ['Cómo pagó', i.payload.metodo_pago], ['Comentario', i.payload.comentarios], ['Registrado', new Date(i.ts).toLocaleTimeString('es-PE', { hour: '2-digit', minute: '2-digit' })]]]), navigator.onLine ? ['Subir ahora', () => { _processOfflineQueue(); }] : null);
    }, { sinSenal: true });

    // qué tiene para mostrar cada «no» de la base
    function de(accion, p, msg) {
        let m;
        if (/^CERRADA:/.test(msg) && p.id_operacion) return ['Esa lancha ya zarpó o está cerrada', 'No se guardó el cambio.', 'Ver la lancha', () => lancha(p.id_operacion)];
        if ((m = /^ESTADO:.*ya está (\w+)/.exec(msg)) && p.id_operacion) return ['Esa lancha ya está ' + (ESTADO[m[1]] || m[1]), 'No se cambió nada.', 'Ver la lancha', () => lancha(p.id_operacion, m[1])];
        if (/^TIENE_PAGOS:/.test(msg) && p.id_mov) return ['Ese embarque ya tiene pagos', 'Primero hay que anular sus pagos en Finanzas.', 'Ver los pagos', () => pagos(p.id_mov)];
        return null;
    }
    const mandar = window.fetchPostBg;
    window.fetchPostBg = function (accion, p) {
        return mandar.apply(this, arguments).then(r => { const d = r && r.status === 'error' && de(accion, p || {}, String(r.message || '')); if (d) Object.defineProperty(r, '_ya', { value: d }); return r; });
    };
    Object.assign(Y, {
        rechazo(r) { if (!r || !r._ya) return false; Y.hay(...r._ya); return true; },
        lancha: (id) => Y.abrir(Object.assign(() => lancha(id), { sinSenal: true })),
        embarqueSinSubir: (mov, cat) => Y.hay('Este embarque ya tiene un registro sin subir', 'Está en este celular. Espera a que suba: no lo registres otra vez.', 'Ver el registro', verEspera(p => p.id_movimiento === mov && (p.categoria || 'Cobro') === cat)),
        // true: es otro pago distinto
        async otroPago(monto, contacto, comentario) {
            const r = await L.hoja('Ya hay ' + Y.soles(monto) + ' de este contacto sin subir', '<p>¿Este es otro pago distinto?</p>', [['Ver el registro', 'ver'], ['Sí, es otro pago', 'otro'], ['Cancelar', '']]);
            if (r === 'ver') await Y.abrir(verEspera(p => (p.categoria || 'Cobro') === 'Cobro' && p.id_contacto === contacto && (!/^CON-00/i.test(contacto) || (p.comentarios || '') === comentario)));
            return r === 'otro';
        },
    });
})();
