/* 14-discord.js — Adaptador del Rich Presence de Discord.
 *
 * Puente con el wrapper de escritorio (JavaFX): el MainActivity expone
 * window.discordRpc (DiscordRpcBridge via JSObject) con el contrato
 *   isAvailable()/isConnected()/isEnabled()/setEnabled(b)/
 *   clearPresence()/updateState(estado, detalles, texto, direccion,
 *   etiquetaBoton) -> boolean
 *
 * Reglas de este adaptador:
 *   - DETECCION SEGURA: sin window.discordRpc (navegador, PWA, Android,
 *     Discord cerrado) TODO es no-op silencioso; nunca lanza ni ensucia
 *     la consola. La cache solo es positiva (la inyeccion puede llegar
 *     tras el arranque).
 *   - 3 ESTADOS: 'menus' (sin invitacion), 'official_server' y
 *     'custom_server' (ambos con boton de invitacion; la URL base la
 *     fija Java, JS solo aporta la etiqueta traducida).
 *   - I18N: todos los textos visibles salen de las claves rpc.* del
 *     idioma de la pagina (localizacion estatica del build); al ser
 *     parte del payload, un cambio de idioma implica payload distinto
 *     y la deduplicacion lo reenvia sola.
 *   - ANTI-SPAM IPC: deduplicacion (payload identico al ultimo
 *     despachado = no-op, cancelando tambien el pendiente) + debounce
 *     de cola (rafagas de navegacion entre menus -> 1 solo envio, el
 *     mas reciente); las entradas a partida (setServer) van INMEDIATAS.
 *   - CICLO DE VIDA: beforeunload/pagehide limpian la presencia; al
 *     arrancar se anuncia 'menus'.
 *   - PREFERENCIA DEL JUGADOR (settings.discordRpc, ajustes > Red y
 *     almacenamiento): fila visible SOLO con puente (isSupported);
 *     desactivar limpia la presencia y encola nada; reactivar reenvia
 *     el estado logico vigente. El puente Java sobrevive a recargas:
 *     el ajuste se re-aplica al arrancar (init).
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var on = CCAW.compat.on;

    var STATE_MENUS = 'menus';
    var STATE_OFFICIAL = 'official_server';
    var STATE_CUSTOM = 'custom_server';

    /* Discord limita el IPC (~5 actualizaciones / 20 s): el debounce
     * colapsa las rafagas de navegacion entre menus en un solo envio. */
    var DEBOUNCE_MS = 1500;

    function CCADiscord() {
        this._bridgeCache = null;
        this._last = null;     /* ultimo payload DESPACHADO (dedup) */
        this._pending = null;  /* payload esperando al debounce */
        this._current = null;  /* estado LOGICO actual (seguira actualizando deshabilitado) */
        this._timer = null;
        this._enabled = true;  /* preferencia del jugador (settings.discordRpc) */
    }

    /** Clave i18n del idioma de la pagina (localizacion estatica). */
    CCADiscord.prototype._str = function (key) {
        var s = (CCAW.config && CCAW.config.strings) || {};
        return s[key] !== undefined ? s[key] : key;
    };

    /** Deteccion segura del puente; cache SOLO positiva (inyeccion
     *  tardia posible: el puente se registra tras SUCCEEDED). */
    CCADiscord.prototype._bridge = function () {
        if (this._bridgeCache) { return this._bridgeCache; }
        var b = null;
        try {
            var o = window.discordRpc;
            if (o && typeof o.updateState === 'function' &&
                typeof o.clearPresence === 'function' &&
                typeof o.setEnabled === 'function') {
                b = o;
            }
        } catch (e) { b = null; }
        if (b) { this._bridgeCache = b; }
        return b;
    };

    /** ¿Payload identico al ultimo despachado (o al pendiente)? */
    CCADiscord.prototype._samePayload = function (a, b) {
        return !!(a && b &&
            a.state === b.state &&
            a.details === b.details &&
            a.text === b.text &&
            a.serverAddress === b.serverAddress &&
            a.inviteLabel === b.inviteLabel);
    };

    /** Despacha el payload al puente (nunca lanza). */
    CCADiscord.prototype._dispatch = function (payload) {
        var b = this._bridge();
        if (!b) { return; }
        try {
            b.updateState(payload.state, payload.details, payload.text,
                          payload.serverAddress, payload.inviteLabel);
        } catch (e) { /* puente roto: silencio seguro */ }
        this._last = payload;
    };

    CCADiscord.prototype._cancelTimer = function () {
        if (this._timer) {
            window.clearTimeout(this._timer);
            this._timer = null;
        }
    };

    /** Encola con debounce (menus). Latest-wins: rafagas -> 1 envio.
     *  Deshabilitado: solo se recuerda el estado logico (_current) para
     *  reanudarlo si el jugador reactiva la presencia. */
    CCADiscord.prototype._push = function (payload) {
        var self = this;
        this._current = payload;
        if (!this._enabled) { return; }
        this._pending = payload;
        if (this._samePayload(payload, this._last)) {
            /* Sin cambios reales: no molestar a Discord y cancelar
             * cualquier pendiente que también haya quedado obsoleto. */
            this._pending = null;
            this._cancelTimer();
            return;
        }
        this._cancelTimer();
        this._timer = window.setTimeout(function () {
            self._timer = null;
            if (self._pending && !self._samePayload(self._pending, self._last)) {
                self._dispatch(self._pending);
            }
            self._pending = null;
        }, DEBOUNCE_MS);
    };

    /** Envio INMEDIATO (entrar a partida): transicion significativa. */
    CCADiscord.prototype._pushNow = function (payload) {
        this._current = payload;
        if (!this._enabled) { return; }
        this._cancelTimer();
        this._pending = null;
        if (this._samePayload(payload, this._last)) { return; }
        this._dispatch(payload);
    };

    /* ================= API publica ================= */

    /** ¿Existe el puente window.discordRpc del wrapper? (Configuracion
     *  muestra la fila de Discord solo cuando esto es true; deteccion
     *  barata y repetible — la inyeccion puede llegar tarde). */
    CCADiscord.prototype.isSupported = function () {
        return !!this._bridge();
    };

    /** Estado legible para Configuracion (diagnostico en vivo):
     *  'unsupported' sin puente | 'connected' handshake hecho |
     *  'disabled' pref desactivada | 'detected' Discord presente sin
     *  conectar | 'missing' sin Discord local (se reconecta solo). */
    CCADiscord.prototype.status = function () {
        var b = this._bridge();
        if (!b) { return 'unsupported'; }
        var conn = false, avail = false;
        try { conn = !!b.isConnected(); } catch (e1) { conn = false; }
        if (conn) { return 'connected'; }
        if (!this._enabled) { return 'disabled'; }
        try { avail = !!b.isAvailable(); } catch (e2) { avail = false; }
        return avail ? 'detected' : 'missing';
    };

    /**
     * Preferencia del jugador (ajustes > Red y almacenamiento):
     * activar/desactivar el Rich Presence. Desactivar limpia la
     * presencia actual; reactivar reenvia el estado logico vigente
     * (menus o servidor) sin esperar al proximo cambio de pantalla.
     */
    CCADiscord.prototype.setEnabled = function (enable) {
        this._enabled = !!enable;
        var b = this._bridge();
        if (!b) { return; }
        if (!this._enabled) {
            this._cancelTimer();
            this._pending = null;
            /* El puente de Java deshabilita el cliente y limpia la
             * presencia atomica (DiscordRpcBridge.setEnabled). */
            try { b.setEnabled(false); } catch (e) { /* silencio seguro */ }
        } else {
            try { b.setEnabled(true); } catch (e) { /* silencio seguro */ }
            var cur = this._current;
            if (cur) { this._dispatch(cur); }
        }
    };

    /** Estado 1: en menus (sin invitacion ni direccion). */
    CCADiscord.prototype.menus = function () {
        this._push({
            state: STATE_MENUS,
            details: this._str('rpc.menus.details'),
            text: this._str('rpc.text.default'),
            serverAddress: null,
            inviteLabel: null
        });
    };

    /**
     * Estados 2/3: dentro de un servidor.
     * @param official true = servidor oficial (2), false = comunidad (3)
     * @param name     nombre del servidor (solo comunidad: se anade a detalles)
     * @param addr     direccion (solo comunidad: la une Java al texto)
     * @param players  jugadores conectados si se conocen (opcional)
     */
    CCADiscord.prototype.setServer = function (official, name, addr, players) {
        var details;
        var text;
        if (official) {
            details = this._str('rpc.official.details');
            addr = null;              /* el oficial no publica direccion */
        } else {
            details = this._str('rpc.custom.details') +
                (name ? ' \u2014 ' + name : '');
        }
        if (typeof players === 'number' && players >= 0) {
            text = this._str('rpc.text.players').replace('%s', String(players));
        } else {
            text = this._str('rpc.text.default');
        }
        this._pushNow({
            state: official ? STATE_OFFICIAL : STATE_CUSTOM,
            details: details,
            text: text,
            serverAddress: official ? null : (addr || null),
            inviteLabel: this._str('rpc.invite')
        });
    };

    /** Limpia la presencia (cierre/recarga de pagina). */
    CCADiscord.prototype.clear = function () {
        this._cancelTimer();
        this._pending = null;
        this._last = null;
        var b = this._bridge();
        if (b) {
            try { b.clearPresence(); } catch (e) { /* silencio seguro */ }
        }
    };

    /** Hook de pantallas (10-ui.js show()): menus -> estado 1. Las
     *  pantallas de juego no tocan: al entrar a partida llama
     *  setServer() el modulo de juego (11-game.js). */
    CCADiscord.prototype.onScreen = function (screenId) {
        if (screenId === 'screen-menu' || screenId === 'screen-play' ||
            screenId === 'screen-settings' || screenId === 'screen-account' ||
            screenId === 'screen-servers') {
            this.menus();
        }
    };

    /** Arranque: preferencia persistida (settings.discordRpc), presencia
     *  inicial de menus + limpieza al cerrar. */
    CCADiscord.prototype.init = function () {
        var self = this;
        var st = CCAW.theme && CCAW.theme.settings;
        this._enabled = !(st && st.discordRpc === false);
        if (!this._enabled) {
            /* Alinea un puente recien inyectado (objeto Java nuevo) con
             * la preferencia guardada; no hay presencia que limpiar. */
            var b = this._bridge();
            if (b) {
                try { b.setEnabled(false); } catch (e) { /* silencio */ }
            }
        }
        on(window, 'beforeunload', function () { self.clear(); });
        on(window, 'pagehide', function () { self.clear(); });
        this.menus();
    };

    CCAW.discord = new CCADiscord();
})(this);
