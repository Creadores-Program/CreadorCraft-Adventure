/* 04-ws.js — WebSocket con cadena de fallbacks de constructores:
 *   window.WebSocket || window.webkitWebSocket || window.MozWebSocket ||
 *   window.OWebSocket || window.msWebSocket
 * Si ninguno existe, expone un estado limpio de no soportado sin romper la UI.
 * El protocolo de juego es estrictamente binario (application/octet-stream). */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    function getWSCtor() {
        /* Modo de conexión (Configuración): "native" usa SOLO el
         * constructor estándar; "auto" mantiene la cadena de respaldo. */
        var st = window.CCAW && window.CCAW.theme && window.CCAW.theme.settings;
        if (st && st.wsMode === 'native') {
            return window.WebSocket || null;
        }
        return window.WebSocket || window.webkitWebSocket || window.MozWebSocket ||
               window.OWebSocket || window.msWebSocket || null;
    }

    function CCAWS() {
        this.ws = null;
        this.handlers = null;
        this.closed = false;
        this._watchdog = null;
        this.lastRecv = 0;
    }

    CCAWS.prototype.isSupported = function () {
        return getWSCtor() !== null;
    };

    /** Nombre del constructor disponible (informativo, para la UI). */
    CCAWS.prototype.ctorName = function () {
        if (window.WebSocket) { return 'WebSocket'; }
        if (window.webkitWebSocket) { return 'webkitWebSocket'; }
        if (window.MozWebSocket) { return 'MozWebSocket'; }
        if (window.OWebSocket) { return 'OWebSocket'; }
        if (window.msWebSocket) { return 'msWebSocket'; }
        return '';
    };

    /** ¿Puede este navegador transportar datos BINARIOS por WebSocket? */
    CCAWS.prototype.isBinarySupported = function () {
        return this.isSupported() && CCAW.CCABuf.hasTypedArrays();
    };

    CCAWS.prototype.isConnected = function () {
        return !!this.ws && this.ws.readyState === 1 /* OPEN */;
    };

    /**
     * handlers: { onOpen(), onMessage(bytesArray), onClose(reason), onError(msg) }
     * Devuelve true si la conexión pudo iniciarse.
     */
    CCAWS.prototype.connect = function (url, handlers) {
        var WS = getWSCtor(), self = this;
        if (!WS) {
            if (handlers && handlers.onError) { handlers.onError('ws-unsupported'); }
            return false;
        }
        if (!CCAW.CCABuf.hasTypedArrays()) {
            if (handlers && handlers.onError) { handlers.onError('binary-unsupported'); }
            return false;
        }
        this.handlers = handlers || {};
        this.closed = false;
        try {
            this.ws = new WS(url);
        } catch (e) {
            this.ws = null;
            if (this.handlers.onError) { this.handlers.onError(String(e && e.message ? e.message : e)); }
            return false;
        }
        this.ws.binaryType = 'arraybuffer';
        if (typeof this.ws.addEventListener === 'function') {
            this.ws.addEventListener('open', function () { self._onOpen(); }, false);
            this.ws.addEventListener('message', function (ev) { self._onMessage(ev); }, false);
            this.ws.addEventListener('close', function (ev) { self._onClose(ev); }, false);
            this.ws.addEventListener('error', function () { self._onError(); }, false);
        } else if (typeof this.ws.attachEvent === 'function') {
            this.ws.attachEvent('onopen', function () { self._onOpen(); });
            this.ws.attachEvent('onmessage', function (ev) { self._onMessage(ev); });
            this.ws.attachEvent('onclose', function (ev) { self._onClose(ev); });
            this.ws.attachEvent('onerror', function () { self._onError(); });
        }
        return true;
    };

    CCAWS.prototype._onOpen = function () {
        if (this.handlers && this.handlers.onOpen) { this.handlers.onOpen(); }
    };

    CCAWS.prototype._onMessage = function (ev) {
        var data = ev && (ev.data !== undefined ? ev.data : ev);
        if (typeof data === 'string') {
            /* Sin soporte binario real (binaryType ignorado): estado limpio. */
            this.close('binary-unsupported');
            return;
        }
        var bytes = CCAW.CCABuf.toByteArray(data);
        if (this.handlers && this.handlers.onMessage) {
            this.handlers.onMessage(bytes);
        }
    };

    CCAWS.prototype._onClose = function (ev) {
        if (this.closed) { return; }
        this.closed = true;
        this._stopWatchdog();
        var reason = '';
        try {
            if (ev && ev.reason) { reason = String(ev.reason); }
        } catch (e) { reason = ''; }
        if (this.handlers && this.handlers.onClose) { this.handlers.onClose(reason); }
    };

    CCAWS.prototype._onError = function () {
        /* El navegador normalmente encadena un close tras el error. */
        if (this.handlers && this.handlers.onError) { this.handlers.onError('ws-error'); }
    };

    /** Envía un Array de bytes. Devuelve true si se pudo despachar. */
    CCAWS.prototype.send = function (bytes) {
        if (!this.ws || this.ws.readyState !== 1) { return false; }
        var ab = CCAW.CCABuf.toArrayBuffer(bytes);
        try {
            if (ab !== null) {
                this.ws.send(ab);
                return true;
            }
            this.ws.send(new window.Uint8Array(bytes));
            return true;
        } catch (e) {
            try {
                var s = '', i, n = bytes.length;
                for (i = 0; i < n; i++) { s += String.fromCharCode(bytes[i] & 0xFF); }
                this.ws.send(s);
                return true;
            } catch (e2) {
                return false;
            }
        }
    };

    /** Cierra la conexión activa (idempotente). */
    CCAWS.prototype.close = function (reason) {
        if (this.ws) {
            try { this.ws.close(); } catch (e) { /* ya cerrado */ }
            this.ws = null;
        }
        if (!this.closed) {
            this.closed = true;
            this._stopWatchdog();
            if (this.handlers && this.handlers.onClose) { this.handlers.onClose(reason || ''); }
        }
    };

    /* Watchdog de inactividad: 120s sin datos => cierre por timeout. */
    CCAWS.prototype.startWatchdog = function (timeoutMs, onTimeout) {
        var self = this;
        this.lastRecv = Date.now();
        this._stopWatchdog();
        this._watchdog = window.setInterval(function () {
            if (self.closed) { self._stopWatchdog(); return; }
            if (Date.now() - self.lastRecv > timeoutMs) {
                self._stopWatchdog();
                if (onTimeout) { onTimeout(); }
                self.close('timeout');
            }
        }, 5000);
    };
    CCAWS.prototype.notifyActivity = function () {
        this.lastRecv = Date.now();
    };
    CCAWS.prototype._stopWatchdog = function () {
        if (this._watchdog) {
            window.clearInterval(this._watchdog);
            this._watchdog = null;
        }
    };

    CCAW.ws = new CCAWS();
})(this);
