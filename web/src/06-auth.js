/* 06-auth.js — Cliente de la API de autenticación binaria
 * (CreadorCraft-Adventure-Auth, alojada en Render):
 *
 *   POST /wakeup      -> 1 byte 0x00 (despertar el servicio gratuito de
 *                        Render). Si no hay respuesta válida (red/5xx)
 *                        reintenta cada 30 s hasta confirmar 2xx; el
 *                        estado (waking/online/retrying) se expone a la
 *                        UI sin bloquear los menús.
 *   POST /login       -> cuerpo: código de 6 bytes (el que envía el bot de
 *                        Discord). Respuesta: [u8 nombreLen][nombre][32B
 *                        MasterToken].
 *   POST /get-ticket  -> cuerpo: [32B MasterToken][u8 ipLen][IP del servidor
 *                        de juego sin protocolo]. Respuesta: ticket de 6
 *                        bytes (válida ~10s: se pide justo antes de conectar).
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    function CCAAuth(base) {
        this.base = base || (CCAW.config && CCAW.config.authBase) ||
                    'https://creadorcraft-adventure-auth.onrender.com';
        /* Estado del servicio de cuentas expuesto a la UI:
         *   'idle'     - aún no se ha pedido ningún wakeup
         *   'waking'   - petición en vuelo
         *   'online'   - confirmado en línea (HTTP 2xx)
         *   'retrying' - fallo de red/5xx: reintento programado (30 s) */
        this.wakeState = 'idle';
        this._wakeListeners = [];
        this._wakeBusy = false;
        this._wakeTimer = null;
        this.lastOnline = 0;
    }

    /* Reintento cada 30 s exactos y revalidación del estado "online"
     * tras 5 min (el servicio gratuito de Render vuelve a dormirse). */
    CCAAuth.WAKE_RETRY_MS = 30000;
    CCAAuth.WAKE_ONLINE_TTL = 300000;

    /** Suscribe fn(estado) a los cambios de wakeState ('waking',
     *  'online', 'retrying'). Nunca bloquea el flujo local. */
    CCAAuth.prototype.addWakeListener = function (fn) {
        if (typeof fn === 'function') { this._wakeListeners.push(fn); }
    };

    CCAAuth.prototype.getWakeState = function () {
        return this.wakeState;
    };

    CCAAuth.prototype._setWakeState = function (state) {
        this.wakeState = state;
        var i;
        for (i = 0; i < this._wakeListeners.length; i++) {
            try { this._wakeListeners[i](state); } catch (e) { /* UI rota: seguir */ }
        }
    };

    /** POST /wakeup con reintentos automáticos: si falla por falta de
     *  respuesta (error de red, HTTP 5xx o estado no válido), programa
     *  un reintento con window.setTimeout cada 30 s hasta confirmar el
     *  backend en línea (HTTP 2xx: 200/204 del servicio activo). */
    CCAAuth.prototype.wakeup = function () {
        var now = Date.now();
        /* Cadena activa: petición en vuelo o reintento ya programado
         * (nunca se lanzan cadenas duplicadas). */
        if (this._wakeBusy || this._wakeTimer !== null) { return; }
        /* En línea y confirmado hace poco: no re-despertar. */
        if (this.wakeState === 'online' &&
            now - this.lastOnline < CCAAuth.WAKE_ONLINE_TTL) { return; }
        this._wakeAttempt();
    };

    CCAAuth.prototype._wakeAttempt = function () {
        var self = this;
        this._wakeBusy = true;
        this._setWakeState('waking');
        try {
            CCAW.http.post(this.base + '/wakeup', [0x00], function (res) {
                self._wakeBusy = false;
                if (res && res.status >= 200 && res.status < 300) {
                    /* Servicio activo confirmado: dejar de reintentar. */
                    self.lastOnline = Date.now();
                    self._setWakeState('online');
                    return;
                }
                self._scheduleWakeRetry();
            });
        } catch (e) {
            this._wakeBusy = false;
            this._scheduleWakeRetry();
        }
    };

    /** Reintento en 30 s (un solo timer encadenado, ES3 puro). */
    CCAAuth.prototype._scheduleWakeRetry = function () {
        var self = this;
        this._setWakeState('retrying');
        if (this._wakeTimer) { window.clearTimeout(this._wakeTimer); }
        this._wakeTimer = window.setTimeout(function () {
            self._wakeTimer = null;
            self._wakeAttempt();
        }, CCAAuth.WAKE_RETRY_MS);
    };

    /**
     * POST /login con el código de 6 bytes.
     * cb({ ok:boolean, username?:string, token?:Array, error?:string })
     */
    CCAAuth.prototype.login = function (code6, cb) {
        try {
            CCAW.http.post(this.base + '/login', code6, function (res) {
                if (res.status === 401) {
                    /* Código incorrecto o expirado. */
                    cb({ ok: false, error: 'unauthorized' });
                    return;
                }
                if (!res.ok || !res.bytes || res.bytes.length < 1) {
                    cb({ ok: false, error: 'http' });
                    return;
                }
                try {
                    var r = new CCAW.CCABuf(res.bytes);
                    var nameLen = r.readUnsignedByte();
                    var name = '';
                    if (nameLen > 0) { name = CCAW.CCABuf.utf8Decode(r.readBytes(nameLen), 0, nameLen); }
                    var token = r.readBytes(32);
                    cb({ ok: true, username: name, token: token });
                } catch (e) {
                    cb({ ok: false, error: 'bad-response' });
                }
            });
        } catch (e) {
            cb({ ok: false, error: String(e) });
        }
    };

    /**
     * POST /get-ticket.
     * cb({ ok:boolean, ticket?:Array, error?:string })
     * Reintenta automáticamente con retroceso progresivo: el servicio
     * gratuito de Render puede tardar más de 20 segundos en despertar
     * tras el wakeUp (medido: ~21s), así que se espera hasta ~2 minutos
     * antes de rendirse (el usuario puede cancelar desde la pantalla
     * de carga).
     */
    CCAAuth.TICKET_RETRY_DELAYS = [8000, 16000, 24000, 32000, 40000];

    CCAAuth.prototype.getTicket = function (masterToken, serverIp, cb, attempt) {
        var self = this;
        attempt = attempt || 0;
        var w = new CCAW.CCABuf();
        w.writeBytes(masterToken);
        var ipBytes = CCAW.CCABuf.utf8Encode(String(serverIp || ''));
        w.writeUnsignedByte(ipBytes.length);
        w.writeBytes(ipBytes);
        try {
            CCAW.http.post(this.base + '/get-ticket', w.getArray(), function (res) {
                if (res.ok && res.bytes && res.bytes.length === 6) {
                    cb({ ok: true, ticket: res.bytes });
                    return;
                }
                if (res.status === 401) {
                    /* MasterToken inválido/expirado: no reintentar. */
                    cb({ ok: false, error: 'unauthorized' });
                    return;
                }
                var delays = CCAAuth.TICKET_RETRY_DELAYS;
                if (attempt < delays.length) {
                    window.setTimeout(function () {
                        self.getTicket(masterToken, serverIp, cb, attempt + 1);
                    }, delays[attempt]);
                } else {
                    cb({ ok: false, error: 'http' });
                }
            });
        } catch (e) {
            cb({ ok: false, error: String(e) });
        }
    };

    /** Extrae host[:puerto] de una URL ws/wss sin protocolo ni ruta. */
    CCAAuth.prototype.hostFromUrl = function (url) {
        var s = String(url || '');
        s = s.replace('wss://', '').replace('ws://', '');
        if (s.indexOf('wss://') === 0 || s.indexOf('ws://') === 0) { s = s.substring(5); }
        var cut = s.length;
        if (s.indexOf('/') >= 0) { cut = s.indexOf('/'); }
        if (s.indexOf('?') >= 0 && s.indexOf('?') < cut) { cut = s.indexOf('?'); }
        s = s.substring(0, cut);
        /* Quitar el puerto salvo IPv6 con corchetes. */
        if (s.indexOf(']') >= 0) {
            var close = s.indexOf(']');
            if (s.indexOf(':', close) >= 0) { s = s.substring(0, s.indexOf(':', close)); }
        } else if (s.indexOf(':') >= 0) {
            s = s.substring(0, s.indexOf(':'));
        }
        return s;
    };

    CCAW.auth = new CCAAuth();
})(this);
