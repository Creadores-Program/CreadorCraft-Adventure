/* 03-http.js — Cadena HTTP con retrocompatibilidad ES3:
 *   fetch > XMLHttpRequest > ActiveXObject('Microsoft.XMLHTTP')
 * Todas las peticiones del cliente son POST binarios
 * (application/octet-stream), como exige la API de autenticación. */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    /** Respuesta: { ok:boolean, status:number, bytes:Array } */
    function CCAHttp() {
        this.lastError = '';
    }

    /** Indica si existe algún mecanismo de transporte disponible. */
    CCAHttp.prototype.isSupported = function () {
        return typeof window.fetch === 'function' ||
               typeof window.XMLHttpRequest !== 'undefined' &&
               typeof new window.XMLHttpRequest().open === 'function' ||
               (typeof window.ActiveXObject === 'function' && CCAHttp._tryActiveX());
    };
    CCAHttp._tryActiveX = function () {
        try {
            var x = new window.ActiveXObject('Microsoft.XMLHTTP');
            return typeof x.open === 'function';
        } catch (e) {
            return false;
        }
    };

    /**
     * POST binario. body: Array de bytes 0..255.
     * cb({ok, status, bytes}) SIEMPRE se invoca (una sola vez).
     */
    CCAHttp.prototype.post = function (url, body, cb) {
        var self = this;
        /* 1) fetch (moderno; acepta ArrayBuffer como cuerpo) */
        if (typeof window.fetch === 'function' && CCAW.CCABuf.hasTypedArrays()) {
            var ab = CCAW.CCABuf.toArrayBuffer(body);
            /* El estado HTTP vive en `res`; `res.arrayBuffer()` devuelve solo
             * los bytes. Se guarda aquí para no leerlo del ArrayBuffer. */
            var httpStatus = 0;
            window.fetch(url, {
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream' },
                body: ab
            }).then(function (res) {
                httpStatus = (res && typeof res.status === 'number') ? res.status : 0;
                return res.arrayBuffer();
            }).then(function (buf) {
                cb({ ok: httpStatus >= 200 && httpStatus < 300, status: httpStatus, bytes: CCAW.CCABuf.toByteArray(buf) });
            }, function (err) {
                /* Fallo de fetch (red o cuerpo ilegible): probamos XHR antes de rendirnos */
                self._xhr(url, body, cb, true);
            });
            return;
        }
        /* 2/3) XHR / ActiveXObject */
        this._xhr(url, body, cb, false);
    };

    CCAHttp.prototype._xhr = function (url, body, cb, fetchFailed) {
        var xhr = null;
        try {
            if (typeof window.XMLHttpRequest !== 'undefined') {
                xhr = new window.XMLHttpRequest();
            } else if (typeof window.ActiveXObject === 'function') {
                xhr = new window.ActiveXObject('Microsoft.XMLHTTP');
            }
        } catch (e) {
            xhr = null;
        }
        if (!xhr) {
            cb({ ok: false, status: 0, bytes: [], error: 'No HTTP transport' });
            return;
        }
        var done = false;
        function finish(ok, status, bytes) {
            if (done) { return; }
            done = true;
            cb({ ok: ok, status: status, bytes: bytes });
        }
        function onReadyState() {
            if (xhr.readyState !== 4) { return; }
            var status = 0;
            try { status = xhr.status; } catch (e) { status = 0; }
            /* Local file:// da status 0 con respuesta válida; aquí solo usamos https. */
            var bytes = [];
            var resp = xhr.response;
            if (resp && typeof resp === 'object') {
                bytes = CCAW.CCABuf.toByteArray(resp);
            } else if (typeof window.VBArray === 'function' && typeof xhr.responseBody !== 'undefined' && xhr.responseText === undefined) {
                /* IE antiguo: VBArray sobre responseBody */
                try {
                    var vba = new window.VBArray(xhr.responseBody).toArray();
                    bytes = vba;
                } catch (e) { bytes = []; }
            }
            finish(status >= 200 && status < 300, status, bytes);
        }
        if (typeof xhr.addEventListener === 'function') {
            xhr.addEventListener('readystatechange', onReadyState, false);
        } else if (typeof xhr.attachEvent === 'function') {
            xhr.attachEvent('onreadystatechange', onReadyState);
        }
        try {
            xhr.open('POST', url, true);
        } catch (e) {
            finish(false, 0, []);
            return;
        }
        try {
            if ('responseType' in xhr) {
                xhr.responseType = 'arraybuffer';
            }
        } catch (e) { /* algunos navegadores lanzan al asignar responseType */ }
        var abBody = CCAW.CCABuf.toArrayBuffer(body);
        try {
            if (abBody !== null) {
                xhr.setRequestHeader('Content-Type', 'application/octet-stream');
                xhr.send(abBody);
            } else {
                /* Sin typed arrays: convertimos a latin-1 string crudo
                 * (solo byte a byte con fromCharCode). */
                var s = '', i, n = body.length;
                for (i = 0; i < n; i++) { s += String.fromCharCode(body[i] & 0xFF); }
                xhr.setRequestHeader('Content-Type', 'application/octet-stream');
                xhr.send(s);
            }
        } catch (e) {
            finish(false, 0, []);
        }
    };

    CCAW.http = new CCAHttp();
})(this);
