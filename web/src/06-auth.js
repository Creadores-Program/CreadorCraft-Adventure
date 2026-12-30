/* 06-auth.js — Cliente de la API de autenticación binaria
 * (CreadorCraft-Adventure-Auth, alojada en Render):
 *
 *   POST /wakeup      -> 1 byte 0x00, se IGNORA la respuesta (despertar
 *                        el servicio gratuito de Render; puede dar error).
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
        this.lastWake = 0;
    }

    /** POST /wakeup. Siempre "tiene éxito": los errores se ignoran. */
    CCAAuth.prototype.wakeup = function () {
        var self = this;
        var now = Date.now();
        /* Anti-spam de cortesía: máximo 1 wakeUp cada 30s en esta sesión. */
        if (now - this.lastWake < 30000) { return; }
        this.lastWake = now;
        try {
            CCAW.http.post(this.base + '/wakeup', [0x00], function (res) {
                /* Se ignora si fue correcta o error (servicio gratuito). */
            });
        } catch (e) { /* ignorado a propósito */ }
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
