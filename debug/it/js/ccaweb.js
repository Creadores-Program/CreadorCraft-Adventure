/*!
 * CreadorCraft Adventure — Cliente (ES3 / HTML 2009)
 * (c) 2026 Creadores Program Entertainment
 * https://github.com/Creadores-Program/CreadorCraft-Adventure
 *
 * Arquitectura (concatenado en orden por build/build.js):
 *   00-header.js    - Este banner
 *   01-compat.js    - Polyfills ES3 (Date.now, forEach, indexOf...)
 *   02-buf.js       - CCABuf: lector/escritor binario Big-Endian (UTF-8 manual)
 *   03-http.js      - Cadena HTTP: fetch > XMLHttpRequest > ActiveXObject
 *   04-ws.js        - WebSocket con cadena de fallbacks de constructores
 *   05-proto.js     - DataPackets del protocolo + byte de plataforma
 *                     detectada del LoginDatapacket (paridad con
 *                     Protocol-Doc / ProtocolLib; respaldo 0x12 Web)
 *   06-auth.js      - API de autenticación (wakeup/login/get-ticket)
 *   07-store.js     - Persistencia: IndexedDB > localStorage > sessionStorage/cookies > memoria
 *   08-audio.js     - Clic de UI + música del menú (.ogg con respaldo silencioso)
 *   09-theme.js     - Tema medieval + colores personalizables (input color + hex ES3)
 *   10-ui.js        - Pantallas, splash, menús, Configuración por categorías,
 *                      modal, orientación, pantalla completa
 *   11-game.js      - Sesión de juego: glue de red <-> motor RetroDual2D (desacoplado)
 *   12-main.js      - Arranque
 *   13-cinematics.js - Cinemáticas de fondo del menú (precarga + rotación 2 min)
 *   14-discord.js    - Rich Presence de Discord (puente con el wrapper
 *                      JavaFX: 3 estados, i18n, dedup/debounce, no-op sin él)
 *
 * El motor RetroDual2D se carga bajo demanda al entrar a un servidor;
 * si falla, la interfaz local sigue siendo navegable.
 */
(function (window) {
    var CCAW = window.CCAW = window.CCAW || {};
    CCAW.version = '1.0.0';
    CCAW.config = window.CCAW_CONFIG || {};
})(this);

/* 01-compat.js — Polyfills mínimos para navegadores ES3 (2009).
 * Estilo prototype con guarda "si no existe": nunca sobrescribe
 * implementaciones nativas más nuevas. */
(function (window) {
    'use strict';

    /* Date.now (IE8 y anteriores) */
    if (typeof Date.now !== 'function') {
        Date.now = function () {
            return new Date().getTime();
        };
    }

    /* Array.prototype.indexOf */
    if (typeof Array.prototype.indexOf !== 'function') {
        Array.prototype.indexOf = function (item, from) {
            var i, len = this.length;
            if (from === undefined) { from = 0; }
            if (from < 0) { from += len; }
            for (i = from; i < len; i++) {
                if (this[i] === item) { return i; }
            }
            return -1;
        };
    }

    /* Array.prototype.forEach (usado por este cliente en listas pequeñas) */
    if (typeof Array.prototype.forEach !== 'function') {
        Array.prototype.forEach = function (fn, thisArg) {
            var i, len = this.length;
            for (i = 0; i < len; i++) {
                if (i in this) { fn.call(thisArg || window, this[i], i, this); }
            }
        };
    }

    /* String.prototype.trim (no depende de él, pero por si acaso) */
    if (typeof String.prototype.trim !== 'function') {
        String.prototype.trim = function () {
            return this.replace(/^\s+|\s+$/g, '');
        };
    }

    /* Utilidades de eventos compatibles ES3 */
    var CCAW = window.CCAW;

    CCAW.compat = {
        /** addEventListener + fallback attachEvent */
        on: function (target, type, fn) {
            if (target && typeof target.addEventListener === 'function') {
                target.addEventListener(type, fn, false);
            } else if (target && typeof target.attachEvent === 'function') {
                target.attachEvent('on' + type, fn);
            }
        },
        off: function (target, type, fn) {
            if (target && typeof target.removeEventListener === 'function') {
                target.removeEventListener(type, fn, false);
            } else if (target && typeof target.detachEvent === 'function') {
                target.detachEvent('on' + type, fn);
            }
        },
        /** Evita la acción por defecto en ambos modelos de eventos */
        preventDefault: function (ev) {
            if (ev && typeof ev.preventDefault === 'function') { ev.preventDefault(); }
            else if (ev) { ev.returnValue = false; }
        },
        /** Obtiene el elemento objetivo del evento (IE vs estándar) */
        target: function (ev) {
            return ev && (ev.target || ev.srcElement) || null;
        },
        /** requestAnimationFrame con fallback a setTimeout (para animaciones JS) */
        raf: function (fn) {
            var r = window.requestAnimationFrame || window.webkitRequestAnimationFrame ||
                    window.mozRequestAnimationFrame || window.oRequestAnimationFrame ||
                    window.msRequestAnimationFrame;
            if (r) { return r.call(window, fn); }
            return window.setTimeout(fn, 16);
        }
    };
})(this);

/* 02-buf.js — CCABuf: lector/escritor binario Big-Endian alineado con
 * ByteBuf de CreadorCraft-Adventure-ProtocolLib (TypeScript).
 *
 * - Escrituras: byte/ubyte, short/ushort, int/uint, float, double, boolean,
 *   string (ushort de longitud + bytes UTF-8) y arrays de bytes/ushorts.
 * - Almacenamiento interno: Array de números 0..255 (ES3 puro).
 * - UTF-8 codificado/decodificado a mano: SIN TextEncoder/TextDecoder.
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    function hasTypedArrays() {
        return typeof window.Uint8Array === 'function' && typeof window.ArrayBuffer !== 'undefined';
    }

    /* ---------- UTF-8 manual ---------- */
    function utf8Encode(str) {
        var out = [], i, c, c2, c3, len = str.length;
        for (i = 0; i < len; i++) {
            c = str.charCodeAt(i);
            if (c < 0x80) {
                out.push(c);
            } else if (c < 0x800) {
                out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
            } else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < len) {
                /* par sustituto UTF-16 -> punto de código completo */
                c2 = str.charCodeAt(i + 1);
                if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
                    c3 = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
                    out.push(
                        0xF0 | (c3 >> 18),
                        0x80 | ((c3 >> 12) & 0x3F),
                        0x80 | ((c3 >> 6) & 0x3F),
                        0x80 | (c3 & 0x3F)
                    );
                    i++;
                } else {
                    out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
                }
            } else {
                out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
            }
        }
        return out;
    }

    function utf8Decode(bytes, from, to) {
        var out = [], i = from, c, c2, c3, c4;
        while (i < to) {
            c = bytes[i];
            if (c < 0x80) {
                out.push(String.fromCharCode(c));
                i++;
            } else if ((c & 0xE0) === 0xC0) {
                c2 = (i + 1 < to) ? bytes[i + 1] : 0;
                out.push(String.fromCharCode(((c & 0x1F) << 6) | (c2 & 0x3F)));
                i += 2;
            } else if ((c & 0xF0) === 0xE0) {
                c2 = (i + 1 < to) ? bytes[i + 1] : 0;
                c3 = (i + 2 < to) ? bytes[i + 2] : 0;
                out.push(String.fromCharCode(((c & 0x0F) << 12) | ((c2 & 0x3F) << 6) | (c3 & 0x3F)));
                i += 3;
            } else {
                c2 = (i + 1 < to) ? bytes[i + 1] : 0;
                c3 = (i + 2 < to) ? bytes[i + 2] : 0;
                c4 = (i + 3 < to) ? bytes[i + 3] : 0;
                out.push(String.fromCharCode((((c & 0x07) << 18) | ((c2 & 0x3F) << 12) | ((c3 & 0x3F) << 6) | (c4 & 0x3F))));
                i += 4;
            }
        }
        return out.join('');
    }

    /* ---------- Conversión de tipos de entrada ---------- */
    /** Convierte Array | ArrayBuffer | Uint8Array a Array de números. */
    function toByteArray(data) {
        var i, len, out, view;
        if (!data) { return []; }
        if (typeof data === 'string') { return utf8Encode(data); }
        if (data instanceof Array || (typeof data === 'object' && typeof data.length === 'number' && !(data.buffer))) {
            out = [];
            for (i = 0, len = data.length; i < len; i++) { out.push(data[i] & 0xFF); }
            return out;
        }
        if (typeof window.Uint8Array === 'function' && data instanceof window.Uint8Array) {
            out = [];
            for (i = 0, len = data.length; i < len; i++) { out.push(data[i] & 0xFF); }
            return out;
        }
        if (typeof window.ArrayBuffer !== 'undefined' && data instanceof window.ArrayBuffer && typeof window.Uint8Array === 'function') {
            view = new window.Uint8Array(data);
            out = [];
            for (i = 0, len = view.length; i < len; i++) { out.push(view[i] & 0xFF); }
            return out;
        }
        return [];
    }

    /** Convierte un Array de bytes a ArrayBuffer (o null si no existen typed arrays). */
    function toArrayBuffer(bytes) {
        var i, len, view;
        if (!hasTypedArrays()) { return null; }
        view = new window.Uint8Array(bytes.length);
        for (i = 0, len = bytes.length; i < len; i++) { view[i] = bytes[i] & 0xFF; }
        return view.buffer;
    }

    /* ---------- CCABuf ---------- */
    function CCABuf(dataOrCapacity) {
        this.bytes = [];
        this.offset = 0;
        if (dataOrCapacity !== undefined && dataOrCapacity !== null) {
            if (typeof dataOrCapacity === 'number') {
                /* capacidad inicial: solo reservamos posiciones si es grande */
            } else {
                this.bytes = toByteArray(dataOrCapacity);
            }
        }
    }

    CCABuf.hasTypedArrays = hasTypedArrays;
    CCABuf.toByteArray = toByteArray;
    CCABuf.toArrayBuffer = toArrayBuffer;
    CCABuf.utf8Encode = utf8Encode;
    CCABuf.utf8Decode = utf8Decode;

    CCABuf.prototype.readableBytes = function () {
        return this.bytes.length - this.offset;
    };
    CCABuf.prototype.getOffset = function () { return this.offset; };
    CCABuf.prototype.setOffset = function (o) { this.offset = o; };
    CCABuf.prototype.getArray = function () { return this.bytes; };

    /* ---- Escritura (aplica en el offset actual; append puro) ---- */
    CCABuf.prototype.writeByte = function (v) {
        this.bytes.push(v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeUnsignedByte = function (v) {
        this.bytes.push(v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeShort = function (v) {
        v = v << 0; /* coerce a int32 */
        this.bytes.push((v >> 8) & 0xFF, v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeUnsignedShort = function (v) {
        v = v >>> 0;
        this.bytes.push((v >> 8) & 0xFF, v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeInt = function (v) {
        v = v << 0;
        this.bytes.push((v >> 24) & 0xFF, (v >> 16) & 0xFF, (v >> 8) & 0xFF, v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeUnsignedInt = function (v) {
        v = v >>> 0;
        this.bytes.push((v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeFloat = function (v) {
        return this.writeDouble(v === v ? v : 0);
    };
    CCABuf.prototype.writeDouble = function (v) {
        /* IEEE754 little-endian a mano (los bytes se escriben en un buffer
         * temporal DataView y se reordenan a Big-Endian). */
        if (typeof window.DataView === 'function' && typeof window.ArrayBuffer !== 'undefined') {
            var ab = new window.ArrayBuffer(8);
            var dv = new window.DataView(ab);
            dv.setFloat64(0, v === v ? v : 0, false); /* false = big-endian */
            var view = new window.Uint8Array(ab), i;
            for (i = 0; i < 8; i++) { this.bytes.push(view[i]); }
        } else {
            /* Respaldo ES3: solo enteros (suficiente para este protocolo,
             * que no usa float/double en el wire actual). */
            var iv = Math.round(v === v ? v : 0);
            iv = iv < 0 ? iv : iv;
            var hi = Math.floor(iv / 0x100000000);
            var lo = iv - hi * 0x100000000;
            this.writeUnsignedInt(hi);
            this.writeUnsignedInt(lo);
        }
        return this;
    };
    CCABuf.prototype.writeBoolean = function (v) {
        this.bytes.push(v ? 1 : 0);
        return this;
    };
    CCABuf.prototype.writeString = function (str) {
        str = String(str === undefined || str === null ? '' : str);
        var enc = utf8Encode(str);
        this.writeUnsignedShort(enc.length);
        var i, len = enc.length;
        for (i = 0; i < len; i++) { this.bytes.push(enc[i]); }
        return this;
    };
    CCABuf.prototype.writeBytes = function (src) {
        var arr = toByteArray(src), i, len = arr.length;
        for (i = 0; i < len; i++) { this.bytes.push(arr[i] & 0xFF); }
        return this;
    };
    CCABuf.prototype.writeUnsignedShorts = function (src) {
        var i, len = src.length;
        for (i = 0; i < len; i++) { this.writeUnsignedShort(src[i]); }
        return this;
    };

    /* ---- Lectura ---- */
    CCABuf.prototype._need = function (n, who) {
        if (this.offset + n > this.bytes.length) {
            throw new Error('CCABuf: no hay bytes suficientes para leer ' + who + ' (offset=' + this.offset + ')');
        }
    };
    CCABuf.prototype.readByte = function () {
        this._need(1, 'byte');
        return (this.bytes[this.offset++] << 24) >> 24;
    };
    CCABuf.prototype.readUnsignedByte = function () {
        this._need(1, 'ubyte');
        return this.bytes[this.offset++] & 0xFF;
    };
    CCABuf.prototype.readShort = function () {
        this._need(2, 'short');
        var v = (this.bytes[this.offset] << 8) | this.bytes[this.offset + 1];
        this.offset += 2;
        return (v << 16) >> 16;
    };
    CCABuf.prototype.readUnsignedShort = function () {
        this._need(2, 'ushort');
        var v = (this.bytes[this.offset] << 8) | this.bytes[this.offset + 1];
        this.offset += 2;
        return v & 0xFFFF;
    };
    CCABuf.prototype.readInt = function () {
        this._need(4, 'int');
        var v = (this.bytes[this.offset] << 24) | (this.bytes[this.offset + 1] << 16) |
                (this.bytes[this.offset + 2] << 8) | this.bytes[this.offset + 3];
        this.offset += 4;
        return v << 0;
    };
    CCABuf.prototype.readUnsignedInt = function () {
        this._need(4, 'uint');
        var v = ((this.bytes[this.offset] << 24) | (this.bytes[this.offset + 1] << 16) |
                (this.bytes[this.offset + 2] << 8) | this.bytes[this.offset + 3]) >>> 0;
        this.offset += 4;
        return v;
    };
    CCABuf.prototype.readBoolean = function () {
        this._need(1, 'boolean');
        return this.bytes[this.offset++] !== 0;
    };
    CCABuf.prototype.readBytes = function (n) {
        this._need(n, 'byte[' + n + ']');
        var out = this.bytes.slice(this.offset, this.offset + n);
        this.offset += n;
        return out;
    };
    CCABuf.prototype.readUnsignedShorts = function (n) {
        var out = [], i;
        this._need(n * 2, 'ushort[' + n + ']');
        for (i = 0; i < n; i++) { out.push(this.readUnsignedShort()); }
        return out;
    };
    CCABuf.prototype.readString = function () {
        var len = this.readUnsignedShort();
        if (len === 0) { return ''; }
        this._need(len, 'string');
        var s = utf8Decode(this.bytes, this.offset, this.offset + len);
        this.offset += len;
        return s;
    };

    CCAW.CCABuf = CCABuf;
})(this);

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

/* 05-proto.js — DataPackets del protocolo CreadorCraft Adventure.
 *
 * Paridad binaria 1:1 con CreadorCraft-Adventure-ProtocolLib (TypeScript):
 * formato de wire [opcode:u8][payload], Big-Endian, strings con
 * ushort de longitud + bytes UTF-8 y coordenadas escaladas (*100).
 *
 * Opcodes (ver Protocol-Doc):
 *   0x01 LOGIN      0x02 PING        0x03 DISCONNECT  0x04 ASSETS
 *   0x05 LEVEL      0x06 SET_AMBIENT 0x07 SET_BG_COLOR 0x08 SET_BG_ASSET
 *   0x09 SET_TIME   0x0A SET_WEATHER 0x0B SET_LIQUID  0x0C SET_VOID
 *   0x0D SET_INVENTORY 0x0E SET_PLAYER_ENTITY 0x0F SPAWN_ENTITY
 *   0x10 SET_SPAWN  0x11 DONE        0x12 SET_RUBIES  0x13 SET_XP
 *   0x14 REMOVE_ENTITY 0x15 BULK_BLOCK_UPDATE 0x16 BLOCK_UPDATE
 *   0x17 SET_ITEM_BY_INDEX 0x18 INTERACT 0x19 SET_SPEED 0x1A SET_HEALTH
 *   0x1B SET_GRAVITY 0x1C SET_PAUSE 0x1D CHAT       0x1E MOVE
 *   0x1F UI (bidireccional)  0x20 PLAY_SOUND  0x21 STOP_SOUND
 *   0x22 SET_ITEM_HAND
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var Buf = CCAW.CCABuf;

    var OP = {
        LOGIN: 0x01,
        PING: 0x02,
        DISCONNECT: 0x03,
        ASSETS: 0x04,
        LEVEL: 0x05,
        SET_AMBIENT: 0x06,
        SET_BACKGROUND_COLOR: 0x07,
        SET_BACKGROUND_ASSET: 0x08,
        SET_TIME: 0x09,
        SET_WEATHER: 0x0A,
        SET_LIQUID_BLOCKS: 0x0B,
        SET_VOID_BLOCKS: 0x0C,
        SET_INVENTORY: 0x0D,
        SET_PLAYER_ENTITY: 0x0E,
        SPAWN_ENTITY: 0x0F,
        SET_SPAWN: 0x10,
        DONE: 0x11,
        SET_RUBIES: 0x12,
        SET_XP: 0x13,
        REMOVE_ENTITY: 0x14,
        BULK_BLOCK_UPDATE: 0x15,
        BLOCK_UPDATE: 0x16,
        SET_ITEM_BY_INDEX: 0x17,
        INTERACT: 0x18,
        SET_SPEED: 0x19,
        SET_HEALTH: 0x1A,
        SET_GRAVITY: 0x1B,
        SET_PAUSE: 0x1C,
        CHAT: 0x1D,
        MOVE: 0x1E,
        UI: 0x1F,
        PLAY_SOUND: 0x20,
        STOP_SOUND: 0x21,
        SET_ITEM_HAND: 0x22
    };

    /* Plataformas (Protocol-Doc / Platform.ts) */
    var PLATFORM = {
        UNKNOWN: 0x00, ANDROID: 0x01, LINUX: 0x02, J2ME: 0x03, MAC: 0x04,
        BSD: 0x05, SOLARIS: 0x06, RASPBERRY_PI: 0x07, IOS: 0x08, NINTENDO: 0x09,
        PSP: 0x0A, PSVITA: 0x0B, SYMBIAN_OS: 0x0C, BLACKBERRY: 0x0D, PALM_OS: 0x0E,
        FIREFOX_OS: 0x0F, XBOX: 0x10, PLAYSTATION: 0x11, WEB: 0x12,
        WINDOWS_PHONE: 0x13, WINDOWS: 0x14, JAVA: 0x15, KAI_OS: 0x16, WEB_OS: 0x17,
        TIZEN_OS: 0x18, CHROME_OS: 0x19, FIRE_OS: 0x1A
    };

    var PROTOCOL_VERSION = 0x01;

    /** ISO-639-1 de 2 letras -> short Big-Endian (ej. 'es' => 25971). */
    function langToShort(lang) {
        var a = lang.charCodeAt(0) & 0xFF, b = lang.charCodeAt(1) & 0xFF;
        return ((a << 8) | b) & 0xFFFF;
    }

    /* ================= Detección de plataforma (LoginDatapacket) =================
     * Tabla oficial (Protocol-Doc es/datapackets/1LoginDatapacket.md y
     * ProtocolLib Platform.ts): 0x00-0x1A. Respaldo OBLIGATORIO: 0x12 Web
     * cuando no se puede determinar un ID válido o la plataforma no
     * exista en la tabla. Cadena ES3 defensiva:
     *   1) navigator.userAgentData (si existe, comprobado con guarda)
     *      y navigator.platform (casos inambiguos + iPad camuflado).
     *   2) navigator.userAgent / appVersion, de MÁS específico a MÁS
     *      genérico (KaiOS/Firefox OS antes que genéricos, Windows Phone
     *      antes que Windows, iOS/iPadOS antes que Mac, Android antes
     *      que Linux, Fire OS/WebOS/Tizen/ChromeOS antes que Linux).
     *   3) Validación estricta: unsigned byte presente en la tabla.
     * Nunca lanza excepciones: navigator/userAgent vacíos o
     * restringidos (WebApps/WebViews) terminan en 0x12 (Web). */

    var PLATFORM_NAMES = [
        'Unknown', 'Android', 'Linux', 'J2ME', 'Mac', 'BSD', 'Solaris',
        'Raspberry Pi', 'iOS', 'Nintendo', 'PSP', 'PS Vita', 'Symbian OS',
        'BlackBerry', 'Palm OS', 'Firefox OS', 'Xbox', 'PlayStation', 'Web',
        'Windows Phone', 'Windows', 'Java', 'KaiOS', 'WebOS', 'Tizen OS',
        'Chrome OS', 'Fire OS'
    ];

    /** ¿unsigned byte presente en la tabla oficial (0x00-0x1A)? */
    function isValidPlatform(id) {
        return typeof id === 'number' && !isNaN(id) &&
               id >= 0 && id <= 0xFF && PLATFORM_NAMES[id] !== undefined;
    }

    /** Minúsculas seguras (navigator puede estar restringido). */
    function _plc(v) {
        try { return String(v).toLowerCase(); } catch (e) { return ''; }
    }

    /**
     * Detección cruda SIN validar. nav puede inyectarse en pruebas;
     * en producción es window.navigator. Devuelve siempre un byte del
     * catálogo o WEB como última opción.
     */
    function detectPlatformRaw(nav) {
        if (!nav) { return PLATFORM.WEB; }
        var ua = '', av = '', s = '';
        try { ua = _plc(nav.userAgent); } catch (e) { ua = ''; }
        try { av = _plc(nav.appVersion); } catch (e) { av = ''; }
        try { s = _plc(nav.platform); } catch (e) { s = ''; }

        /* --- 1a) navigator.userAgentData (Chromium; con guarda ES3) --- */
        try {
            var uad = nav.userAgentData;
            if (uad && typeof uad.platform === 'string') {
                var up = _plc(uad.platform);
                if (up.indexOf('android') >= 0) { return PLATFORM.ANDROID; }
                if (up.indexOf('chrome') >= 0) { return PLATFORM.CHROME_OS; }
                if (up.indexOf('windows') >= 0) { return PLATFORM.WINDOWS; }
                if (up.indexOf('mac') >= 0) { return PLATFORM.MAC; }
                if (up.indexOf('linux') >= 0) { return PLATFORM.LINUX; }
            }
        } catch (e) { /* API ausente o restringida: seguir con UA */ }

        /* --- 1b) Señales ESPECÍFICAS de UA que navigator.platform no
         *         distingue. SIEMPRE antes que los genéricos. --- */
        if (ua.indexOf('kaios') >= 0) { return PLATFORM.KAI_OS; }
        if (ua.indexOf('windows phone') >= 0 || ua.indexOf('iemobile') >= 0 ||
            ua.indexOf('wpdesktop') >= 0) { return PLATFORM.WINDOWS_PHONE; }
        if (ua.indexOf('fire tv') >= 0 || ua.indexOf('firetv') >= 0 ||
            ua.indexOf('kindle') >= 0 || ua.indexOf('silk/') >= 0 ||
            ua.indexOf('; aft') >= 0) { return PLATFORM.FIRE_OS; }
        if (ua.indexOf('webos') >= 0 || ua.indexOf('web0s') >= 0 ||
            ua.indexOf('hpwos') >= 0) { return PLATFORM.WEB_OS; }
        if (ua.indexOf('tizen') >= 0) { return PLATFORM.TIZEN_OS; }
        if (ua.indexOf('firefox os') >= 0 ||
            ua.indexOf('(mobile; rv:') >= 0) { return PLATFORM.FIREFOX_OS; }
        if (ua.indexOf('j2me') >= 0) { return PLATFORM.J2ME; }
        if (ua.indexOf('java/') === 0) { return PLATFORM.JAVA; }
        if (ua.indexOf('nintendo') >= 0) { return PLATFORM.NINTENDO; }
        if (ua.indexOf('psp') >= 0 || ua.indexOf('playstation portable') >= 0) {
            return PLATFORM.PSP;
        }
        if (ua.indexOf('ps vita') >= 0 || ua.indexOf('playstation vita') >= 0) {
            return PLATFORM.PSVITA;
        }
        if (ua.indexOf('playstation') >= 0) { return PLATFORM.PLAYSTATION; }
        if (ua.indexOf('xbox') >= 0) { return PLATFORM.XBOX; }
        if (ua.indexOf('symbian') >= 0 || ua.indexOf('series60') >= 0) {
            return PLATFORM.SYMBIAN_OS;
        }
        if (ua.indexOf('blackberry') >= 0 || ua.indexOf('bb10') >= 0) {
            return PLATFORM.BLACKBERRY;
        }
        if (ua.indexOf('palmsource') >= 0 || ua.indexOf('palmos') >= 0) {
            return PLATFORM.PALM_OS;
        }

        /* --- 1c) navigator.platform: casos INAMBIGUOS. --- */
        if (s.indexOf('iphone') >= 0 || s.indexOf('ipad') >= 0 ||
            s.indexOf('ipod') >= 0) { return PLATFORM.IOS; }
        if (s === 'android') { return PLATFORM.ANDROID; }
        if (s.indexOf('raspberry') >= 0) { return PLATFORM.RASPBERRY_PI; }
        if (s.indexOf('freebsd') >= 0 || s.indexOf('openbsd') >= 0 ||
            s.indexOf('netbsd') >= 0) { return PLATFORM.BSD; }
        if (s.indexOf('sunos') >= 0 || s.indexOf('solaris') >= 0) {
            return PLATFORM.SOLARIS;
        }
        if (s.indexOf('blackberry') >= 0) { return PLATFORM.BLACKBERRY; }

        /* iPadOS 13+ se reporta como MacIntel: multitouch la delata. */
        var mtp = nav.maxTouchPoints;
        if (s.indexOf('mac') === 0 && typeof mtp === 'number' && mtp > 1) {
            return PLATFORM.IOS;
        }

        /* --- 2) UA/appVersion: de más específico a más genérico. --- */
        if (ua.indexOf('cros') >= 0 || ua.indexOf('chromebook') >= 0) {
            return PLATFORM.CHROME_OS;
        }
        if (ua.indexOf('raspbian') >= 0) { return PLATFORM.RASPBERRY_PI; }
        if (ua.indexOf('android') >= 0) { return PLATFORM.ANDROID; }
        if (ua.indexOf('iphone') >= 0 || ua.indexOf('ipad') >= 0 ||
            ua.indexOf('ipod') >= 0 || ua.indexOf('(ios') >= 0) {
            return PLATFORM.IOS;
        }
        if (ua.indexOf('win16') >= 0 || ua.indexOf('win95') >= 0 ||
            ua.indexOf('win98') >= 0 || ua.indexOf('winnt') >= 0 ||
            ua.indexOf('windows') >= 0) { return PLATFORM.WINDOWS; }
        if (ua.indexOf('macintosh') >= 0 || ua.indexOf('mac os x') >= 0 ||
            ua.indexOf('mac_powerpc') >= 0) { return PLATFORM.MAC; }
        if (ua.indexOf('freebsd') >= 0 || ua.indexOf('openbsd') >= 0 ||
            ua.indexOf('netbsd') >= 0) { return PLATFORM.BSD; }
        if (ua.indexOf('sunos') >= 0 || ua.indexOf('solaris') >= 0) {
            return PLATFORM.SOLARIS;
        }
        if (ua.indexOf('x11') >= 0 || ua.indexOf('linux') >= 0) {
            return PLATFORM.LINUX;
        }

        /* --- 3) Genéricos de navigator.platform (UA muda). --- */
        if (s.indexOf('win') >= 0) { return PLATFORM.WINDOWS; }
        if (s.indexOf('mac') >= 0) { return PLATFORM.MAC; }
        if (s.indexOf('linux') >= 0) { return PLATFORM.LINUX; }

        /* Sin ninguna señal válida: este cliente ES web. */
        return PLATFORM.WEB;
    }

    var _platformCache = null;

    /**
     * Byte de plataforma del LoginDatapacket. detectPlatform(nav) con
     * navigator inyectable para pruebas; sin argumento usa (y memoriza)
     * la detección real de window.navigator. Respaldo obligatorio
     * 0x12 (Web) ante cualquier valor inválido o fuera de tabla.
     */
    function detectPlatform(nav) {
        if (!nav && _platformCache !== null) { return _platformCache; }
        var id = PLATFORM.WEB;
        try {
            id = detectPlatformRaw(nav || window.navigator);
        } catch (e) {
            id = PLATFORM.WEB;   /* navigator roto: respaldo seguro */
        }
        if (!isValidPlatform(id)) { id = PLATFORM.WEB; }
        if (!nav) { _platformCache = id; }
        return id;
    }

    /** Helper de diagnóstico: { id, hex, name } (UI/Red y logs). */
    function platformInfo() {
        var id = detectPlatform();
        var hex = '0x' + (id < 16 ? '0' : '') +
            id.toString(16).toUpperCase();
        return { id: id, hex: hex, name: PLATFORM_NAMES[id] || 'Web' };
    }

    /* ================= Codificación (cliente -> servidor) ================= */

    /** LoginDatapacket 0x01: plataforma, idioma, versión y ticket de 6 bytes. */
    function encodeLogin(platform, lang, ticket) {
        var w = new Buf();
        w.writeUnsignedByte(OP.LOGIN);
        w.writeByte(platform);
        w.writeShort(langToShort(lang));
        w.writeByte(PROTOCOL_VERSION);
        w.writeBytes(ticket && ticket.length === 6 ? ticket : [0, 0, 0, 0, 0, 0]);
        return w.getArray();
    }

    function encodePing() {
        return [OP.PING];
    }

    function encodeDone() {
        return [OP.DONE];
    }

    function encodeDisconnect(reason) {
        var w = new Buf();
        w.writeUnsignedByte(OP.DISCONNECT);
        w.writeString(reason || '');
        return w.getArray();
    }

    function encodeChat(msg) {
        var w = new Buf();
        w.writeUnsignedByte(OP.CHAT);
        w.writeString(msg || '');
        return w.getArray();
    }

    /** MoveDatapacket 0x1E: id mundial (jugador local = 0) + pos*100. */
    function encodeMove(entityWorldId, x, y) {
        var w = new Buf();
        w.writeUnsignedByte(OP.MOVE);
        w.writeUnsignedShort(entityWorldId & 0xFFFF);
        w.writeUnsignedShort(Math.round(x * 100) & 0xFFFF);
        w.writeUnsignedShort(Math.round(y * 100) & 0xFFFF);
        return w.getArray();
    }

    /** InteractDatapacket 0x18: tipo de clic + coords de mundo + id de entidad. */
    function encodeInteract(clickType, x, y, entityWorldId) {
        var w = new Buf();
        w.writeUnsignedByte(OP.INTERACT);
        w.writeUnsignedByte(clickType);
        w.writeUnsignedShort(x & 0xFFFF);
        w.writeUnsignedShort(y & 0xFFFF);
        w.writeUnsignedShort((entityWorldId || 0) & 0xFFFF);
        return w.getArray();
    }

    /** SetItemHandDatapacket 0x22 (ushort según ProtocolLib). */
    function encodeSetItemHand(index) {
        var w = new Buf();
        w.writeUnsignedByte(OP.SET_ITEM_HAND);
        w.writeUnsignedShort(index & 0xFFFF);
        return w.getArray();
    }

    /** SetPauseDatapacket 0x1C. */
    function encodeSetPause(paused) {
        var w = new Buf();
        w.writeUnsignedByte(OP.SET_PAUSE);
        w.writeBoolean(!!paused);
        return w.getArray();
    }

    /**
     * UIDatapacket 0x1F (respuesta del cliente). resp: el objeto que emite
     * el UIFrame del motor:
     *   { type: 1, positive: bool }                              (Modal)
     *   { type: 2, button: str }                                 (Simple)
     *   { type: 3, checks: [{options:[str]}], inputs: [{text, value}],
     *     button: str }                                          (Custom)
     */
    function encodeUIResponse(resp) {
        var w = new Buf();
        w.writeUnsignedByte(OP.UI);
        var t = resp.type;
        if (t === 1) {
            w.writeUnsignedByte(0x01);
            w.writeBoolean(!!resp.positive);
        } else if (t === 2) {
            w.writeUnsignedByte(0x02);
            w.writeString(resp.button || '');
        } else {
            w.writeUnsignedByte(0x03);
            var checks = resp.checks || [], inputs = resp.inputs || [], i, j;
            w.writeUnsignedByte(checks.length);
            for (i = 0; i < checks.length; i++) {
                var opts = checks[i].options || [];
                w.writeUnsignedByte(opts.length);
                for (j = 0; j < opts.length; j++) { w.writeString(opts[j]); }
            }
            w.writeUnsignedByte(inputs.length);
            for (i = 0; i < inputs.length; i++) {
                w.writeString(inputs[i].text || '');
                w.writeString(inputs[i].value || '');
            }
            w.writeString(resp.button || '');
        }
        return w.getArray();
    }

    /* ============ Decodificación ligera (sniffing servidor -> cliente) ============
     * El motor RetroDual2D aplica los paquetes completos vía
     * parseServerPacket(); esta capa solo extrae lo que el CLIENTE
     * necesita por sí mismo: opcode, desconexión (motivo) y pings. */

    /** Devuelve { op:number, reason?:string } (reason solo en DISCONNECT). */
    function sniffServerPacket(bytes) {
        try {
            var r = new Buf(bytes);
            var op = r.readUnsignedByte();
            var out = { op: op };
            if (op === OP.DISCONNECT) {
                out.reason = r.readString();
            }
            return out;
        } catch (e) {
            return { op: -1 };
        }
    }

    /** Decodifica DisconnectDatapacket completo (opcode ya consumido). */
    function decodeDisconnectPayload(bytes) {
        try {
            var r = new Buf(bytes);
            r.readUnsignedByte();
            return r.readString();
        } catch (e) {
            return '';
        }
    }

    CCAW.proto = {
        OP: OP,
        PLATFORM: PLATFORM,
        PLATFORM_NAMES: PLATFORM_NAMES,
        PROTOCOL_VERSION: PROTOCOL_VERSION,
        langToShort: langToShort,
        isValidPlatform: isValidPlatform,
        detectPlatform: detectPlatform,
        platformInfo: platformInfo,
        encodeLogin: encodeLogin,
        encodePing: encodePing,
        encodeDone: encodeDone,
        encodeDisconnect: encodeDisconnect,
        encodeChat: encodeChat,
        encodeMove: encodeMove,
        encodeInteract: encodeInteract,
        encodeSetItemHand: encodeSetItemHand,
        encodeSetPause: encodeSetPause,
        encodeUIResponse: encodeUIResponse,
        sniffServerPacket: sniffServerPacket,
        decodeDisconnectPayload: decodeDisconnectPayload
    };
})(this);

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

/* 07-store.js — Persistencia con cadena de fallbacks:
 *   base de datos local / IndexedDB (si existe)
 *     -> localStorage
 *       -> sessionStorage / cookies
 *         -> memoria
 *
 * API: Store.init(cb), Store.get(key, cb), Store.set(key, value),
 *      Store.remove(key). Los valores siempre son strings.
 * La memoria es la fuente de verdad de la sesión: cada nivel inferior
 * se alimenta de ella, y el nivel activo la hidrata al iniciar.
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    var KEYS = ['settings', 'account', 'firstRun', 'servers'];

    function CCAStore() {
        this.memory = {};
        this.tier = 'none';
        this.db = null;
        this._idb = null;
    }

    CCAStore.prototype._idbFactory = function () {
        if (this._idb !== null) { return this._idb; }
        this._idb = window.indexedDB || window.webkitIndexedDB || window.mozIndexedDB ||
                    window.oIndexedDB || window.msIndexedDB || false;
        return this._idb;
    };

    CCAStore.prototype._ls = function () {
        try {
            var ls = window.localStorage;
            if (!ls) { return null; }
            /* Safari privado lanza al acceder: probamos escribir. */
            var k = '__cca_probe__';
            ls.setItem(k, '1');
            ls.removeItem(k);
            return ls;
        } catch (e) { return null; }
    };

    CCAStore.prototype._ss = function () {
        try {
            var ss = window.sessionStorage;
            if (!ss) { return null; }
            var k = '__cca_probe__';
            ss.setItem(k, '1');
            ss.removeItem(k);
            return ss;
        } catch (e) { return null; }
    };

    /* ---------- cookies (respaldo clásico) ---------- */
    CCAStore.prototype._cookieSet = function (name, value) {
        try {
            window.document.cookie = name + '=' + encodeURIComponent(value) +
                '; path=/; max-age=' + (60 * 60 * 24 * 365);
        } catch (e) { /* ignorado */ }
    };
    CCAStore.prototype._cookieGet = function (name) {
        try {
            var doc = window.document;
            if (!doc || !doc.cookie) { return null; }
            var parts = doc.cookie.split(';');
            var i, p, n;
            for (i = 0; i < parts.length; i++) {
                p = parts[i];
                n = p.indexOf('=');
                if (n > 0 && p.substring(0, n).replace(/^\s+/, '') === name) {
                    return decodeURIComponent(p.substring(n + 1));
                }
            }
        } catch (e) { /* ignorado */ }
        return null;
    };
    CCAStore.prototype._cookieDel = function (name) {
        try {
            window.document.cookie = name + '=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
        } catch (e) { /* ignorado */ }
    };

    /* ---------- init: elige el mejor nivel disponible ---------- */
    CCAStore.prototype.init = function (cb) {
        var self = this;
        var idb = this._idbFactory();
        if (idb) {
            var done = false;
            var timer = window.setTimeout(function () {
                if (done) { return; }
                done = true;
                self._initFallback(cb);
            }, 500);
            try {
                var req = idb.open('ccaweb', 1);
                req.onupgradeneeded = function () {
                    try { req.result.createObjectStore('kv'); } catch (e) { /* ya existe */ }
                };
                req.onsuccess = function () {
                    if (done) {
                        /* El temporizador ya cayó a un fallback: cerramos. */
                        try { req.result.close(); } catch (e) { }
                        return;
                    }
                    done = true;
                    window.clearTimeout(timer);
                    self.db = req.result;
                    self.tier = 'indexeddb';
                    self._loadFromIDB(function () {
                        if (typeof cb === 'function') { cb(true); }
                    });
                };
                req.onerror = function () {
                    if (done) { return; }
                    done = true;
                    window.clearTimeout(timer);
                    self._initFallback(cb);
                };
                req.onblocked = function () {
                    /* otra pestaña bloquea la versión: seguimos con fallback */
                    if (done) { return; }
                    done = true;
                    window.clearTimeout(timer);
                    self._initFallback(cb);
                };
            } catch (e) {
                if (!done) {
                    done = true;
                    window.clearTimeout(timer);
                    self._initFallback(cb);
                }
            }
            return;
        }
        this._initFallback(cb);
    };

    CCAStore.prototype._initFallback = function (cb) {
        var ls = this._ls();
        if (ls) {
            this.tier = 'localstorage';
            this._lsRef = ls;
        } else if (this._ss()) {
            this.tier = 'sessionstorage';
            this._ssRef = this._ss();
        } else if (window.document && window.document.cookie !== undefined) {
            this.tier = 'cookies';
        } else {
            this.tier = 'memory';
        }
        this._hydrate(cb);
    };

    /** Carga los valores conocidos en memoria desde el nivel activo. */
    CCAStore.prototype._hydrate = function (cb) {
        var i, key, val;
        for (i = 0; i < KEYS.length; i++) {
            key = 'cca.web.' + KEYS[i];
            if (this.tier === 'localstorage') {
                try { val = this._lsRef.getItem(key); } catch (e) { val = null; }
            } else if (this.tier === 'sessionstorage') {
                try { val = this._ssRef.getItem(key); } catch (e) { val = null; }
            } else if (this.tier === 'cookies') {
                val = this._cookieGet(key);
            } else {
                val = null;
            }
            if (val !== null && val !== undefined && val !== '') {
                this.memory[key] = val;
            }
        }
        if (typeof cb === 'function') { cb(true); }
    };

    CCAStore.prototype._loadFromIDB = function (cb) {
        var self = this, pending = KEYS.length;
        if (pending === 0) { if (cb) { cb(true); } return; }
        var i;
        for (i = 0; i < KEYS.length; i++) {
            (function (key) {
                try {
                    var tx = self.db.transaction('kv', 'readonly');
                    var store = tx.objectStore('kv');
                    var req = store.get(key);
                    req.onsuccess = function () {
                        if (req.result !== null && req.result !== undefined) {
                            self.memory['cca.web.' + key] = String(req.result);
                        }
                        pending--;
                        if (pending === 0 && cb) { cb(true); }
                    };
                    req.onerror = function () {
                        pending--;
                        if (pending === 0 && cb) { cb(true); }
                    };
                } catch (e) {
                    pending--;
                    if (pending === 0 && cb) { cb(true); }
                }
            })(KEYS[i]);
        }
    };

    /* ---------- API pública ---------- */

    CCAStore.prototype.get = function (key, cb) {
        var full = 'cca.web.' + key;
        var val = this.memory[full];
        if (val === undefined) { val = null; }
        if (typeof cb === 'function') { cb(val); }
        return val;
    };

    CCAStore.prototype.set = function (key, value) {
        var full = 'cca.web.' + key;
        var str = String(value === undefined || value === null ? '' : value);
        this.memory[full] = str;
        var i;
        if (this.tier === 'indexeddb' && this.db) {
            try {
                var tx = this.db.transaction('kv', 'readwrite');
                tx.objectStore('kv').put(str, key);
            } catch (e) { /* la memoria ya lo tiene */ }
        } else if (this.tier === 'localstorage') {
            try { this._lsRef.setItem(full, str); } catch (e) { /* cuota */ }
        } else if (this.tier === 'sessionstorage') {
            try { this._ssRef.setItem(full, str); } catch (e) { /* cuota */ }
            this._cookieSet(full, str);
        } else if (this.tier === 'cookies') {
            this._cookieSet(full, str);
        }
    };

    CCAStore.prototype.remove = function (key) {
        var full = 'cca.web.' + key;
        delete this.memory[full];
        if (this.tier === 'indexeddb' && this.db) {
            try {
                var tx = this.db.transaction('kv', 'readwrite');
                tx.objectStore('kv').delete(key);
            } catch (e) { }
        } else if (this.tier === 'localstorage') {
            try { this._lsRef.removeItem(full); } catch (e) { }
        } else if (this.tier === 'sessionstorage') {
            try { this._ssRef.removeItem(full); } catch (e) { }
            this._cookieDel(full);
        } else if (this.tier === 'cookies') {
            this._cookieDel(full);
        }
    };

    /** Nivel de persistencia activo (para la UI de Configuración). */
    CCAStore.prototype.tierName = function () {
        return this.tier;
    };

    /** ¿Cuántas claves conocidas hay guardadas? (UI: datos locales). */
    CCAStore.prototype.count = function () {
        var n = 0, i;
        for (i = 0; i < KEYS.length; i++) {
            if (this.memory['cca.web.' + KEYS[i]] !== undefined) { n++; }
        }
        return n;
    };

    CCAW.store = new CCAStore();
})(this);

/* 08-audio.js — Audio del cliente:
 *
 *  - Clic de UI (assets/audio/click.ogg): SOLO en controles de interfaz
 *    (inicio, configuración, cuenta, servidores, pausa, chat y UIs abiertas
 *    por el servidor). NUNCA en acciones de juego como mover al personaje.
 *  - Música del menú (assets/audio/menu.ogg): instrumental medieval épica
 *    con fade-in de bajo a alto. Ambos .ogg son Vorbis (decodificable
 *    desde Android 2.3, a diferencia de Opus que llega en Android 5).
 *
 *  - Rutas de reproducción, POR PRIORIDAD (la primera disponible gana):
 *      1) PUENTE NATIVO window.ccaNativeAudio (MainActivity del cliente
 *         Android: MediaPlayer por JavascriptInterface) con el AUDIO
 *         COMO API DE RED: JS pasa la URL absoluta del .ogg (versionada
 *         con ?v= desde CCAW_CONFIG.audioMenu/audioClick), el puente la
 *         descarga con HttpURLConnection, la cachea en la app y la
 *         reproduce. El sonido vive en la WEB: cambiarlo = subir la web
 *         con ?v=2, sin reconstruir el APK. Códigos: 1 sonando,
 *         2 descargando (autoarranca; verificado a los 30 s con
 *         musicStatus y respaldo HTML si falla), 0 fallo -> HTML.
 *         Única ruta fiable en el WebView de Android < 5 (medios HTML5
 *         rotos por completo allí).
 *      2) Modo LEGACY <video> oculto (Android < 5 sin puente, p. ej.
 *         APKs viejos): ver más abajo.
 *      3) <audio> HTML5 normal (navegadores, PWA, Android 5+), con las
 *         mismas URLs versionadas del config.
 *
 *  - CAUSA RAÍS del audio roto en Android 4: el WebView de Android < 5
 *    (WebKit hasta 4.3; Chromium 30 aún problemático en 4.4) tiene el
 *    pipeline de <audio> HTML5 ROTO: play() no suena aunque no lance
 *    ningún error, y en <= 4.1 exige gesto de usuario sin forma de
 *    desactivarlo (setMediaPlaybackRequiresUserGesture es API 17+).
 *    Desde Android 5 el WebView es Chromium moderno y <audio> funciona
 *    (verificado en Android 8). API incompatible => TODA la familia
 *    <audio>/play()/volume en esos WebView; versiones afectadas:
 *    Android 2.2–4.4 (WebView pre-Chromium-37). Workaround clásico
 *    documentado: reproducir con un <video> OCULTO (la ruta del
 *    reproductor de vídeo de esos WebKit sí funciona).
 *    El MainActivity expone la versión REAL de Android en el UA
 *    (Build.VERSION.RELEASE) para que esto sea detectable.
 *  - Modo LEGACY (Android < 5 detectado por UA):
 *      * Medios creados como <video> oculto (no <audio>).
 *      * Volumen final directo, SIN fades (esos WebKit pueden aplicar
 *        el volumen solo al iniciar la reproducción: un fade desde 0
 *        dejaría la música inaudible para siempre).
 *      * El clic PAUSA la música y la reanuda al terminar ('ended'):
 *        esos WebView reproducen UNA instancia de media a la vez y su
 *        duck por volumen no se oye (reemplaza al duck normal).
 *  - Todos los modos: el medio se crea con la URL REAL (con
 *    `new Audio('')` el src vacío mata el elemento en WebKit antiguo),
 *    se añade OCULTO al DOM (.ccaw-audio: esos WebView no reproducen
 *    medios fuera del documento), se llama load() (preload no basta),
 *    'ended' reinicia la música (loop no siempre se respeta) y rearma
 *    el clic con load() (un medio terminado no siempre acepta
 *    currentTime=0 + play en WebKit antiguo).
 *  - Autoplay: sin trucos. Si el navegador lo bloquea (fuera de PWA/WebApp),
 *    el audio arranca en el primer botón que pulse el usuario.
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var on = CCAW.compat.on;

    function CCAAudio() {
        this.enabled = true;          /* música habilitada en ajustes */
        this.unlocked = false;
        this.menuAudio = null;
        this.menuFading = false;
        this._musicWanted = false;
        this._fadeTimer = null;
        this._pendingRetry = false;
        this._unduckTimer = null;     /* efecto reproductor: retraso del fadeIn */
        this._unduckFade = null;       /* efecto reproductor: fadeIn de vuelta */
        this._legacyCache = undefined; /* ¿WebView Android < 5? (memoizado) */
        this._resumeAfterClick = false; /* legacy: el clic pausó la música */
        this._bridgeCache = null;       /* puente nativo ccaNativeAudio (app) */
        this._bridgeDead = false;       /* el puente falló: usar HTML */
        this._nativeMusic = false;      /* la música suena por el puente */
        this._nativeRetries = 0;        /* chequeos fallidos de descarga */
    }

    CCAAudio.prototype._makeAudio = function (src, loop) {
        var a;
        try {
            if (this._legacyAndroid()) {
                /* Android < 5: pipeline de <audio> HTML5 ROTO en ese
                 * WebView; el workaround clásico es un <video> oculto,
                 * que suena por la ruta del reproductor de vídeo. */
                a = window.document.createElement('video');
                /* Nunca a pantalla completa ni con controles propios. */
                try { a.setAttribute('webkit-playsinline', ''); } catch (e0) { }
                try { if (typeof a.controls !== 'undefined') { a.controls = false; } } catch (e1) { }
            } else if (typeof window.Audio === 'function') {
                /* CON la URL real: `new Audio('')` deja un src vacio que
                 * el WebKit antiguo (Android 4) resuelve contra la pagina
                 * y falla al instante con 'error' -> elemento muerto y
                 * silencio total para el resto de la sesion. */
                a = new window.Audio(src);
            } else {
                a = window.document.createElement('audio');
            }
            if (!a) { return null; }
            a.src = src;
            a.loop = !!loop;
            a.preload = 'auto';
            /* El WebView de Android 4 NO reproduce <audio> que no este
             * en el documento: se anade oculto al DOM (clase .ccaw-audio,
             * fuera de pantalla; nunca display:none porque algunos WebKit
             * antiguos pausan medios ocultos de esa forma). */
            a.className = 'ccaw-audio';
            var body = window.document.body;
            if (body && typeof body.appendChild === 'function') {
                try { body.appendChild(a); } catch (e2) { }
            }
            /* preload='auto' se ignora en WebKit antiguo: load() fuerza
             * la descarga/buffer para que el primer play() suene. */
            try { if (typeof a.load === 'function') { a.load(); } } catch (e3) { }
        } catch (e) {
            return null;
        }
        return a;
    };

    /** Reinicio manual en 'ended' para navegadores sin soporte real de
     *  loop (el WebKit de Android 4 ignora a.loop): si 'ended' llega es
     *  que el loop no actuo, asi que la musica se rearma sola. */
    CCAAudio.prototype._loopFallback = function (a) {
        var self = this;
        if (!a) { return; }
        on(a, 'ended', function () {
            if (!self._musicWanted || self.menuFading || a._ccaw_dead) { return; }
            try { a.currentTime = 0; } catch (e) { }
            try {
                var p = a.play();
                if (p && typeof p['catch'] === 'function') { p['catch'](function () { }); }
            } catch (e) { /* silencio seguro */ }
        });
    };

    /** Silencia cualquier error de reproducción (resguardo .ogg ausente). */
    CCAAudio.prototype._silence = function (a) {
        if (!a) { return; }
        a.onerror = function () { a._ccaw_dead = true; };
        try {
            if (typeof a.addEventListener === 'function') {
                a.addEventListener('error', function () { a._ccaw_dead = true; }, false);
            }
        } catch (e) { /* IE antiguo */ }
    };

    /** Volumen 0..1 de un canal ("musicVol"|"clickVol") con respaldo. */
    CCAAudio.prototype._vol = function (which) {
        var st = CCAW.theme && CCAW.theme.settings;
        var def = which === 'musicVol' ? 65 : 100;
        var v = st ? st[which] : def;
        if (typeof v !== 'number' || isNaN(v) || v < 0 || v > 100) { v = def; }
        return v / 100;
    };

    /* ¿WebView de Android < 5? (Android 2.2–4.4: <audio> HTML5 roto;
     * ver cabecera). Detectado por la versión de Android del UA — el
     * MainActivity del cliente nativo expone la versión REAL
     * (Build.VERSION.RELEASE); los navegadores la llevan de serie. */
    CCAAudio.prototype._legacyAndroid = function () {
        if (this._legacyCache !== undefined) { return this._legacyCache; }
        var legacy = false;
        try {
            var nav = window.navigator;
            var ua = nav && nav.userAgent ? String(nav.userAgent) : '';
            var m = ua.match(/Android\s+(\d+)/);
            if (m && m[1]) { legacy = parseInt(m[1], 10) < 5; }
        } catch (e) { legacy = false; }
        this._legacyCache = legacy;
        return legacy;
    };

    /** URL del audio, versionada por el build (CCAW_CONFIG.audioMenu /
     *  audioClick con ?v=N): cambiar el sonido = subir la web con ?v=2;
     *  el APK no se reconstruye. */
    CCAAudio.prototype._audioUrl = function (which) {
        var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
        var u = CCAW.config && CCAW.config[which === 'click' ? 'audioClick' : 'audioMenu'];
        return u || (base + '/audio/' +
            (which === 'click' ? 'click' : 'menu') + '.ogg?v=1');
    };

    /** URL ABSOLUTA para el puente nativo (Java descarga por HTTP).
     *  Truco del <a> (resuelve como el navegador) con respaldo manual
     *  que resuelve segmentos '../' en ES3 puro. */
    /** URL para el PUENTE NATIVO: si el puente declara mediaKind() (p. ej.
     *  "mp3" en el wrapper JavaFX, cuyo MediaPlayer NO reproduce OGG
     *  Vorbis), se usan las URLs .mp3 del config (audioMenuMp3 /
     *  audioClickMp3). El puente de Android no implementa mediaKind y
     *  sigue recibiendo sus .ogg de siempre. */
    CCAAudio.prototype._bridgeUrl = function (which) {
        var cfg = CCAW.config || {};
        var kind = '';
        var b = this._bridgeCache;
        try {
            if (b && typeof b.mediaKind === 'function') {
                kind = b.mediaKind();
            }
        } catch (e) { kind = ''; }
        if (kind === 'mp3') {
            var u = which === 'click' ? cfg.audioClickMp3 : cfg.audioMenuMp3;
            if (u) { return u; }
        }
        return this._audioUrl(which);
    };

    CCAAudio.prototype._absUrl = function (u) {
        if (!u) { return u; }
        if (u.indexOf('://') > 0) { return u; }   /* ya absoluta */
        try {
            var a = window.document.createElement('a');
            a.href = u;
            if (a.href && a.href.indexOf('http') === 0) { return a.href; }
        } catch (e) { }
        try {
            var loc = window.location;
            if (!loc || !loc.href) { return u; }
            var m = loc.href.match(/^(https?:\/\/[^\/]+)([^?#]*)/);
            if (!m) { return u; }
            var combined = u.charAt(0) === '/' ? u : m[2] + u;
            var segs = combined.split('/');
            var out = [], i;
            for (i = 0; i < segs.length; i++) {
                if (segs[i] === '.') { continue; }
                if (segs[i] === '..') { if (out.length > 1) { out.pop(); } continue; }
                if (segs[i] === '' && i > 0) { continue; }
                out.push(segs[i]);
            }
            return m[1] + out.join('/');
        } catch (e2) { return u; }
    };

    /* Puente de audio NATIVO de la app Android (window.ccaNativeAudio,
     * MediaPlayer por JavascriptInterface): la UNICA ruta de audio
     * fiable en el WebView de Android < 5, donde el pipeline de medios
     * HTML5 está roto por completo (<audio> Y <video>). Se detecta por
     * presencia y se memoriza solo si existe (la inyección ocurre antes
     * de cargar la página). En navegadores/PWA no existe y todo sigue
     * por <audio>/<video>. */
    CCAAudio.prototype._bridge = function () {
        if (this._bridgeDead) { return null; }
        if (this._bridgeCache) { return this._bridgeCache; }
        var b = null;
        try {
            var o = window.ccaNativeAudio;
            if (o && typeof o.playMusic === 'function' &&
                typeof o.stopMusic === 'function' &&
                typeof o.playClick === 'function') {
                b = o;
            }
        } catch (e) { b = null; }
        if (b) {
            this._bridgeCache = b;
            /* Precarga del clic (pequeño) para que suene ya desde el
             * primer toque aunque la música siga descargándose. */
            try { b.preload(this._absUrl(this._bridgeUrl('click'))); } catch (e2) { }
            try { b.preload(this._absUrl(this._bridgeUrl('menu'))); } catch (e3) { }
        }
        return b;
    };

    /** Silencio total (ajuste muteAll): apaga música y clics. */
    CCAAudio.prototype._muted = function () {
        var st = CCAW.theme && CCAW.theme.settings;
        return !!(st && st.muteAll);
    };

    /** Aplica el volumen de la música ya reproducida (cambio en vivo). */
    CCAAudio.prototype.applyVolumes = function () {
        var bridge = this._bridge();
        if (this._nativeMusic && bridge) {
            if (this._musicWanted && !this._muted()) {
                try { bridge.setMusicVolume(this._vol('musicVol')); } catch (e) { }
            }
            return;
        }
        var m = this.menuAudio;
        if (!m || m._ccaw_dead || this._muted()) { return; }
        try { m.volume = this._vol('musicVol'); } catch (e) { }
    };

    /** Desbloqueo en el primer gesto del usuario (sin trucos anti-autoplay). */
    CCAAudio.prototype.initUnlock = function () {
        var self = this;
        function unlock() {
            if (self.unlocked) { return; }
            self.unlocked = true;
            on(window.document, 'mousedown', unlock);  /* removibles en navegadores modernos */
            if (self._pendingRetry && self._musicWanted) {
                self._pendingRetry = false;
                self.startMenuMusic();
            }
        }
        on(window.document, 'mousedown', unlock);
        on(window.document, 'touchstart', unlock);
        on(window.document, 'keydown', unlock);
    };

    /* ---------- Clic de UI ---------- */
    /* Clic INMEDIATO a volumen completo, SIN fadeIn. La música del menú
     * se comporta como un reproductor de música: se atenúa mientras
     * suena el clic (como al llegar una notificación) y hace fadeIn
     * al terminar el clic. */
    CCAAudio.prototype.playClick = function () {
        var self = this;
        var bridge = self._bridge();
        if (bridge) {
            /* MediaPlayer nativo: mezcla música + clic sin duck. */
            if (self._muted()) { return; }
            var r = 0;
            try {
                r = bridge.playClick(self._absUrl(self._bridgeUrl('click')),
                                     self._vol('clickVol'));
            } catch (e) { r = 0; }
            if (r === 1 || r === 2) { return; }   /* sonó o descargará */
            self._bridgeDead = true;              /* puente inútil: HTML */
        }
        if (!this._clickAudio) {
            var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
            this._clickAudio = this._makeAudio(this._audioUrl('click'), false);
            this._silence(this._clickAudio);
            var ca = this._clickAudio;
            on(ca, 'ended', function () {
                ca._ccawEnded = true;
                /* Legacy: el clic pausó la música; al terminar se reanuda. */
                self._resumeMusicNow();
            });
            on(ca, 'error', function () {
                /* El clic no puede sonar (p. ej. media única ocupada):
                 * devolver la música para no dejarla muda. */
                self._resumeMusicNow();
            });
        }
        var a = this._clickAudio;
        if (!a || a._ccaw_dead) { return; }
        if (this._muted()) { return; }
        try { a.volume = this._vol('clickVol'); } catch (e) { }
        if (a._ccawEnded) {
            /* WebKit antiguo: un medio ya terminado no siempre acepta
             * currentTime=0 + play; load() lo rearma (desde cache). */
            a._ccawEnded = false;
            try { if (typeof a.load === 'function') { a.load(); } } catch (e) { }
        }
        try { a.currentTime = 0; } catch (e) { }
        var legacy = this._legacyAndroid();
        if (legacy) {
            /* Esos WebView reproducen UNA instancia de media a la vez y
             * su duck por volumen no se oye: el clic PAUSA la música y
             * 'ended'/'error' la reanuda (reemplaza al duck normal). */
            var m = this.menuAudio;
            if (m && !m._ccaw_dead && !this.menuFading && this._musicWanted) {
                try {
                    if (!m.paused) { m.pause(); this._resumeAfterClick = true; }
                } catch (e) { }
            }
        }
        try {
            var p = a.play();
            if (p && typeof p['catch'] === 'function') {
                var s2 = this;
                p['catch'](function () { s2._resumeMusicNow(); });
            }
        } catch (e) {
            this._resumeMusicNow();  /* silencio seguro y música intacta */
        }
        if (!legacy) { this._duckMenuMusic(); }
    };

    /** Reanuda la música si el clic legacy la había pausado. */
    CCAAudio.prototype._resumeMusicNow = function () {
        if (!this._resumeAfterClick) { return; }
        this._resumeAfterClick = false;
        var m = this.menuAudio;
        if (m && !m._ccaw_dead && this._musicWanted) {
            try {
                var p = m.play();
                if (p && typeof p['catch'] === 'function') { p['catch'](function () { }); }
            } catch (e) { /* silencio seguro */ }
        }
    };

    /** Efecto reproductor: la música baja durante el clic. */
    CCAAudio.prototype._duckMenuMusic = function () {
        var m = this.menuAudio, self = this;
        if (this._legacyAndroid()) { return; }  /* duck por pausa, no por volumen */
        if (!m || m._ccaw_dead || !this._musicWanted) { return; }
        try { if (m.paused) { return; } } catch (e) { return; }
        if (this._unduckTimer) { window.clearTimeout(this._unduckTimer); this._unduckTimer = null; }
        if (this._unduckFade) { window.clearInterval(this._unduckFade); this._unduckFade = null; }
        /* Si la música aún está en su fadeIn de arranque, se cancela:
         * el fadeIn de vuelta del unduck se encarga de subirla. */
        if (this._fadeTimer) { window.clearInterval(this._fadeTimer); this._fadeTimer = null; }
        try { m.volume = 0.12; } catch (e) { }
        /* El fadeIn de la música arranca cuando termina el clic. */
        this._unduckTimer = window.setTimeout(function () { self._unduckMenuMusic(); }, 450);
    };

    /** La música regresa con fadeIn (patrón de notificación/reproductor). */
    CCAAudio.prototype._unduckMenuMusic = function () {
        var m = this.menuAudio, self = this;
        this._unduckTimer = null;
        if (!m || m._ccaw_dead || !this._musicWanted) { return; }
        if (this._unduckFade) { window.clearInterval(this._unduckFade); }
        var vol = 0.12, target = this._vol('musicVol'), step = (target - 0.12) / 10;
        if (target <= 0.12) { target = 0.12; }
        this._unduckFade = window.setInterval(function () {
            vol += step;
            if (vol >= target) {
                vol = target;
                window.clearInterval(self._unduckFade);
                self._unduckFade = null;
            }
            try { m.volume = vol; } catch (e) { }
        }, 130);
    };

    /* ---------- Música del menú ---------- */
    CCAAudio.prototype.startMenuMusic = function () {
        var self = this;
        this._musicWanted = true;
        if (!this.enabled) { return; }
        if (this._muted()) { return; }
        var bridge = this._bridge();
        if (bridge) {
            /* Nativo: sin autoplay bloqueado, sin fades (el volumen se
             * fija al arrancar; los cambios pasan por setMusicVolume). */
            this.menuFading = false;
            var r = 0;
            try {
                r = bridge.playMusic(this._absUrl(this._bridgeUrl('menu')),
                                     this._vol('musicVol'));
            } catch (e) { r = 0; }
            if (r === 1 || r === 2) {
                this._nativeMusic = true;
                if (r === 2) {
                    /* Descargando (~3.5 MB, más en conexiones lentas):
                     * verificar cada 30 s hasta 4 veces (~2 min); el
                     * estado 3 (descargando) NO cuenta como fallo. */
                    this._nativeRetries = 0;
                    var self2 = this;
                    window.setTimeout(function () { self2._checkNativeMusic(); }, 30000);
                }
                return;
            }
            self._bridgeDead = true;   /* 0 = fallo inmediato: HTML */
        }
        if (this.menuFading) { return; }
        if (!this.menuAudio) {
            var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
            this.menuAudio = this._makeAudio(this._audioUrl('menu'), true);
            this._silence(this.menuAudio);
            this._loopFallback(this.menuAudio);
        }
        var a = this.menuAudio;
        if (!a || a._ccaw_dead) { return; }
        try {
            /* Legacy: volumen FINAL directo (esos WebKit pueden aplicar
             * el volumen solo al iniciar: empezar en 0 y subirlo con el
             * fade dejaría la música inaudible para siempre). */
            a.volume = this._legacyAndroid() ? this._vol('musicVol') : 0.0;
            var p = a.play();
            if (p && typeof p.then === 'function') {
                p.then(function () { self._fadeIn(); }, function () {
                    /* Bloqueado por autoplay: reintentar tras el primer gesto. */
                    self._pendingRetry = true;
                });
            } else {
                /* Navegador antiguo: si no arrancó, quedará pendiente. */
                window.setTimeout(function () {
                    if (a.paused || a.ended) { self._pendingRetry = true; }
                    else { self._fadeIn(); }
                }, 250);
            }
        } catch (e) { /* silencio seguro */ }
    };

    /** Verificación diferida del puente nativo: cada 30 s hasta 4 veces
     *  (~2 min; menu.ogg son 3.5 MB y en conexiones lentas tarda).
     *  musicStatus: 2 sonando | 1 cacheada | 3 descargando -> bien.
     *  Tras 4 chequeos con "nada" se cancela la intención nativa (sin
     *  stopMusic() la descarga tardía arrancaría MediaPlayer y se
     *  oiría DOBLE) y la música retoma por el camino HTML. */
    CCAAudio.prototype._checkNativeMusic = function () {
        if (this._bridgeDead || !this._nativeMusic) { return; }
        var bridge = this._bridge();
        if (!bridge) { return; }
        var st = 0;
        try { st = bridge.musicStatus(); } catch (e) { st = 0; }
        if (st >= 1) { this._nativeRetries = 0; return; }   /* sonando, cacheada o descargando: bien */
        this._nativeRetries++;
        if (this._nativeRetries < 4) {
            var self = this;
            window.setTimeout(function () { self._checkNativeMusic(); }, 30000);
            return;
        }
        /* Cancelar la intención nativa ANTES de caer al HTML: la
         * descarga de Java puede terminar mas tarde y, si siguiera
         * pedida (musicWanted), MediaPlayer arrancaria solo y se
         * oiría DOBLE (HTML + nativo). stopMusic() pone
         * musicWanted=false y su autoarranco se anula. */
        try { bridge.stopMusic(); } catch (e) { }
        this._bridgeDead = true;
        this._bridgeCache = null;
        this._nativeMusic = false;
        if (this._musicWanted) {
            this.menuAudio = null;   /* arranque limpio por HTML */
            this.startMenuMusic();
        }
    };

    /** Fade-in de bajo a alto (~5s, pasos de 120ms). */
    CCAAudio.prototype._fadeIn = function () {
        var self = this, a = this.menuAudio;
        if (!a || this._fadeTimer) { return; }
        if (this._legacyAndroid()) {
            /* Sin fade (ver startMenuMusic): volumen final directo. */
            try { a.volume = this._vol('musicVol'); } catch (e) { }
            return;
        }
        var vol = 0.0, target = this._vol('musicVol');
        this._fadeTimer = window.setInterval(function () {
            if (!self._musicWanted) {
                window.clearInterval(self._fadeTimer);
                self._fadeTimer = null;
                return;
            }
            vol += target / 42; /* ~5s a 120ms */
            if (vol >= target) { vol = target; }
            try { a.volume = vol; } catch (e) { }
            if (vol >= target) {
                window.clearInterval(self._fadeTimer);
                self._fadeTimer = null;
            }
        }, 120);
    };

    /** Detiene la música del menú con un fundido suave. */
    CCAAudio.prototype.stopMenuMusic = function () {
        var self = this, a = this.menuAudio;
        this._musicWanted = false;
        this._pendingRetry = false;
        if (this._unduckTimer) { window.clearTimeout(this._unduckTimer); this._unduckTimer = null; }
        if (this._unduckFade) { window.clearInterval(this._unduckFade); this._unduckFade = null; }
        if (this._fadeTimer) {
            window.clearInterval(this._fadeTimer);
            this._fadeTimer = null;
        }
        if (this._nativeMusic) {
            this._nativeMusic = false;
            this._resumeAfterClick = false;
            this.menuFading = false;
            var bridge = this._bridge();
            if (bridge) { try { bridge.stopMusic(); } catch (e) { } }
            return;
        }
        if (!a || this.menuFading) { return; }
        if (this._legacyAndroid()) {
            /* El fade por volumen no se oye en esos WebKit: parada
             * inmediata y limpia. */
            this._resumeAfterClick = false;
            try { a.pause(); } catch (e) { }
            try { a.currentTime = 0; } catch (e) { }
            this.menuFading = false;
            return;
        }
        this.menuFading = true;
        var vol;
        try { vol = a.volume; } catch (e) { vol = 0; }
        if (typeof vol !== 'number' || isNaN(vol)) { vol = 0.65; }
        var timer = window.setInterval(function () {
            vol -= 0.08;
            if (vol <= 0 || a._ccaw_dead) {
                window.clearInterval(timer);
                try { a.pause(); } catch (e) { }
                try { a.currentTime = 0; } catch (e) { }
                self.menuFading = false;
                return;
            }
            try { a.volume = vol; } catch (e) { }
        }, 90);
    };

    CCAW.audio = new CCAAudio();
})(this);

/* 09-theme.js — Tema medieval derivado de assets/icon.png + colores
 * personalizables (marco y botones).
 *
 * Paleta base (muestreada de icon.png, presentada con estética medieval):
 *   - Cubo azul profundo #2E35B8 -> foco/enlaces (acento frío)
 *   - Pasto del icono #A8D84A    -> verde heráldico atenuado #4E7A2E
 *   - Rojo del arcoíris #D8322A  -> rojo heráldico #C1352D
 *   - Sombra del texto #101010   -> fondo pergamino nocturno #16110B
 *   - Contorno verde #22E020    -> dorado viejo #C9A227 (contraste medieval)
 *   - Teal del Cubo #3FD9C0     -> jade para detalles
 *
 * La personalización usa <input type="color"> con respaldo ES3:
 * muestras predefinidas + entrada hexadecimal (#RRGGBB).
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    var DEFAULTS = {
        frame: '#6B4E2E',    /* roble curado */
        button: '#3A2B18',  /* madera oscura */
        ent: 'red',         /* Entertainment: rojo heráldico */
        musicVol: 65,       /* % de la música del menú (antes 0.65 fijo) */
        clickVol: 100       /* % del clic de UI */
    };

    /* Muestras medievales predefinidas (respaldo sin input type=color). */
    var SWATCHES = [
        '#6B4E2E', '#3A2B18', '#241B10', '#8A6A3A',
        '#C9A227', '#4E7A2E', '#2E35B8', '#C1352D',
        '#3FD9C0', '#7A5A3A', '#5A4632', '#A8823A'
    ];

    var ENT_COLORS = {
        red: '#C1352D',
        green: '#2FA84F'
    };

    function CCATheme() {
        this.settings = {
            frame: DEFAULTS.frame,
            button: DEFAULTS.button,
            ent: DEFAULTS.ent,
            music: true,
            musicVol: DEFAULTS.musicVol,
            clickVol: DEFAULTS.clickVol,
            muteAll: false,      /* silencio total (música + clics) */
            cinematics: true,    /* cinemáticas de fondo de los menús */
            discordRpc: true,    /* Rich Presence (solo wrapper de escritorio) */
            wsMode: 'auto'       /* 'auto' (cadena con respaldo) | 'native' */
        };
        this.colorInputSupported = false;
    }

    CCATheme.prototype.init = function (stored) {
        /* ¿Soporta input type=color? (detección ES3) */
        var probe = window.document.createElement('input');
        var supported = false;
        try {
            probe.setAttribute('type', 'color');
            supported = (probe.type === 'color');
        } catch (e) {
            supported = false;
        }
        this.colorInputSupported = supported;

        /* Restaurar ajustes guardados ("clave:valor clave:valor ..."). */
        if (stored) {
            var i, parts = stored.split(' ');
            for (i = 0; i < parts.length; i++) {
                var kv = parts[i].split(':');
                if (kv.length === 2 && this._valid(kv[0])) {
                    this.settings[kv[0]] = this._sanitize(kv[0], kv[1]);
                }
            }
        }
        this.apply();
    };

    CCATheme.prototype._valid = function (k) {
        return k === 'frame' || k === 'button' || k === 'ent' ||
               k === 'music' || k === 'musicVol' || k === 'clickVol' ||
               k === 'muteAll' || k === 'cinematics' || k === 'discordRpc' ||
               k === 'wsMode';
    };

    CCATheme.prototype._sanitize = function (k, v) {
        var n;
        if (k === 'ent') { return v === 'green' ? 'green' : 'red'; }
        if (k === 'music') { return v === 'false' ? false : true; }
        if (k === 'musicVol' || k === 'clickVol') {
            n = parseInt(v, 10);
            if (isNaN(n) || n < 0 || n > 100) { n = DEFAULTS[k]; }
            return n;
        }
        if (k === 'muteAll' || k === 'cinematics') { return v === 'true' ? true : false; }
        if (k === 'discordRpc') { return v === 'false' ? false : true; }
        if (k === 'wsMode') { return v === 'native' ? 'native' : 'auto'; }
        return this.validHex(v) ? this.normalizeHex(v) : DEFAULTS[k];
    };

    CCATheme.prototype.validHex = function (s) {
        if (typeof s !== 'string') { return false; }
        if (s.charAt(0) === '#') { s = s.substring(1); }
        if (s.length !== 6) { return false; }
        var i, c;
        for (i = 0; i < 6; i++) {
            c = s.charAt(i).toLowerCase();
            if ((c < '0' || c > '9') && (c < 'a' || c > 'f')) { return false; }
        }
        return true;
    };

    CCATheme.prototype.normalizeHex = function (s) {
        if (s.charAt(0) !== '#') { s = '#' + s; }
        return s.toLowerCase();
    };

    /** Oscurece un color hex (para fondos de panel derivados del marco). */
    CCATheme.prototype.darken = function (hex, amount) {
        var r = parseInt(hex.substring(1, 3), 16);
        var g = parseInt(hex.substring(3, 5), 16);
        var b = parseInt(hex.substring(5, 7), 16);
        r = Math.max(0, Math.round(r * (1 - amount)));
        g = Math.max(0, Math.round(g * (1 - amount)));
        b = Math.max(0, Math.round(b * (1 - amount)));
        return '#' + this._pad(r) + this._pad(g) + this._pad(b);
    };

    /** Aclara un color hex (para bordes internos). */
    CCATheme.prototype.lighten = function (hex, amount) {
        var r = parseInt(hex.substring(1, 3), 16);
        var g = parseInt(hex.substring(3, 5), 16);
        var b = parseInt(hex.substring(5, 7), 16);
        r = Math.min(255, Math.round(r + (255 - r) * amount));
        g = Math.min(255, Math.round(g + (255 - g) * amount));
        b = Math.min(255, Math.round(b + (255 - b) * amount));
        return '#' + this._pad(r) + this._pad(g) + this._pad(b);
    };

    CCATheme.prototype._pad = function (n) {
        var h = (n & 0xFF).toString(16);
        return h.length < 2 ? '0' + h : h;
    };

    /** Contraste de texto (pergamino u oscuridad) según luminancia. */
    CCATheme.prototype.textColorFor = function (hex) {
        var r = parseInt(hex.substring(1, 3), 16);
        var g = parseInt(hex.substring(3, 5), 16);
        var b = parseInt(hex.substring(5, 7), 16);
        var lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return lum > 0.55 ? '#241B10' : '#EDE0C8';
    };

    /** Escribe el <style id="custom-theme"> con los colores activos. */
    CCATheme.prototype.apply = function () {
        var frame = this.settings.frame;
        var button = this.settings.button;
        var frameLight = this.lighten(frame, 0.25);
        var frameDark = this.darken(frame, 0.45);
        var textOnButton = this.textColorFor(button);
        var ent = document.getElementById('entertainment');
        if (ent) {
            ent.style.color = ENT_COLORS[this.settings.ent] || ENT_COLORS.red;
        }
        var css =
            '.cc-btn { background-color: ' + button + ' !important; border-color: ' + frame + ' !important; color: ' + textOnButton + ' !important; }\n' +
            '.cc-btn.cc-btn-danger { color: #F0C8B8 !important; }\n' +
            '.cc-frame { border-color: ' + frame + ' !important; }\n' +
            '.cc-frame:before, .cc-frame:after { border-color: ' + frameLight + ' !important; }\n' +
            '.cc-input, .cc-select { border-color: ' + frame + ' !important; }\n' +
            '.cc-label { color: ' + frameLight + ' !important; }\n' +
            '.cc-panel-title { color: ' + frameLight + ' !important; }\n' +
            '.server-entry { border-color: ' + frameDark + ' !important; background-color: ' + frameDark + ' !important; }\n' +
            '#btn-fullscreen { border-color: ' + frameLight + ' !important; }\n' +
            '.load-stage.active .stage-mark { border-color: ' + frameLight + ' !important; }\n' +
            '.settings-cat { border-color: ' + frameDark + ' !important; }\n' +
            '.settings-cat.active { border-color: ' + frameLight + ' !important; color: ' + frameLight + ' !important; }\n' +
            '.vol-seg { border-color: ' + frameDark + ' !important; }\n' +
            '.vol-seg.on { background-color: ' + frameLight + ' !important; }\n' +
            '.settings-state { border-color: ' + frameDark + ' !important; }';
        this._writeStyle(css);
        this.persist();
    };

    /** Restablece TODOS los ajustes (colores, audio, cinemáticas, red). */
    CCATheme.prototype.resetAll = function () {
        this.settings.frame = DEFAULTS.frame;
        this.settings.button = DEFAULTS.button;
        this.settings.ent = DEFAULTS.ent;
        this.settings.music = true;
        this.settings.musicVol = DEFAULTS.musicVol;
        this.settings.clickVol = DEFAULTS.clickVol;
        this.settings.muteAll = false;
        this.settings.cinematics = true;
        this.settings.wsMode = 'auto';
        this.apply();
    };

    /** Restablece y limpia los estilos dinámicos. */
    CCATheme.prototype.reset = function () {
        this.settings.frame = DEFAULTS.frame;
        this.settings.button = DEFAULTS.button;
        this.settings.ent = DEFAULTS.ent;
        this._writeStyle('');
        var ent = document.getElementById('entertainment');
        if (ent) { ent.style.color = ENT_COLORS.red; }
        this.persist();
    };

    CCATheme.prototype._writeStyle = function (css) {
        var el = document.getElementById('custom-theme');
        if (!el) { return; }
        try {
            if (el.styleSheet) {
                el.styleSheet.cssText = css;      /* IE antiguo */
            } else if (typeof el.textContent === 'string') {
                el.textContent = css;
            } else {
                el.appendChild(document.createTextNode(css));
            }
        } catch (e) { /* sin estilos dinámicos: la paleta base del CSS queda */ }
    };

    CCATheme.prototype.persist = function () {
        var s = this.settings;
        var value = 'frame:' + s.frame + ' button:' + s.button +
                    ' ent:' + s.ent + ' music:' + (s.music ? 'true' : 'false') +
                    ' musicVol:' + s.musicVol + ' clickVol:' + s.clickVol +
                    ' muteAll:' + (s.muteAll ? 'true' : 'false') +
                    ' cinematics:' + (s.cinematics ? 'true' : 'false') +
                    ' discordRpc:' + ((s.discordRpc !== false) ? 'true' : 'false') +
                    ' wsMode:' + s.wsMode;
        CCAW.store.set('settings', value);
    };

    /** Serializa/deserializa la cuenta: "usuario\x01tokenHex". */
    CCATheme.prototype.tokenToHex = function (bytes) {
        var out = '', i;
        for (i = 0; i < bytes.length; i++) { out += this._pad(bytes[i]); }
        return out;
    };
    CCATheme.prototype.hexToToken = function (hex) {
        var out = [], i;
        for (i = 0; i + 1 < hex.length; i += 2) {
            out.push(parseInt(hex.substring(i, i + 2), 16));
        }
        return out;
    };

    CCAW.theme = new CCATheme();
    CCAW.SWATCHES = SWATCHES;
})(this);

/* 10-ui.js — Interfaz local del cliente:
 *   - Gestor de pantallas y navegación.
 *   - Splash "Creadores Program Entertainment" (fadeIn del logo, flip de
 *     "Entertainment" con respaldo sin 3D, expansión y fadeOut).
 *   - Menú principal (Jugar / Configuración / Cuenta), submenú Jugar
 *     (2 opciones), ajustes, cuenta y gestor de servidores.
 *   - Modal genérico, guarda de orientación horizontal y botón
 *     condicional de pantalla completa.
 * Todo funciona aunque el motor RetroDual2D falle (desacoplamiento total).
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var on = CCAW.compat.on;
    var off = CCAW.compat.off;
    var preventDefault = CCAW.compat.preventDefault;

    function $(id) { return window.document.getElementById(id); }

    /* Categorías de Configuración (paneles izquierdo/derecho). */
    var SETTINGS_CATS = ['personalization', 'audio', 'display', 'network', 'about'];

    /* Pantallas donde la cinemática sigue de fondo. */
    function isMenuScreen(id) {
        return id === 'screen-menu' || id === 'screen-play' ||
               id === 'screen-settings' || id === 'screen-account' ||
               id === 'screen-servers';
    }

    function CCAUI() {
        this.currentScreen = 'screen-splash';
        this.splashDone = false;
        this._animTimers = [];
        this._swatchTarget = 'frame';
        this._settingsCat = 'personalization';
        this._modalCb = null;
        this._fsPoll = null;
        this._orPoll = null;
        this.account = { username: null, token: null };
        this.servers = [];
    }

    CCAUI.prototype.str = function (key) {
        var s = (CCAW.config && CCAW.config.strings) || {};
        return s[key] !== undefined ? s[key] : key;
    };

    /* ================= Utilidades DOM ================= */

    CCAUI.prototype.show = function (id) {
        var screens = ['screen-splash', 'screen-boot', 'screen-menu', 'screen-play',
                       'screen-settings', 'screen-account', 'screen-servers',
                       'screen-gameload', 'screen-game'];
        var i;
        for (i = 0; i < screens.length; i++) {
            var el = $(screens[i]);
            if (el) {
                if (screens[i] === id) { el.className = 'screen visible'; }
                else { el.className = 'screen'; }
            }
        }
        this.currentScreen = id;
        /* Música del menú: activa en pantallas de menú, apagada en juego. */
        if (id === 'screen-game' || id === 'screen-gameload') {
            CCAW.audio.stopMenuMusic();
        } else if (this.splashDone) {
            CCAW.audio.startMenuMusic();
        }
        /* Cinemáticas de fondo: activas en TODOS los menús (principal,
         * Jugar, Configuración, Cuenta y Servidores de comunidad);
         * start() es idempotente, así que al navegar entre ellos la
         * escena sigue de fondo sin reiniciarse. Al salir de los menús
         * (carga de servidor/juego), stop() oculta la capa y limpia
         TODOS sus timers (13-cinematics.js). */
        if (CCAW.cinematics) {
            if (isMenuScreen(id)) { CCAW.cinematics.start(); }
            else { CCAW.cinematics.stop(); }
        }
        /* Rich Presence de Discord: los menus anuncian el estado 1
         * ('menus', con dedup/debounce); las pantallas de juego no
         * tocan aqui — al entrar en partida llama setServer() el
         * modulo de juego (14-discord.js). */
        if (CCAW.discord) { CCAW.discord.onScreen(id); }
        /* Wakeup del servicio de cuentas al abrir la interfaz de login:
         * arranca la cadena de reintentos de 30 s mientras el usuario
         * escribe su código (el servicio gratuito puede tardar en
         * despertar). No bloquea los menús ni el flujo local. */
        if (id === 'screen-account') { CCAW.auth.wakeup(); }
        /* Recentrar/ajustar al tamaño de ventana de la pantalla mostrada. */
        this._fixCentering();
    };

    /** Botón medieval con clic de UI incorporado. */
    CCAUI.prototype.bindBtn = function (id, fn) {
        var el = typeof id === 'string' ? $(id) : id;
        if (!el) { return; }
        var self = this;
        on(el, 'click', function (ev) {
            preventDefault(ev);
            CCAW.audio.playClick();
            fn.call(self, el);
        });
    };

    /* ================= Animación JS (2009-safe) ================= */

    CCAUI.prototype._setOpacity = function (el, v) {
        try {
            el.style.opacity = String(v);
            if (typeof el.style.filter === 'string' || el.filters) {
                try { el.style.filter = 'alpha(opacity=' + Math.round(v * 100) + ')'; } catch (e) { }
            }
        } catch (e) { }
    };

    CCAUI.prototype._setTransform = function (el, value) {
        try {
            var s = el.style;
            if (typeof s.webkitTransform === 'string') { s.webkitTransform = value; }
            if (typeof s.MozTransform === 'string') { s.MozTransform = value; }
            if (typeof s.OTransform === 'string') { s.OTransform = value; }
            if (typeof s.msTransform === 'string') { s.msTransform = value; }
            if (typeof s.transform === 'string') { s.transform = value; }
        } catch (e) { }
    };

    CCAUI.prototype._has3D = function () {
        var probe = window.document.createElement('div');
        var s = probe.style;
        return typeof s.webkitPerspective === 'string' ||
               typeof s.MozPerspective === 'string' ||
               typeof s.OPerspective === 'string' ||
               typeof s.perspective === 'string';
    };

    /** Animación genérica por pasos: props = {opacity:[desde,hasta], rotateX:[..]} */
    CCAUI.prototype.animate = function (el, props, ms, cb) {
        var self = this;
        var steps = Math.max(6, Math.round(ms / 30));
        var step = 0;
        var names = [], i = 0;
        for (var k in props) {
            if (props.hasOwnProperty(k)) { names.push(k); }
        }
        var timer = window.setInterval(function () {
            var t = step / steps;
            for (i = 0; i < names.length; i++) {
                var name = names[i];
                var from = props[name][0], to = props[name][1];
                var val = from + (to - from) * t;
                if (name === 'opacity') {
                    self._setOpacity(el, val);
                } else if (name === 'rotateX') {
                    self._setTransform(el, 'rotateX(' + val + 'deg)');
                } else if (name === 'scale') {
                    self._setTransform(el, 'scale(' + val + ')');
                } else if (name === 'letterSpacing') {
                    try { el.style.letterSpacing = val + 'px'; } catch (e) { }
                } else if (name === 'fontSize') {
                    try { el.style.fontSize = val + 'px'; } catch (e) { }
                }
            }
            step++;
            if (step > steps) {
                window.clearInterval(timer);
                if (typeof cb === 'function') { cb(); }
            }
        }, ms / steps);
        this._animTimers.push(timer);
        return timer;
    };

    CCAUI.prototype._clearAnims = function () {
        var i;
        for (i = 0; i < this._animTimers.length; i++) {
            window.clearInterval(this._animTimers[i]);
        }
        this._animTimers = [];
    };

    /* ================= Ajuste responsivo (2009-safe) ================= */

    /** Tamaño de la ventana de forma segura en navegadores viejos. */
    CCAUI.prototype._viewportSize = function () {
        var d = window.document, w, h;
        if (typeof window.innerWidth === 'number' && window.innerWidth > 0) {
            w = window.innerWidth;
            h = window.innerHeight;
        } else if (d.documentElement && d.documentElement.clientWidth > 0) {
            w = d.documentElement.clientWidth;
            h = d.documentElement.clientHeight;
        } else if (d.body && d.body.clientWidth > 0) {
            w = d.body.clientWidth;
            h = d.body.clientHeight;
        } else {
            w = 800;
            h = 480;
        }
        return { w: w, h: h };
    };

    /** Escala una imagen a caber en maxW x maxH conservando el aspecto. */
    CCAUI.prototype._fitImg = function (img, maxW, maxH, natW, natH) {
        var nw = img.naturalWidth || natW || 800;
        var nh = img.naturalHeight || natH || 600;
        var w = maxW, h = Math.round(w * nh / nw);
        if (h > maxH) {
            h = maxH;
            w = Math.round(h * nw / nh);
        }
        img.style.width = Math.round(w) + 'px';
        img.style.height = Math.round(h) + 'px';
    };

    /** Dimensiona el splash: el logotipo cubre el 100% de la pantalla
     *  conservando su relación de aspecto (cobertura centrada) y
     *  "Entertainment" se coloca debajo de "Program" sin salirse. */
    CCAUI.prototype._layoutSplash = function () {
        var splash = $('screen-splash');
        if (!splash) { return; }
        var vp = this._viewportSize();
        var logo = splash.getElementsByTagName('img')[0];
        var geo = { s: 1, left: 0, top: 0, nh: 1048 };
        if (logo) {
            var nw = logo.naturalWidth || 1400;
            var nh = logo.naturalHeight || 1048;
            /* Cobertura: la escala mayor hace que el logotipo llene
             * TODA la pantalla sin deformarlo. */
            var s = Math.max(vp.w / nw, vp.h / nh);
            var dw = Math.round(nw * s);
            var dh = Math.round(nh * s);
            var dl = Math.round((vp.w - dw) / 2);
            var dtp = Math.round((vp.h - dh) / 2);
            logo.style.left = dl + 'px';
            logo.style.top = dtp + 'px';
            logo.style.width = dw + 'px';
            logo.style.height = dh + 'px';
            geo = { s: s, left: dl, top: dtp, nh: nh };
        }
        var ent = $('entertainment');
        if (ent) {
            var size = Math.max(20, Math.min(44, Math.floor(vp.w / 16), Math.floor(vp.h / 7)));
            this._entSize = size;
            ent.style.fontSize = size + 'px';
            /* Debajo de "Program" en el logotipo (~70% de su altura),
             * con tope para no salirse de la pantalla (se reserva el
             * alto extra de la animación de expansión). */
            var entH = Math.round(size * 1.2);
            var top = Math.round(geo.top + geo.nh * 0.70 * geo.s);
            var maxTop = vp.h - Math.ceil(entH * 1.5) - 6;
            if (top > maxTop) { top = maxTop; }
            if (top < 4) { top = 4; }
            ent.style.top = top + 'px';
        }
    };

    /** Dimensiona los títulos del juego para que quepan en pantalla. */
    CCAUI.prototype._sizeTitles = function () {
        var vp = this._viewportSize();
        var imgs = [], i;
        if (window.document.getElementsByClassName) {
            imgs = window.document.getElementsByClassName('title-img');
        }
        for (i = 0; i < imgs.length; i++) {
            this._fitImg(imgs[i], Math.round(vp.w * 0.7), Math.round(vp.h * 0.32), 1042, 415);
        }
    };

    /** Centrado vertical seguro: si el contenido no cabe en la ventana,
     *  alinea arriba para que el scroll llegue a TODO el contenido
     *  (bug clásico de table-cell con vertical-align: middle: se corta
     *  por arriba y no se puede hacer scroll hasta allí). */
    CCAUI.prototype._fixCentering = function () {
        var vp = this._viewportSize();
        var lists = [], i, j;
        if (window.document.getElementsByClassName) {
            lists.push(window.document.getElementsByClassName('center-col-cell'));
        }
        for (i = 0; i < lists.length; i++) {
            for (j = 0; j < lists[i].length; j++) {
                var cell = lists[i][j];
                var ch = 0, kids = cell.childNodes;
                for (var k = 0; k < kids.length; k++) {
                    if (kids[k].nodeType === 1) { ch += kids[k].offsetHeight; }
                }
                /* margen inferior del título + padding de la celda. */
                ch += 44;
                cell.style.verticalAlign = (ch > vp.h) ? 'top' : 'middle';
            }
        }
    };

    /** Reajusta todo lo dependiente del tamaño de la ventana. */
    CCAUI.prototype._relayout = function () {
        this._layoutSplash();
        this._sizeTitles();
        this._fixCentering();
    };

    /* ================= Splash ================= */

    CCAUI.prototype.playSplash = function () {
        var self = this;
        var splash = $('screen-splash');
        var logo = splash ? splash.getElementsByTagName('img')[0] : null;
        var ent = $('entertainment');

        if (!splash) {
            /* Sin elemento de splash: ir directo al arranque. */
            this.splashDone = true;
            this.show('screen-boot');
            this.runBoot();
            return;
        }

        /* Dimensionar logo y texto según la ventana ANTES de animar. */
        this._layoutSplash();

        /* Estado inicial: logo invisible (fadeIn del logotipo). */
        this._setOpacity(splash, 1);
        if (logo) { this._setOpacity(logo, 0); }
        /* "Entertainment" SIN fadeIn: entra ya visible directamente con
         * el flip 3D (respaldo: escala 2D si no hay transformaciones). */
        if (ent) {
            this._setOpacity(ent, 1);
            ent.style.visibility = 'hidden';
            if (this._has3D()) { this._setTransform(ent, 'rotateX(90deg)'); }
            else { this._setTransform(ent, 'scale(0.55)'); }
        }

        function skip(ev) {
            preventDefault(ev);
            self._finishSplash();
        }
        on(splash, 'click', skip);

        var t = this;
        /* Fase 0: fadeIn del logotipo completo de Creadores Program. */
        if (logo) {
            t.animate(logo, { opacity: [0, 1] }, 1100, function () {
                /* Fase 1: "Entertainment" entra con flip, ya visible (sin fade). */
                if (!ent) { t._holdSplash(); return; }
                ent.style.visibility = 'visible';
                if (t._has3D()) {
                    t.animate(ent, { rotateX: [90, 0] }, 850, function () {
                        /* Fase 2: expansión. */
                        t.animate(ent, { scale: [1, 1.45], letterSpacing: [4, 12] }, 620, function () {
                            t._holdSplash();
                        });
                    });
                } else {
                    /* Navegador sin flip 3D: entrada por escala 2D. */
                    t.animate(ent, { scale: [0.55, 1] }, 850, function () {
                        t.animate(ent, { letterSpacing: [4, 12] }, 620, function () {
                            t._holdSplash();
                        });
                    });
                }
            });
        } else {
            t._holdSplash();
        }
    };

    CCAUI.prototype._holdSplash = function () {
        var t = this;
        window.setTimeout(function () {
            if (!t.splashDone) { t._finishSplash(); }
        }, 1100);
    };

    CCAUI.prototype._finishSplash = function () {
        if (this.splashDone) { return; }
        this.splashDone = true;
        this._clearAnims();
        var t = this;
        var splash = $('screen-splash');
        /* Fase 3: fadeOut del splash. */
        this.animate(splash, { opacity: [1, 0] }, 700, function () {
            t.show('screen-boot');
            t._setOpacity(splash, 1);
            t.runBoot();
        });
    };

    /* ================= Pantalla de carga inicial ================= */

    CCAUI.prototype.runBoot = function () {
        var self = this;
        var dots = $('boot-dots');
        var count = 0;
        var timer = window.setInterval(function () {
            if (!dots) { window.clearInterval(timer); return; }
            count = (count + 1) % 4;
            var s = '';
            var i;
            for (i = 0; i < count; i++) { s += '.'; }
            if (typeof dots.textContent === 'string') { dots.textContent = s; }
            else { dots.innerHTML = s; }
        }, 420);
        this._animTimers.push(timer);
        window.setTimeout(function () {
            window.clearInterval(timer);
            self.show('screen-menu');
            CCAW.audio.startMenuMusic();
            self._maybeFirstRun();
        }, 1800);
    };

    /* ================= Primer inicio ================= */

    CCAUI.prototype._maybeFirstRun = function () {
        var self = this;
        CCAW.store.get('firstRun', function (val) {
            if (val !== null) { return; }
            CCAW.store.set('firstRun', '1');
            self.modal(self.str('first.title'), self.str('first.text'), [
                { label: self.str('first.action'), primary: true, fn: function () {
                    self.show('screen-account');
                } },
                { label: self.str('first.later'), fn: null }
            ]);
        });
    };

    /* ================= Modal genérico ================= */

    CCAUI.prototype.modal = function (title, text, buttons) {
        var layer = $('modal-layer');
        if (!layer) { return; }
        var t = $('modal-title'), x = $('modal-text'), btns = $('modal-buttons');
        if (t && typeof t.textContent === 'string') { t.textContent = title; }
        else if (t) { t.innerHTML = title; }
        if (x && typeof x.textContent === 'string') { x.textContent = text; }
        else if (x) { x.innerHTML = text; }
        /* Limpia botones previos */
        while (btns.firstChild) { btns.removeChild(btns.firstChild); }
        var i, self = this;
        for (i = 0; i < buttons.length; i++) {
            (function (btn) {
                var el = window.document.createElement('div');
                el.className = 'cc-btn cc-btn-small' + (btn.primary ? ' cc-btn-primary' : '');
                if (typeof el.textContent === 'string') { el.textContent = btn.label; }
                else { el.innerHTML = btn.label; }
                on(el, 'click', function (ev) {
                    preventDefault(ev);
                    CCAW.audio.playClick();
                    self.closeModal();
                    if (typeof btn.fn === 'function') { btn.fn(); }
                });
                btns.appendChild(el);
            })(buttons[i]);
        }
        layer.className = 'visible';
    };

    CCAUI.prototype.closeModal = function () {
        var layer = $('modal-layer');
        if (layer) { layer.className = ''; }
    };

    /* ================= Ajustes ================= */

    /** Escribe texto en un elemento (textContent ES3 con respaldo). */
    CCAUI.prototype._setText = function (el, txt) {
        if (!el) { return; }
        if (typeof el.textContent === 'string') { el.textContent = txt; }
        else { el.innerHTML = txt; }
    };

    /** Texto Sí/No de un interruptor. */
    CCAUI.prototype._onOff = function (val) {
        return this.str(val ? 'settings.on' : 'settings.off');
    };

    CCAUI.prototype._syncSettingsUI = function () {
        var s = CCAW.theme.settings;
        var f = $('color-frame'), b = $('color-button');
        var hf = $('hex-frame'), hb = $('hex-button');
        if (f && this._colorInputsOk(f)) { f.value = s.frame; }
        if (b && this._colorInputsOk(b)) { b.value = s.button; }
        if (hf) { hf.value = s.frame; }
        if (hb) { hb.value = s.button; }

        /* Interruptores (texto Sí/No). */
        this._setText($('btn-music-toggle'), this._onOff(s.music));
        this._setText($('btn-muteall-toggle'), this._onOff(s.muteAll));
        this._setText($('btn-cinematics-toggle'), this._onOff(s.cinematics));

        /* Modo WebSocket. */
        this._setText($('btn-wsmode-toggle'),
            this.str(s.wsMode === 'native' ? 'settings.net.wsNative' : 'settings.net.wsAuto'));

        /* Barras de volumen (segmentos encendidos). */
        this._syncVolUI();

        /* Vista previa: color de "Entertainment". */
        var pv = $('preview-ent');
        if (pv) {
            try { pv.style.color = s.ent === 'green' ? '#2FA84F' : '#C1352D'; } catch (e) { }
        }

        /* Datos vivos de Red y almacenamiento / Pantalla. */
        this._syncRuntimeInfo();
    };

    /** Refresca las barras de volumen (10 segmentos, paso 10%). */
    CCAUI.prototype._syncVolUI = function () {
        var s = CCAW.theme.settings;
        this._fillVolBar($('vol-music-bar'), s.musicVol);
        this._fillVolBar($('vol-click-bar'), s.clickVol);
    };

    CCAUI.prototype._fillVolBar = function (bar, vol) {
        if (!bar) { return; }
        var segs, i, on;
        on = Math.round(vol / 10);
        segs = bar.childNodes;
        for (i = 0; i < segs.length; i++) {
            if (segs[i].nodeType === 1) {
                segs[i].className = (i < on) ? 'vol-seg on' : 'vol-seg';
            }
        }
    };

    /** Fila de pantalla completa (estado + botón solo en ventana). */
    CCAUI.prototype._syncFsRow = function () {
        var fs = this._isFullscreen();
        this._setText($('fs-state'),
            this.str(fs ? 'settings.display.fullscreen' : 'settings.display.windowed'));
        var goFs = $('btn-settings-fullscreen');
        if (goFs) {
            goFs.style.display = fs ? 'none' : 'inline-block';
        }
    };

    /** Estados informativos: pantalla completa, WebSocket, almacenamiento. */
    CCAUI.prototype._syncRuntimeInfo = function () {
        /* Pantalla completa (estado + botón visible solo en ventana). */
        this._syncFsRow();

        /* Rich Presence de Discord: fila visible SOLO si el puente del
         * wrapper existe (en navegador/Android no hay nada que decidir). */
        this._syncDiscordRow();

        /* WebSocket: constructor disponible + conexión. */
        var wsEl = $('ws-state');
        if (wsEl) {
            var txt;
            if (!CCAW.ws.isSupported()) {
                txt = this.str('settings.net.unsupported');
            } else {
                txt = CCAW.ws.ctorName() +
                    (CCAW.ws.isConnected() ? ' \u2014 ' + this.str('settings.net.connected') : '');
            }
            this._setText(wsEl, txt);
        }

        /* Plataforma detectada (byte del LoginDatapacket): ID hex +
         * nombre oficial; solo diagnóstico, no afecta al login. */
        var plEl = $('platform-state');
        if (plEl) {
            var pinfo = CCAW.proto.platformInfo();
            this._setText(plEl, pinfo.hex + ' \u2014 ' + pinfo.name);
        }

        /* Almacenamiento: nivel activo + entradas guardadas. */
        var tierEl = $('store-tier');
        if (tierEl) {
            var map = { indexeddb: 'IndexedDB', localstorage: 'localStorage',
                        sessionstorage: 'sessionStorage', cookies: 'cookies',
                        memory: 'memory', none: '\u2014' };
            this._setText(tierEl, map[CCAW.store.tier] || CCAW.store.tier);
        }
        this._setText($('store-entries'),
            this.str('settings.net.entries').replace('%s', String(CCAW.store.count())));

        /* Versión en Acerca de. */
        this._setText($('about-version'),
            'CreadorCraft Adventure Client v' +
            ((CCAW.config && CCAW.config.version) || '1.0.0'));

        /* Repo de F-Droid (Acerca de): SOLO en Android — allí es donde
         * el APK se distribuye por el repo F-Droid de Creadores Program
         * (CreaProFDR). Detección por el byte de plataforma oficial de
         * LoginDatapacket (misma cadena que muestra "Plataforma"). */
        var fdRow = $('about-fdroid-row');
        if (fdRow) {
            var isAndroid = false;
            try {
                isAndroid = CCAW.proto.platformInfo().id ===
                    CCAW.proto.PLATFORM.ANDROID;
            } catch (e) { isAndroid = false; }
            try {
                fdRow.style.display = isAndroid ? '' : 'none';
            } catch (e2) { /* estilos bloqueados: fila queda oculta */ }
        }

        /* Estado del servicio de cuentas (wakeup de la API de auth). */
        var authEl = $('auth-state');
        if (authEl) {
            var wakeMap = {
                waking: 'settings.net.authWaking',
                online: 'settings.net.authOnline',
                retrying: 'settings.net.authRetrying'
            };
            var wst = CCAW.auth.wakeState;
            this._setText(authEl,
                wakeMap[wst] ? this.str(wakeMap[wst]) : '\u2014');
        }
    };

    /** Fila de Discord (Red y almacenamiento): visible SOLO cuando el
     *  puente window.discordRpc del wrapper existe. La deteccion se
     *  repite en cada sync (cache positiva en el propio CCADiscord):
     *  la inyeccion llega tras SUCCEEDED, posiblemente despues de abrir
     *  Configuracion por primera vez. El estado bajo el interruptor
     *  distingue conectado / detectado / sin Discord. */
    CCAUI.prototype._syncDiscordRow = function () {
        var label = $('discord-rpc-label');
        var row = $('discord-rpc-row');
        var state = $('discord-rpc-state');
        var btn = $('btn-discord-toggle');
        if (!label || !row || !btn) { return; }
        var supported = !!(CCAW.discord && CCAW.discord.isSupported());
        var show = supported ? '' : 'none';
        try {
            label.style.display = show;
            row.style.display = show;
            if (state) { state.style.display = show; }
        } catch (e) { /* estilos bloqueados: fila queda como este */ }
        if (supported) {
            this._setText(btn,
                this._onOff(CCAW.theme.settings.discordRpc !== false));
            if (state) {
                var map = {
                    connected: 'settings.net.rpcConnected',
                    detected: 'settings.net.rpcDetected',
                    disabled: 'settings.net.rpcOff',
                    missing: 'settings.net.rpcMissing'
                };
                var st = CCAW.discord.status();
                this._setText(state, this.str(map[st] || 'settings.net.rpcMissing'));
            }
        }
    };

    CCAUI.prototype._colorInputsOk = function () {
        return CCAW.theme.colorInputSupported;
    };

    CCAUI.prototype._buildSwatches = function () {
        var holder = $('swatches');
        if (!holder) { return; }
        while (holder.firstChild) { holder.removeChild(holder.firstChild); }
        var self = this;
        var list = CCAW.SWATCHES || [];
        var i;
        for (i = 0; i < list.length; i++) {
            (function (color) {
                var sw = window.document.createElement('div');
                sw.className = 'cc-swatch';
                sw.style.backgroundColor = color;
                sw.setAttribute('title', color);
                on(sw, 'click', function () {
                    CCAW.audio.playClick();
                    self.applyColor(self._swatchTarget, color);
                });
                holder.appendChild(sw);
            })(list[i]);
        }
    };

    /** Aplica un color al objetivo (frame|button) y persiste. */
    CCAUI.prototype.applyColor = function (target, hex) {
        var theme = CCAW.theme;
        if (!theme.validHex(hex)) { return false; }
        hex = theme.normalizeHex(hex);
        theme.settings[target] = hex;
        theme.apply();
        this._syncSettingsUI();
        return true;
    };

    CCAUI.prototype._bindSettings = function () {
        var self = this;
        var f = $('color-frame'), b = $('color-button');
        var hf = $('hex-frame'), hb = $('hex-button');

        /* Objetivo de las muestras: el último campo enfocado. */
        on(hf, 'focus', function () { self._swatchTarget = 'frame'; });
        on(hb, 'focus', function () { self._swatchTarget = 'button'; });
        on(f, 'click', function () { self._swatchTarget = 'frame'; });
        on(b, 'click', function () { self._swatchTarget = 'button'; });

        /* input type=color (nativos modernos). */
        if (CCAW.theme.colorInputSupported) {
            on(f, 'change', function () {
                if (f.value) { self.applyColor('frame', f.value); }
            });
            on(b, 'change', function () {
                if (b.value) { self.applyColor('button', b.value); }
            });
        } else {
            /* Sin soporte: se ocultan los pickers y quedan muestras + hex. */
            if (f) { f.style.display = 'none'; }
            if (b) { b.style.display = 'none'; }
        }

        /* Respaldo ES3: entrada hexadecimal. */
        this.bindBtn('btn-hex-frame', function () {
            if (!this.applyColor('frame', (hf ? hf.value : '') || '')) {
                this.modal(this.str('modal.error'), this.str('servers.invalid'), [
                    { label: this.str('common.accept'), primary: true, fn: null }
                ]);
            }
        });
        this.bindBtn('btn-hex-button', function () {
            if (!this.applyColor('button', (hb ? hb.value : '') || '')) {
                this.modal(this.str('modal.error'), this.str('servers.invalid'), [
                    { label: this.str('common.accept'), primary: true, fn: null }
                ]);
            }
        });

        this.bindBtn('btn-ent-red', function () {
            CCAW.theme.settings.ent = 'red';
            CCAW.theme.apply();
        });
        this.bindBtn('btn-ent-green', function () {
            CCAW.theme.settings.ent = 'green';
            CCAW.theme.apply();
        });

        this.bindBtn('btn-music-toggle', function () {
            CCAW.theme.settings.music = !CCAW.theme.settings.music;
            CCAW.audio.enabled = CCAW.theme.settings.music;
            CCAW.theme.persist();
            if (!CCAW.theme.settings.music) {
                CCAW.audio.stopMenuMusic();
            } else {
                CCAW.audio.startMenuMusic();
            }
            this._syncSettingsUI();
        });

        this.bindBtn('btn-settings-reset', function () {
            CCAW.theme.reset();
            this._syncSettingsUI();
            this.modal(this.str('settings.title'), this.str('settings.resetDone'), [
                { label: this.str('common.accept'), primary: true, fn: null }
            ]);
        });

        /* ---- Categorías (panel izquierdo): alternar panel de opciones ---- */
        var cats = SETTINGS_CATS;
        var i;
        for (i = 0; i < cats.length; i++) {
            (function (cat) {
                var el = $('setcat-' + cat);
                if (!el) { return; }
                on(el, 'click', function (ev) {
                    preventDefault(ev);
                    CCAW.audio.playClick();
                    self._showSettingsCat(cat);
                });
            })(cats[i]);
        }
        this._showSettingsCat(this._settingsCat);

        /* ---- Audio: barras de volumen ES3 (10 segmentos clicables) ---- */
        this._buildVolBar('music');
        this._buildVolBar('click');

        this.bindBtn('btn-muteall-toggle', function () {
            var st = CCAW.theme.settings;
            st.muteAll = !st.muteAll;
            CCAW.theme.persist();
            if (st.muteAll) {
                CCAW.audio.stopMenuMusic();
            } else if (st.music) {
                CCAW.audio.startMenuMusic();
            }
            this._syncSettingsUI();
        });

        /* ---- Pantalla y controles ---- */
        this.bindBtn('btn-settings-fullscreen', function () {
            this._requestFullscreen();
        });

        this.bindBtn('btn-cinematics-toggle', function () {
            var st = CCAW.theme.settings;
            st.cinematics = !st.cinematics;
            CCAW.theme.persist();
            if (!st.cinematics) {
                if (CCAW.cinematics) { CCAW.cinematics.stop(); }
            } else if (isMenuScreen(this.currentScreen) && CCAW.cinematics) {
                CCAW.cinematics.start();
            }
            this._syncSettingsUI();
        });

        /* ---- Red y almacenamiento ---- */
        this.bindBtn('btn-wsmode-toggle', function () {
            var st = CCAW.theme.settings;
            st.wsMode = (st.wsMode === 'native') ? 'auto' : 'native';
            CCAW.theme.persist();
            this._syncSettingsUI();
        });

        /* Rich Presence de Discord: solo visible con puente (fila oculta
         * por _syncDiscordRow en navegador/Android). El ajuste se persiste
         * como el resto y se aplica en vivo (14-discord.js). */
        this.bindBtn('btn-discord-toggle', function () {
            var st = CCAW.theme.settings;
            st.discordRpc = !(st.discordRpc !== false);
            CCAW.theme.persist();
            if (CCAW.discord) { CCAW.discord.setEnabled(st.discordRpc); }
            this._syncSettingsUI();
        });

        this.bindBtn('btn-clear-store', function () {
            this.modal(this.str('settings.net.clearCache'), this.str('settings.net.clearConfirm'), [
                { label: this.str('common.delete'), primary: true, fn: function () {
                    self._clearLocalData();
                } },
                { label: this.str('common.cancel'), fn: null }
            ]);
        });
    };

    /** Cambia la categoría activa de Configuración (marcado + panel). */
    CCAUI.prototype._showSettingsCat = function (cat) {
        this._settingsCat = cat;
        var i, btn, pane;
        for (i = 0; i < SETTINGS_CATS.length; i++) {
            btn = $('setcat-' + SETTINGS_CATS[i]);
            pane = $('setpane-' + SETTINGS_CATS[i]);
            if (btn) {
                btn.className = 'settings-cat' +
                    (SETTINGS_CATS[i] === cat ? ' active' : '');
            }
            if (pane) {
                pane.className = 'settings-pane' +
                    (SETTINGS_CATS[i] === cat ? ' active' : '');
            }
        }
        /* Refresca los datos vivos de la categoría mostrada. */
        this._syncSettingsUI();
    };

    /** Construye la barra de volumen de 10 segmentos (una sola vez). */
    CCAUI.prototype._buildVolBar = function (kind) {
        var bar = $('vol-' + kind + '-bar');
        if (bar && !bar._ccawBuilt) {
            bar._ccawBuilt = true;
            var self = this;
            var i;
            for (i = 0; i < 10; i++) {
                (function (seg) {
                    var el = window.document.createElement('div');
                    el.className = 'vol-seg';
                    on(el, 'click', function (ev) {
                        preventDefault(ev);
                        CCAW.audio.playClick();
                        self._setVol(kind, (seg + 1) * 10);
                    });
                    bar.appendChild(el);
                })(i);
            }
        }
        var self2 = this;
        this.bindBtn('vol-' + kind + '-minus', function () {
            self2._setVol(kind, self2._volOf(kind) - 10);
        });
        this.bindBtn('vol-' + kind + '-plus', function () {
            self2._setVol(kind, self2._volOf(kind) + 10);
        });
    };

    CCAUI.prototype._volOf = function (kind) {
        var st = CCAW.theme.settings;
        return kind === 'music' ? st.musicVol : st.clickVol;
    };

    /** Fija el volumen (0..100), persiste y aplica en vivo. */
    CCAUI.prototype._setVol = function (kind, v) {
        if (v < 0) { v = 0; }
        if (v > 100) { v = 100; }
        CCAW.theme.settings[kind === 'music' ? 'musicVol' : 'clickVol'] = v;
        CCAW.theme.persist();
        this._syncVolUI();
        /* Feedback inmediato al ajustar. */
        if (kind === 'music') {
            CCAW.audio.applyVolumes();
        }
    };

    /** Borra los datos locales (ajustes, servidores, cuenta) tras confirmar. */
    CCAUI.prototype._clearLocalData = function () {
        var keys = ['settings', 'servers', 'account'];
        var i;
        for (i = 0; i < keys.length; i++) { CCAW.store.remove(keys[i]); }

        /* Estado en memoria: cuenta y servidores fuera; ajustes por defecto. */
        this.account.username = null;
        this.account.token = null;
        this.servers = [];
        CCAW.audio.enabled = true;
        CCAW.theme.resetAll();

        /* Música y cinemáticas según los valores por defecto. */
        CCAW.audio.stopMenuMusic();
        CCAW.audio.startMenuMusic();
        if (isMenuScreen(this.currentScreen) && CCAW.cinematics) {
            if (CCAW.theme.settings.cinematics) { CCAW.cinematics.start(); }
        }

        this._syncAccountUI();
        this._syncSettingsUI();
        this.modal(this.str('settings.net.cache'), this.str('settings.net.clearDone'), [
            { label: this.str('common.accept'), primary: true, fn: null }
        ]);
    };

    /* ================= Cuenta ================= */

    CCAUI.prototype._syncAccountUI = function () {
        var status = $('account-status');
        var loginZone = $('account-login-zone');
        var logoutZone = $('account-logout-zone');
        var loggedIn = !!(this.account.username && this.account.token);
        if (status) {
            var v = loggedIn ? (this.str('account.loggedAs') + ' ' + this.account.username) :
                               this.str('account.notLogged');
            if (typeof status.textContent === 'string') { status.textContent = v; }
            else { status.innerHTML = v; }
        }
        if (loginZone) { loginZone.style.display = loggedIn ? 'none' : 'block'; }
        if (logoutZone) { logoutZone.style.display = loggedIn ? 'block' : 'none'; }
    };

    /** Parsea el código de 6 bytes: decimales "12,34,..." o 12 hex. */
    CCAUI.prototype.parseCode = function (raw) {
        var s = String(raw || '').replace(/\s+/g, '');
        if (s.charAt(0) === '[' && s.charAt(s.length - 1) === ']') {
            s = s.substring(1, s.length - 1);   // tolerar el pegado directo del mensaje del bot
        }
        var out = [], i;
        if (s.indexOf(',') >= 0) {
            var parts = s.split(',');
            if (parts.length !== 6) { return null; }
            for (i = 0; i < 6; i++) {
                var n = parseInt(parts[i], 10);
                if (isNaN(n) || n < 0 || n > 255) { return null; }
                out.push(n);
            }
            return out;
        }
        if (s.charAt(0) === '[' && s.charAt(s.length - 1) === ']') {
            s = s.substring(1, s.length - 1).replace(/\s+/g, '');
            if (s.indexOf(',') >= 0) { return this.parseCode(s); }
        }
        if (s.length === 12) {
            for (i = 0; i < 12; i += 2) {
                var b = parseInt(s.substring(i, i + 2), 16);
                if (isNaN(b) || b < 0 || b > 255) { return null; }
                out.push(b);
            }
            return out;
        }
        return null;
    };

    CCAUI.prototype._bindAccount = function () {
        var self = this;
        var input = $('account-code');

        this.bindBtn('btn-account-login', function () {
            var code = self.parseCode(input ? input.value : '');
            if (!code) {
                self.modal(self.str('modal.error'), self.str('account.codeInvalid'), [
                    { label: self.str('common.accept'), primary: true, fn: null }
                ]);
                return;
            }
            /* WakeUp al abrir la interfaz de inicio de sesión (API doc). */
            CCAW.auth.wakeup();
            CCAW.auth.login(code, function (res) {
                if (res.ok && res.token && res.token.length === 32) {
                    self.account.username = res.username;
                    self.account.token = res.token;
                    CCAW.store.set('account',
                        (res.username || '') + '\x01' + CCAW.theme.tokenToHex(res.token));
                    self._syncAccountUI();
                    self.modal(self.str('account.title'),
                        self.str('account.loginOk').replace('%s', res.username || ''), [
                        { label: self.str('common.accept'), primary: true, fn: null }
                    ]);
                } else if (res.error === 'unauthorized' || res.error === 'bad-response') {
                    /* 401 = código incorrecto; fallo de red = netFail. */
                    self.modal(self.str('modal.error'), self.str('account.loginFail'), [
                        { label: self.str('common.accept'), primary: true, fn: null }
                    ]);
                } else {
                    self.modal(self.str('modal.error'), self.str('account.netFail'), [
                        { label: self.str('common.accept'), primary: true, fn: null }
                    ]);
                }
            });
        });

        this.bindBtn('btn-account-logout', function () {
            self.account.username = null;
            self.account.token = null;
            CCAW.store.remove('account');
            self._syncAccountUI();
            self.modal(self.str('account.title'), self.str('account.logoutOk'), [
                { label: self.str('common.accept'), primary: true, fn: null }
            ]);
        });

        on(input, 'keydown', function (ev) {
            var k = ev && (ev.keyCode || ev.which);
            if (k === 13) {
                preventDefault(ev);
                var btn = $('btn-account-login');
                if (btn) {
                    if (typeof btn.click === 'function') { btn.click(); }
                    else if (typeof btn.onclick === 'function') { btn.onclick(); }
                }
            }
        });
    };

    /* ================= Servidores ================= */

    CCAUI.prototype._loadServers = function (cb) {
        var self = this;
        CCAW.store.get('servers', function (val) {
            self.servers = [];
            if (val) {
                var entries = val.split('\x02');
                var i, parts;
                for (i = 0; i < entries.length; i++) {
                    if (!entries[i]) { continue; }
                    parts = entries[i].split('\x01');
                    if (parts.length >= 2) {
                        self.servers.push({
                            name: parts[0],
                            addr: parts[1],
                            added: parts[2] || ''
                        });
                    }
                }
            }
            if (typeof cb === 'function') { cb(self.servers); }
        });
    };

    CCAUI.prototype._saveServers = function () {
        var out = [], i;
        for (i = 0; i < this.servers.length; i++) {
            out.push(this._cleanName(this.servers[i].name) + '\x01' +
                     this._cleanName(this.servers[i].addr) + '\x01' +
                     (this.servers[i].added || ''));
        }
        CCAW.store.set('servers', out.join('\x02'));
    };

    CCAUI.prototype._cleanName = function (s) {
        return String(s || '').replace(/[\x01\x02]/g, '');
    };

    CCAUI.prototype._renderServers = function () {
        var holder = $('servers-list');
        if (!holder) { return; }
        while (holder.firstChild) { holder.removeChild(holder.firstChild); }
        var self = this;
        var i;
        if (this.servers.length === 0) {
            var empty = window.document.createElement('div');
            empty.className = 'cc-text';
            var msg = this.str('servers.empty');
            if (typeof empty.textContent === 'string') { empty.textContent = msg; }
            else { empty.innerHTML = msg; }
            holder.appendChild(empty);
            return;
        }
        for (i = 0; i < this.servers.length; i++) {
            (function (idx) {
                var entry = self.servers[idx];
                var box = window.document.createElement('div');
                box.className = 'server-entry';

                var name = window.document.createElement('div');
                name.className = 'server-name';
                if (typeof name.textContent === 'string') { name.textContent = entry.name; }
                else { name.innerHTML = entry.name; }
                var addr = window.document.createElement('div');
                addr.className = 'server-addr';
                if (typeof addr.textContent === 'string') { addr.textContent = entry.addr; }
                else { addr.innerHTML = entry.addr; }
                box.appendChild(name);
                box.appendChild(addr);

                var actions = window.document.createElement('div');
                actions.className = 'server-actions';

                function mkBtn(label, cls, fn) {
                    var b = window.document.createElement('div');
                    b.className = 'cc-btn cc-btn-small' + (cls ? ' ' + cls : '');
                    if (typeof b.textContent === 'string') { b.textContent = label; }
                    else { b.innerHTML = label; }
                    on(b, 'click', function (ev) {
                        preventDefault(ev);
                        CCAW.audio.playClick();
                        fn();
                    });
                    return b;
                }

                actions.appendChild(mkBtn(self.str('common.connect'), 'cc-btn-primary', function () {
                    CCAW.game.enter(entry.addr, entry.name);
                }));
                actions.appendChild(mkBtn(self.str('common.edit'), '', function () {
                    self._serverForm(idx);
                }));
                actions.appendChild(mkBtn(self.str('common.delete'), 'cc-btn-danger', function () {
                    self.modal(self.str('servers.title'),
                        self.str('servers.confirmDelete').replace('%s', entry.name), [
                        { label: self.str('common.delete'), primary: true, fn: function () {
                            self.servers.splice(idx, 1);
                            self._saveServers();
                            self._renderServers();
                        } },
                        { label: self.str('common.cancel'), fn: null }
                    ]);
                }));
                box.appendChild(actions);
                holder.appendChild(box);
            })(i);
        }
    };

    /** Formulario inline de añadir (idx === null) o editar (idx). */
    CCAUI.prototype._serverForm = function (idx) {
        var self = this;
        var editing = typeof idx === 'number';
        var holder = $('servers-list');
        if (!holder) { return; }
        while (holder.firstChild) { holder.removeChild(holder.firstChild); }

        var frame = window.document.createElement('div');
        frame.className = 'cc-frame';
        var title = window.document.createElement('div');
        title.className = 'cc-panel-title';
        var t = editing ? this.str('servers.editTitle') : this.str('servers.addTitle');
        if (typeof title.textContent === 'string') { title.textContent = t; }
        else { title.innerHTML = t; }
        frame.appendChild(title);

        function addField(labelText, value) {
            var l = window.document.createElement('div');
            l.className = 'cc-label';
            if (typeof l.textContent === 'string') { l.textContent = labelText; }
            else { l.innerHTML = labelText; }
            var input = window.document.createElement('input');
            input.type = 'text';
            input.className = 'cc-input';
            input.value = value || '';
            frame.appendChild(l);
            frame.appendChild(input);
            return input;
        }
        var nameInput = addField(this.str('servers.name'), editing ? this.servers[idx].name : '');
        var addrInput = addField(this.str('servers.address'), editing ? this.servers[idx].addr : '');

        var actions = window.document.createElement('div');
        actions.style.textAlign = 'center';
        actions.style.marginTop = '12px';
        frame.appendChild(actions);

        function mkBtn(label, primary, fn) {
            var b = window.document.createElement('div');
            b.className = 'cc-btn cc-btn-small' + (primary ? ' cc-btn-primary' : '');
            if (typeof b.textContent === 'string') { b.textContent = label; }
            else { b.innerHTML = label; }
            on(b, 'click', function (ev) {
                preventDefault(ev);
                CCAW.audio.playClick();
                fn();
            });
            actions.appendChild(b);
            return b;
        }

        function validate() {
            var name = self._cleanName(nameInput.value).replace(/^\s+|\s+$/g, '');
            var addr = self._cleanName(addrInput.value).replace(/^\s+|\s+$/g, '');
            if (!name || name.length > 32) { return null; }
            var lower = addr.toLowerCase();
            if (lower.indexOf('wss://') !== 0 && lower.indexOf('ws://') !== 0) { return null; }
            if (addr.length < 8 || addr.length > 200) { return null; }
            var host = addr.substring(lower.indexOf('://') + 3);
            if (host.indexOf('/') > 0) { host = host.substring(0, host.indexOf('/')); }
            if (!host || host.length < 3) { return null; }
            return { name: name, addr: addr };
        }

        mkBtn(this.str('common.save'), true, function () {
            var data = validate();
            if (!data) {
                self.modal(self.str('modal.error'), self.str('servers.invalid'), [
                    { label: self.str('common.accept'), primary: true, fn: null }
                ]);
                return;
            }
            if (editing) {
                self.servers[idx].name = data.name;
                self.servers[idx].addr = data.addr;
            } else {
                self.servers.push({ name: data.name, addr: data.addr, added: String(Date.now()) });
            }
            self._saveServers();
            self._renderServers();
        });

        mkBtn(this.str('common.cancel'), false, function () {
            self._renderServers();
        });

        holder.appendChild(frame);
    };

    /* ================= Orientación horizontal ================= */

    CCAUI.prototype._initOrientation = function () {
        var self = this;
        var guard = $('orientation-guard');
        function check() {
            var portrait = window.innerHeight > window.innerWidth;
            /* Nunca bloquea durante el splash: el aviso se ve tras el menú. */
            if (guard) {
                if (portrait) { guard.className = 'visible'; }
                else { guard.className = ''; }
            }
        }
        on(window, 'resize', check);
        this._orPoll = window.setInterval(check, 800);
        check();
    };

    /* ================= Pantalla completa condicional ================= */

    /* Puente del wrapper de escritorio (window.ccaDesktop, MainActivity
     * JavaFX): el WebView de JavaFX 8 NO implementa la API JS de pantalla
     * completa (requestFullscreen no existe), asi que el boton no hacia
     * nada dentro del wrapper. Cache SOLO positiva: sin puente (navegador,
     * PWA, Android) todo sigue por la API estandar. */
    CCAUI.prototype._desktop = function () {
        if (this._desktopCache) { return this._desktopCache; }
        var b = null;
        try {
            var o = window.ccaDesktop;
            if (o && typeof o.isFullscreen === 'function' &&
                typeof o.setFullscreen === 'function') {
                b = o;
            }
        } catch (e) { b = null; }
        if (b) { this._desktopCache = b; }
        return b;
    };

    CCAUI.prototype._isFullscreen = function () {
        var desk = this._desktop();
        if (desk) {
            try { return !!desk.isFullscreen(); } catch (e) { /* abajo */ }
        }
        var d = window.document;
        if (d.fullscreenElement || d.webkitFullscreenElement ||
            d.mozFullScreenElement || d.msFullscreenElement) { return true; }
        if (d.webkitIsFullScreen === true || d.mozFullScreen === true) { return true; }
        /* WebViews / WebApps SIN API de pantalla completa (el WebView
         * de Android 8+ nunca reporta fullscreenElement porque el
         * WebChromeClient por defecto no implementa onShowCustomView;
         * en Android 4 lo tapa webkitIsFullScreen): si la ventana de la
         * app cubre EXACTAMENTE la pantalla fisica, ya estamos a
         * pantalla completa. El falso positivo en escritorio (ventana
         * maximizada sin barra de tareas) es aceptable: solo oculta el
         * boton redundante, y F11 sigue funcionando. */
        try {
            if (window.screen && typeof window.screen.width === 'number' &&
                typeof window.outerWidth === 'number' && window.outerWidth > 0 &&
                window.outerWidth === window.screen.width &&
                window.outerHeight === window.screen.height) {
                return true;
            }
        } catch (e) { /* screen restringido: seguir sin el boton */ }
        return false;
    };

    CCAUI.prototype._requestFullscreen = function () {
        var desk = this._desktop();
        if (desk) {
            /* Wrapper JavaFX: la ventana del STAGE, no el documento. */
            var want = !this._isFullscreen();
            try { desk.setFullscreen(want); } catch (e) { /* ignorado */ }
            this._updateFullscreenBtn();
            return;
        }
        var el = window.document.documentElement;
        var req = el.requestFullscreen || el.webkitRequestFullscreen ||
                  el.mozRequestFullScreen || el.msRequestFullscreen ||
                  (window.document.body && window.document.body.requestFullscreen);
        try {
            var r = req && req.call(el);
            if (r && typeof r.then === 'function') {
                var self = this;
                r.then(function () {
                    self._tryLockLandscape();
                }, function () { });
            } else {
                this._tryLockLandscape();
            }
        } catch (e) { /* ignorado */ }
        this._updateFullscreenBtn();
    };

    /** Bloqueo horizontal (solo permitido en pantalla completa). */
    CCAUI.prototype._tryLockLandscape = function () {
        try {
            var so = window.screen && (window.screen.orientation ||
                    window.screen.msOrientation || window.screen.mozOrientation);
            if (so && typeof so.lock === 'function') {
                var r = so.lock('landscape');
                if (r && typeof r['catch'] === 'function') { r['catch'](function () { }); }
            }
        } catch (e) { /* ignorado: pantalla completa sigue funcionando */ }
    };

    CCAUI.prototype._updateFullscreenBtn = function () {
        var btn = $('btn-fullscreen');
        if (!btn) { return; }
        if (this._isFullscreen()) {
            btn.className = ''; /* oculto: ya está en pantalla completa */
        } else {
            btn.className = 'fs-visible';
        }
        /* Fila de Configuración > Pantalla y controles. */
        this._syncFsRow();
    };

    CCAUI.prototype._initFullscreen = function () {
        var self = this;
        var btn = $('btn-fullscreen');
        var d = window.document;
        on(btn, 'click', function (ev) {
            preventDefault(ev);
            CCAW.audio.playClick();
            self._requestFullscreen();
        });
        on(d, 'fullscreenchange', function () { self._updateFullscreenBtn(); });
        on(d, 'webkitfullscreenchange', function () { self._updateFullscreenBtn(); });
        on(d, 'mozfullscreenchange', function () { self._updateFullscreenBtn(); });
        on(d, 'MSFullscreenChange', function () { self._updateFullscreenBtn(); });
        /* Sondeo para navegadores sin eventos (PWA/WebApp incluida). */
        this._fsPoll = window.setInterval(function () { self._updateFullscreenBtn(); }, 1000);
        this._updateFullscreenBtn();
    };

    /* ================= Enlaces externos (wrapper) ================= */

    /* En el wrapper de escritorio el WebView no debe seguir un enlace
     * externo: Java detecta la navegacion y aborta, pero hasta ahora
     * "volvia" con una RECARGA de la pagina, perdiendo la partida (el
     * estado del juego vive en el documento). Aqui el clic se
     * intercepta ANTES de que el WebView navegue (fase de captura en
     * document) y se le pide al puente de escritorio que lo abra en el
     * navegador del sistema: la pagina ni se mueve.
     * Sin puente (navegador, PWA, Android) no se intercepta nada y los
     * enlaces funcionan como siempre; con un puente antiguo (sin
     * openExternal) tampoco: que decida el listener de Java. */
    CCAUI.prototype._initExternalLinks = function () {
        var self = this;
        function handleExternal(ev) {
            var b = self._desktop();
            if (!b) { return; }
            if (typeof b.openExternal !== 'function') { return; }
            /* ¿El clic cayo dentro de un <a>? (subir hasta el ancla) */
            var el = ev && (ev.target || ev.srcElement);
            var hops = 0;
            while (el && hops < 8) {
                if (el.nodeName === 'A' || el.nodeName === 'a') { break; }
                el = el.parentNode;
                hops++;
            }
            if (!el || (el.nodeName !== 'A' && el.nodeName !== 'a')) { return; }
            if (typeof el.getAttribute !== 'function') { return; }
            var href = el.getAttribute('href') || '';
            /* Solo absolutos http(s): los relativos (assets/...) y las
             * #anclas son navegacion interna del juego y no se tocan. */
            if (!/^https?:/i.test(href)) { return; }
            /* Enlaces a nuestro propio sitio: navegacion normal. */
            var base = '';
            try {
                base = window.location.protocol + '//' + window.location.host;
            } catch (e1) { base = ''; }
            if (base && href.indexOf(base) === 0) { return; }
            /* Externo: frenar la navegacion del WebView y abrir fuera. */
            preventDefault(ev);
            try { b.openExternal(href); } catch (e2) { /* silencio seguro */ }
        }
        if (window.document.addEventListener) {
            window.document.addEventListener('click', handleExternal, true);
        } else if (window.document.attachEvent) {
            window.document.attachEvent('onclick', handleExternal);
        }
    };

    /* ================= Init ================= */

    CCAUI.prototype.init = function () {
        var self = this;

        /* Cuenta guardada */
        CCAW.store.get('account', function (val) {
            if (val) {
                var parts = val.split('\x01');
                if (parts.length >= 2 && parts[1].length === 64) {
                    self.account.username = parts[0] || '';
                    self.account.token = CCAW.theme.hexToToken(parts[1]);
                }
            }
        });

        /* Música según ajustes. */
        CCAW.audio.enabled = CCAW.theme.settings.music;

        /* Splash + arranque */
        this.show('screen-splash');
        this.playSplash();

        /* Navegación */
        this.bindBtn('btn-menu-play', function () { this.show('screen-play'); });
        this.bindBtn('btn-menu-settings', function () { this._syncSettingsUI(); this.show('screen-settings'); });
        this.bindBtn('btn-menu-account', function () { this._syncAccountUI(); this.show('screen-account'); });

        this.bindBtn('btn-play-back', function () { this.show('screen-menu'); });
        this.bindBtn('btn-settings-back', function () { this.show('screen-menu'); });
        this.bindBtn('btn-account-back', function () { this.show('screen-menu'); });
        this.bindBtn('btn-servers-back', function () { this.show('screen-play'); });
        this.bindBtn('btn-load-cancel', function () { CCAW.game.abort('cancel'); });

        /* Submenú Jugar: 2 opciones (sin texto entre paréntesis). */
        this.bindBtn('btn-play-official', function () {
            var url = CCAW.config.officialServerUrl;
            if (!url) {
                /* CCASS (software de servidor) aún no publicado. */
                this.modal(this.str('play.official'), this.str('official.soon'), [
                    { label: this.str('common.accept'), primary: true, fn: null }
                ]);
                return;
            }
            CCAW.game.enter(url, 'CreadorCraft Adventure');
        });
        this.bindBtn('btn-play-community', function () {
            this._loadServers(function () { self._renderServers(); });
            this.show('screen-servers');
        });

        /* Ajustes / cuenta / servidores */
        this._buildSwatches();
        this._bindSettings();
        this._bindAccount();
        this.bindBtn('btn-servers-add', function () { this._serverForm(null); });
        this._syncSettingsUI();
        this._syncAccountUI();

        /* Juego */
        this.bindBtn('btn-game-exit', function () {
            this.modal(this.str('game.exit'), this.str('game.confirmExit'), [
                { label: this.str('common.yes'), primary: true, fn: function () {
                    CCAW.game.abort('exit');
                } },
                { label: this.str('common.no'), fn: null }
            ]);
        });

        /* Estado del servicio de cuentas en vivo (wakeup con reintentos):
         * solo actualiza texto informativo, nunca bloquea los menús. */
        CCAW.auth.addWakeListener(function () { self._syncRuntimeInfo(); });

        /* Utilidades globales */
        this._initOrientation();
        this._initFullscreen();

        /* Enlaces externos por el puente del wrapper (sin recarga). */
        this._initExternalLinks();

        /* Reajuste responsivo: al girar/redimensionar la ventana. */
        on(window, 'resize', function () { self._relayout(); });
        on(window, 'orientationchange', function () {
            /* Los navegadores tardan un instante en reportar el nuevo
             * tamaño tras girar el dispositivo. */
            window.setTimeout(function () { self._relayout(); }, 250);
        });
        this._relayout();
    };

    CCAW.ui = new CCAUI();
})(this);

/* 11-game.js — Sesión de juego del cliente.
 *
 * Flujo completo al entrar a un servidor:
 *   1. WakeUp a la API (POST 0x00; resultado ignorado).
 *   2. MasterToken guardado -> POST /get-ticket (ticket de 6 bytes, ~10s).
 *   3. Conexión WebSocket (wss:// preferente) -> LoginDatapacket.
 *   4. Etapas de carga: Conectando -> Generando terreno (LevelPacket)
 *      -> Cargando recursos (AssetsPacket) -> ¡Entrando! (DonePacket).
 *   5. Glue con el motor RetroDual2D, cargado BAJO DEMANDA y desacoplado:
 *      si el motor falla, la UI local sigue siendo navegable.
 *
 * Keepalive: Ping cada 15s + watchdog de 120s sin datos (timeout).
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var on = CCAW.compat.on;
    var off = CCAW.compat.off;
    var preventDefault = CCAW.compat.preventDefault;

    function $(id) { return window.document.getElementById(id); }

    function CCAGame() {
        this.engine = null;        /* instancia RetroDual2DEngine (o null) */
        this.engineLoading = false;
        this.engineFailed = false;
        this.inGame = false;
        this.session = null;       /* { addr, name, ws, stage, gotLevel, gotAssets, doneSent } */
        this._pingTimer = null;
        this._stageTimers = [];
        this._engineHandlers = [];
        this._disconnectShown = false;
    }

    CCAGame.prototype.str = function (key) {
        var s = (CCAW.config && CCAW.config.strings) || {};
        return s[key] !== undefined ? s[key] : key;
    };

    /* ================= Etapas de carga ================= */

    CCAGame.prototype._setStage = function (n) {
        if (!this.session) { return; }
        this.session.stage = n;
        var i, el;
        for (i = 1; i <= 4; i++) {
            el = $('load-stage-' + i);
            if (!el) { continue; }
            el.className = 'load-stage' + (i < n ? ' done' : (i === n ? ' active' : ''));
        }
    };

    /* ================= Motor (desacoplado) ================= */

    /** Carga perezosa del motor via <script>. cb(ok:boolean). */
    CCAGame.prototype._ensureEngine = function (cb) {
        var self = this;
        if (this.engineFailed) { if (cb) { cb(false); } return; }
        if (window.RD2D && window.RetroDual2DEngine) {
            if (cb) { cb(true); }
            return;
        }
        if (this.engineLoading) { return; }
        this.engineLoading = true;
        var head = window.document.getElementsByTagName('head')[0] || window.document.body;
        if (!head) { this.engineFailed = true; if (cb) { cb(false); } return; }
        var done = false;
        function finish(ok) {
            if (done) { return; }
            done = true;
            self.engineLoading = false;
            self.engineFailed = !ok;
            if (cb) { cb(ok); }
        }
        var script = window.document.createElement('script');
        script.type = 'text/javascript';
        script.src = (CCAW.config && CCAW.config.engineScript) || 'js/retrodual2d.min.js';
        on(script, 'load', function () {
            finish(!!(window.RD2D && window.RetroDual2DEngine));
        });
        on(script, 'error', function () { finish(false); });
        /* Red de seguridad para navegadores sin evento load/error. */
        window.setTimeout(function () {
            if (done) { return; }
            finish(!!(window.RD2D && window.RetroDual2DEngine));
        }, 8000);
        head.appendChild(script);
    };

    /** Crea el motor y conecta los eventos de red (una sola vez por sesión). */
    CCAGame.prototype._startEngine = function () {
        var self = this;
        var container = $('game-container');
        if (!container) { return false; }
        /* El contenedor debe estar limpio para la instancia actual. */
        while (container.firstChild) { container.removeChild(container.firstChild); }
        try {
            this.engine = new window.RetroDual2DEngine('game-container');
        } catch (e) {
            this.engineFailed = true;
            this.engine = null;
            return false;
        }
        this._bindEngineEvents();
        /* El bucle de ticks + render arranca con start(). */
        this.engine.start();
        return true;
    };

    CCAGame.prototype._bindEngineEvents = function () {
        var self = this;
        var eng = this.engine;
        if (!eng) { return; }
        var proto = CCAW.proto;

        function send(bytes) {
            if (self.session) {
                CCAW.ws.send(bytes);
            }
        }

        /* Movimiento propio: MoveDatapacket con id mundial 0 (jugador). */
        this._engineHandlers.push(eng.on('selfMove', function (x, y) {
            send(proto.encodeMove(0, x, y));
        }));
        /* Interacción (bloque o entidad, con oclusión aplicada por el motor). */
        this._engineHandlers.push(eng.on('interact', function (t) {
            send(proto.encodeInteract(t.clickType, t.x, t.y, t.entityWorldId));
        }));
        /* Chat. */
        this._engineHandlers.push(eng.on('chatSend', function (text) {
            send(proto.encodeChat(text));
        }));
        /* Pausa: enviar y sonido de clic (UI). */
        this._engineHandlers.push(eng.on('pauseChanged', function (paused) {
            send(proto.encodeSetPause(paused));
            CCAW.audio.playClick();
        }));
        /* Respuestas de UI del servidor: clic de UI. */
        this._engineHandlers.push(eng.on('uiResponse', function (resp) {
            send(proto.encodeUIResponse(resp));
        }));
        /* Slot activo de la mano (ushort según ProtocolLib). */
        this._engineHandlers.push(eng.on('requestSetItemHand', function (idx) {
            send(proto.encodeSetItemHand(idx));
        }));
        /* Chat abierto con teclado: clic de UI (wrap desacoplado). */
        var origToggle = eng.toggleChat;
        if (typeof origToggle === 'function') {
            eng.toggleChat = function () {
                CCAW.audio.playClick();
                return origToggle.apply(eng, arguments);
            };
        }
        var origToggleInv = eng.toggleInventory;
        if (typeof origToggleInv === 'function') {
            eng.toggleInventory = function () {
                CCAW.audio.playClick();
                return origToggleInv.apply(eng, arguments);
            };
        }
    };

    /** Entrega un frame del servidor al motor (si existe). */
    CCAGame.prototype._applyToEngine = function (bytes) {
        if (this.engine && typeof this.engine.parseServerPacket === 'function') {
            try {
                this.engine.parseServerPacket(bytes);
            } catch (e) {
                if (CCAW.config && CCAW.config.debug && window.console) {
                    window.console.log('CCA parse error: ' + e);
                }
            }
        }
    };

    /* ================= Sesión ================= */

    CCAGame.prototype.enter = function (addr, name) {
        var self = this;
        if (this.session) { this.abort('busy'); }

        CCAW.audio.stopMenuMusic();
        this.session = {
            addr: addr,
            name: name || addr,
            ws: null,
            stage: 1,
            gotLevel: false,
            gotAssets: false,
            doneSent: false,
            ticket: null,
            /* Rich Presence: ¿es el servidor oficial? (configura el
             * estado 2 frente al 3 en 14-discord.js). */
            isOfficial: !!(CCAW.config && CCAW.config.officialServerUrl &&
                           addr === CCAW.config.officialServerUrl)
        };
        CCAW.ui.show('screen-gameload');
        this._setStage(1);

        /* 1) WakeUp: despertar la API gratuita (ignora resultado). */
        CCAW.auth.wakeup();

        /* 2) ¿Tenemos cuenta? */
        var account = CCAW.ui.account;
        if (!account.token || account.token.length !== 32) {
            this._failWith(this.str('game.loginRequired'), function () {
                CCAW.ui.show('screen-account');
            });
            return;
        }

        /* 3) Ticket de 6 bytes (válido ~10s: conectar justo después). */
        var host = CCAW.auth.hostFromUrl(addr);
        CCAW.auth.getTicket(account.token, host, function (res) {
            if (!self.session) { return; } /* cancelado */
            if (!res.ok || !res.ticket) {
                self._failWith(self.str('game.ticketFail'), function () {
                    CCAW.ui.show('screen-play');
                });
                return;
            }
            self.session.ticket = res.ticket;
            self._connect();
        });
    };

    CCAGame.prototype._connect = function () {
        var self = this;
        var session = this.session;
        if (!session) { return; }

        if (!CCAW.ws.isSupported()) {
            this._failWith(this.str('game.wsUnsupported'), function () {
                CCAW.ui.show('screen-play');
            });
            return;
        }
        if (!CCAW.ws.isBinarySupported()) {
            this._failWith(this.str('game.binUnsupported'), function () {
                CCAW.ui.show('screen-play');
            });
            return;
        }

        var started = CCAW.ws.connect(session.addr, {
            onOpen: function () {
                if (!self.session) { return; }
                /* LoginDatapacket: plataforma DETECTADA (byte oficial de
                 * Protocol-Doc; respaldo 0x12 Web si no se puede
                 * determinar) + idioma estático del build. */
                var lang = (CCAW.config && CCAW.config.lang) || 'en';
                var platform = CCAW.proto.detectPlatform();
                if (CCAW.config && CCAW.config.debug) {
                    var info = CCAW.proto.platformInfo();
                    try {
                        if (window.console && typeof window.console.log === 'function') {
                            window.console.log('[CCA] Login plataforma: ' +
                                info.hex + ' (' + info.name + ')');
                        }
                    } catch (e) { /* consola ausente: ignorado */ }
                }
                CCAW.ws.send(CCAW.proto.encodeLogin(platform, lang, self.session.ticket));
                CCAW.ws.startWatchdog(120000, function () {
                    self._onDisconnected(self.str('game.timeout'), true);
                });
                self._startPingLoop();
            },
            onMessage: function (bytes) {
                self._onServerFrame(bytes);
            },
            onClose: function (reason) {
                self._onDisconnected(reason, false);
            },
            onError: function (msg) {
                if (CCAW.config && CCAW.config.debug && window.console) {
                    window.console.log('CCA ws error: ' + msg);
                }
            }
        });
        if (!started) {
            this._failWith(this.str('game.wsUnsupported'), function () {
                CCAW.ui.show('screen-play');
            });
        }
    };

    CCAGame.prototype._onServerFrame = function (bytes) {
        var session = this.session;
        if (!session) { return; }
        CCAW.ws.notifyActivity();

        var sniff = CCAW.proto.sniffServerPacket(bytes);
        var op = sniff.op;

        /* Ping entrante: se responde inmediatamente (heartbeat bidireccional). */
        if (op === CCAW.proto.OP.PING) {
            CCAW.ws.send(CCAW.proto.encodePing());
            return;
        }

        /* Desconexión con motivo: mensaje limpio y vuelta al submenú. */
        if (op === CCAW.proto.OP.DISCONNECT) {
            var reason = sniff.reason || '';
            this._onDisconnected(reason, false);
            return;
        }

        /* UI abierta por el servidor: clic de UI. */
        if (op === CCAW.proto.OP.UI) {
            CCAW.audio.playClick();
        }

        /* Etapas de carga guiadas por el protocolo real. */
        if (!session.gotLevel && op === CCAW.proto.OP.LEVEL) {
            session.gotLevel = true;
            if (!session.doneSent) { this._setStage(2); }
        }
        if (!session.gotAssets && op === CCAW.proto.OP.ASSETS) {
            session.gotAssets = true;
            if (!session.doneSent) { this._setStage(3); }
        }

        /* Entrega al motor (si ya está listo). */
        if (this.inGame) {
            this._applyToEngine(bytes);
            return;
        }

        /* Buffers previos al arranque del motor (assets/level llegan rápido). */
        if (!session.preBuffer) { session.preBuffer = []; }
        session.preBuffer.push(bytes);

        if (session.gotLevel && session.gotAssets && !session.doneSent) {
            session.doneSent = true;
            this._setStage(4);
            var self = this;
            /* Pequeña tregua para que el motor prepare texturas. */
            this._stageTimers.push(window.setTimeout(function () {
                CCAW.ws.send(CCAW.proto.encodeDone());
                self._revealGame();
            }, 700));
        }
    };

    CCAGame.prototype._revealGame = function () {
        var self = this;
        var session = this.session;
        if (!session) { return; }
        this._ensureEngine(function (ok) {
            if (!session) { return; } /* cancelado mientras cargaba */
            if (!ok) {
                self._failWith(self.str('game.engineMissing'), function () {
                    CCAW.ui.show('screen-play');
                });
                return;
            }
            if (!self._startEngine()) {
                self._failWith(self.str('game.engineMissing'), function () {
                    CCAW.ui.show('screen-play');
                });
                return;
            }
            self.inGame = true;
            CCAW.ui.show('screen-game');
            /* Rich Presence: estado 2 (oficial) o 3 (comunidad) con
             * nombre/direccion; no-op seguro sin puente. */
            if (CCAW.discord) {
                CCAW.discord.setServer(session.isOfficial,
                                        session.name, session.addr);
            }
            /* Reproduce todo lo que llegó antes del arranque. */
            if (session.preBuffer) {
                var i;
                for (i = 0; i < session.preBuffer.length; i++) {
                    self._applyToEngine(session.preBuffer[i]);
                }
                session.preBuffer = null;
            }
        });
    };

    CCAGame.prototype._startPingLoop = function () {
        var self = this;
        this._stopPingLoop();
        this._pingTimer = window.setInterval(function () {
            if (!self.session || !CCAW.ws.isConnected()) {
                self._stopPingLoop();
                return;
            }
            CCAW.ws.send(CCAW.proto.encodePing());
        }, 15000);
    };
    CCAGame.prototype._stopPingLoop = function () {
        if (this._pingTimer) {
            window.clearInterval(this._pingTimer);
            this._pingTimer = null;
        }
    };

    CCAGame.prototype._onDisconnected = function (reason, wasTimeout) {
        if (!this.session) { return; }
        this._cleanupSession();
        var text = this.str('game.disconnected');
        if (reason) { text += '\n' + reason; }
        if (wasTimeout) { text = this.str('game.timeout'); }
        var self = this;
        this._failWith(text, function () {
            CCAW.ui.show('screen-play');
            self._maybeEngineMenu();
        });
    };

    /** Tras salir del juego el menú sigue vivo aunque el motor haya fallado. */
    CCAGame.prototype._maybeEngineMenu = function () { /* reservado para uso futuro */ };

    CCAGame.prototype._cleanupSession = function () {
        this._stopPingLoop();
        var i;
        for (i = 0; i < this._stageTimers.length; i++) {
            window.clearTimeout(this._stageTimers[i]);
        }
        this._stageTimers = [];
        if (this.session) {
            this.session = null;
        }
        this.inGame = false;
    };

    /** Sale con desconexión limpia (aviso al servidor + cierre). */
    CCAGame.prototype.abort = function (why) {
        if (!this.session) { return; }
        try {
            if (CCAW.ws.isConnected()) {
                CCAW.ws.send(CCAW.proto.encodeDisconnect('client-exit'));
            }
        } catch (e) { /* ignorado */ }
        CCAW.ws.close('closed-by-user');
        this._cleanupSession();
        CCAW.audio.startMenuMusic();
        CCAW.ui.show(why === 'exit' ? 'screen-menu' : 'screen-play');
    };

    /** Error de sesión con modal + callback de vuelta. */
    CCAGame.prototype._failWith = function (text, after) {
        var self = this;
        CCAW.ws.close('error');
        this._cleanupSession();
        CCAW.ui.modal(this.str('modal.error'), text, [
            { label: this.str('common.accept'), primary: true, fn: function () {
                if (typeof after === 'function') { after(); }
                CCAW.audio.startMenuMusic();
            } }
        ]);
    };

    CCAW.game = new CCAGame();
})(this);

/* 12-main.js — Arranque del cliente (compatible con DOMContentLoaded
 * de navegadores modernos y onload de navegadores ES3). */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    function boot() {
        if (CCAW._booted) { return; }
        CCAW._booted = true;

        CCAW.store.init(function () {
            /* Los ajustes se aplican con el tema restaurado. */
            CCAW.store.get('settings', function (val) {
                CCAW.theme.init(val);
                CCAW.audio.initUnlock();
                CCAW.ui.init();
                /* Rich Presence de Discord (no-op sin wrapper). */
                if (CCAW.discord && typeof CCAW.discord.init === 'function') {
                    CCAW.discord.init();
                }
            });
        });
    }

    if (typeof window.document !== 'undefined') {
        var dr = window.document.readyState;
        if (dr === 'complete' || dr === 'interactive') {
            window.setTimeout(boot, 0);
        } else if (typeof window.addEventListener === 'function') {
            window.addEventListener('DOMContentLoaded', boot, false);
            window.addEventListener('load', boot, false);
        } else if (typeof window.attachEvent === 'function') {
            window.attachEvent('onload', boot);
        }
    }
})(this);

/* 13-cinematics.js — Cinemáticas de fondo de los menús.
 *
 * Assets: assets/cinematics/{dawn,noon,dusk,night,storm}.png
 * (960x540, generadas a partir de los sprites del juego: personaje,
 * sol, luna, nubes y bloques).
 *
 * Reglas de esta capa:
 *   - Capa COMPARTIDA: #cinematics es hijo directo de #app (antes de
 *     las pantallas) y sigue de fondo en TODOS los menús (principal,
 *     Jugar, Configuración, Cuenta y Servidores de comunidad). Va
 *     SIEMPRE detrás del título (title.png) y de los botones, sin
 *     z-index; las pantallas posteriores se pintan encima
 *     (apilamiento CSS 2.1) y los paneles opacos tapan con su propio
 *     fondo. Nunca opaca el contenido: solo fundidos y movimiento
 *     sutil (zoom lento + desplazamiento suave por transformaciones).
 *   - Rotación cada 2 minutos exactos (120000 ms); sigue rotando
 *     mientras el usuario navega entre los menús (start es idempotente).
 *   - NUNCA se muestra una escena a medias: la siguiente se
 *     precarga en un Image oculto y el cambio solo se ejecuta cuando
 *     está completamente cargada (complete && naturalWidth > 0).
 *   - Si falla la carga de una escena se reintenta con un respaldo
 *     seguro (la siguiente no fallada) SIN romper la escena actual.
 *   - Al salir de los menús (stop: carga de servidor / juego) se
 *     oculta la capa, se limpian TODOS los intervalos y timers y se
 *     invalidan los callbacks en vuelo.
 *
 * Compatibilidad ES3/2009: sin let/const, arrow, class ni Promise;
 * transformaciones con prefijos de proveedor; opacity con filtro IE.
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var on = CCAW.compat.on;
    var off = CCAW.compat.off;

    var ROTATE_MS = 120000;   /* rotación de escena: 2 minutos exactos */
    var RETRY_MS = 15000;     /* reintento cuando nada carga */
    var FADE_MS = 900;        /* fundido cruzado entre escenas completas */
    var FADE_STEP_MS = 60;
    var DRIFT_STEP_MS = 100;  /* paso del zoom/pan sutil */
    var SCENE_W = 960;        /* dimensiones nativas de las escenas */
    var SCENE_H = 540;
    var SCENES = ['dawn', 'noon', 'dusk', 'night', 'storm'];

    function CCACinematics() {
        this.active = false;
        this._started = false;   /* ya eligió el índice inicial */
        this._ready = false;     /* primera escena mostrada completa */
        this._gen = 0;           /* invalida callbacks huérfanos */
        this._idx = 0;
        this._failed = {};       /* escenas cuyo PNG no cargó */
        this._rotTimer = null;
        this._driftTimer = null;
        this._fadeTimer = null;
        this._preload = null;    /* Image oculto en precarga */
        this._container = null;
        this._imgA = null;
        this._imgB = null;
        this._front = null;
        this._t0 = 0;
        this._resizeFn = null;
    }

    /* ================= Utilidades ES3 ================= */

    CCACinematics.prototype._url = function (i) {
        var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
        return base + '/cinematics/' + SCENES[i] + '.png';
    };

    /** ¿Imagen COMPLETAMENTE cargada? (naturalWidth con guarda IE8) */
    CCACinematics.prototype._imgOk = function (img) {
        return !!(img && img.complete &&
            (typeof img.naturalWidth === 'undefined' || img.naturalWidth > 0));
    };

    /** Tamaño de la ventana con cadena de respaldo (patrón de 10-ui.js). */
    CCACinematics.prototype._viewport = function () {
        var d = window.document, w, h;
        if (typeof window.innerWidth === 'number' && window.innerWidth > 0) {
            w = window.innerWidth;
            h = window.innerHeight;
        } else if (d.documentElement && d.documentElement.clientWidth > 0) {
            w = d.documentElement.clientWidth;
            h = d.documentElement.clientHeight;
        } else if (d.body && d.body.clientWidth > 0) {
            w = d.body.clientWidth;
            h = d.body.clientHeight;
        } else {
            w = 800;
            h = 480;
        }
        return { w: w, h: h };
    };

    CCACinematics.prototype._setOpacity = function (el, v) {
        try {
            el.style.opacity = String(v);
            if (typeof el.style.filter === 'string' || el.filters) {
                try { el.style.filter = 'alpha(opacity=' + Math.round(v * 100) + ')'; } catch (e) { }
            }
        } catch (e) { }
    };

    /** Transformación con prefijos de proveedor (patrón de 10-ui.js). */
    CCACinematics.prototype._setTransform = function (el, value) {
        try {
            var s = el.style;
            if (typeof s.webkitTransform === 'string') { s.webkitTransform = value; }
            if (typeof s.MozTransform === 'string') { s.MozTransform = value; }
            if (typeof s.OTransform === 'string') { s.OTransform = value; }
            if (typeof s.msTransform === 'string') { s.msTransform = value; }
            if (typeof s.transform === 'string') { s.transform = value; }
        } catch (e) { }
    };

    CCACinematics.prototype._mkImg = function () {
        var el = window.document.createElement('img');
        el.className = 'cine-img';
        el.alt = '';
        if (typeof el.setAttribute === 'function') {
            el.setAttribute('alt', ''); /* lectores de pantalla: decorativa */
        }
        this._setOpacity(el, 0);
        this.container.appendChild(el);
        return el;
    };

    /* ================= Precarga ================= */

    /** Precarga una escena en un Image OCULTO (nunca en el DOM visible).
     *  ok/err solo se ejecutan si la generación sigue vigente. */
    CCACinematics.prototype._load = function (i, gen, ok, err) {
        var self = this;
        var img = new Image();
        this._preload = img;
        img.onload = function () {
            if (gen !== self._gen) { return; }   /* huérfano: ignorado */
            if (self._imgOk(img)) { ok(img, i); }
            else { err(i); }
        };
        img.onerror = function () {
            if (gen !== self._gen) { return; }
            err(i);
        };
        img.src = this._url(i);
    };

    /** Siguiente índice no fallado desde el actual (respaldo seguro);
     *  -1 si fallaron todas. */
    CCACinematics.prototype._nextIdx = function () {
        var n = SCENES.length, k, j;
        for (k = 1; k <= n; k++) {
            j = (this._idx + k) % n;
            if (!this._failed[SCENES[j]]) { return j; }
        }
        return -1;
    };

    /* ================= Presentación ================= */

    /** Escala de cobertura + 10% de margen para el zoom/pan sutil. */
    CCACinematics.prototype._layoutImg = function (img) {
        var vp = this._viewport();
        var nw = (img && img.naturalWidth > 0) ? img.naturalWidth : SCENE_W;
        var nh = (img && img.naturalHeight > 0) ? img.naturalHeight : SCENE_H;
        var s = Math.max(vp.w / nw, vp.h / nh) * 1.10;
        var w = Math.round(nw * s);
        var h = Math.round(nh * s);
        try {
            img.style.width = w + 'px';
            img.style.height = h + 'px';
            img.style.left = Math.round((vp.w - w) / 2) + 'px';
            img.style.top = Math.round((vp.h - h) / 2) + 'px';
        } catch (e) { }
    };

    CCACinematics.prototype._layout = function () {
        if (this._imgA) { this._layoutImg(this._imgA); }
        if (this._imgB) { this._layoutImg(this._imgB); }
    };

    /** Zoom lento y desplazamiento suave (períodos coprimos:
     *  la deriva nunca se repite en bucle). Máx.: +5.5% zoom, 12px/7px. */
    CCACinematics.prototype._applyDrift = function () {
        if (!this._imgA || !this._imgB) { return; }
        var t = Date.now() - this._t0;
        var z = 1.03 + 0.025 * Math.sin(2 * Math.PI * t / 47000);
        var tx = Math.round(12 * Math.sin(2 * Math.PI * t / 61000));
        var ty = Math.round(7 * Math.cos(2 * Math.PI * t / 79000));
        var v = 'scale(' + z + ') translate(' + tx + 'px, ' + ty + 'px)';
        this._setTransform(this._imgA, v);
        this._setTransform(this._imgB, v);
    };

    /** Fundido cruzado ENTRE escenas ya completas. incomingTop=true:
     *  el entrante está encima y hace fadeIn; false: el saliente está
     *  encima y hace fadeOut revelando al entrante. */
    CCACinematics.prototype._fadeSwap = function (topEl, incomingTop) {
        var self = this;
        if (this._fadeTimer) { window.clearInterval(this._fadeTimer); }
        var under = (topEl === this._imgA) ? this._imgB : this._imgA;
        this._setOpacity(under, 1);
        if (incomingTop) { this._setOpacity(topEl, 0); }
        this._front = incomingTop ? topEl : under;
        var steps = Math.max(6, Math.round(FADE_MS / FADE_STEP_MS));
        var step = 0;
        this._fadeTimer = window.setInterval(function () {
            step++;
            var t = step / steps;
            if (t > 1) { t = 1; }
            if (incomingTop) { self._setOpacity(topEl, t); }
            else { self._setOpacity(topEl, 1 - t); }
            if (t >= 1) {
                window.clearInterval(self._fadeTimer);
                self._fadeTimer = null;
                /* el saliente queda oculto, listo para ser el próximo back */
                self._setOpacity(incomingTop ? under : topEl, 0);
            }
        }, FADE_STEP_MS);
    };

    /** Cambio de escena: SOLO con la imagen ya precargada por completo
     *  (back.src pinta al instante desde la caché del navegador). */
    CCACinematics.prototype._swap = function (preloaded) {
        var front = this._front;
        var back = (front === this._imgA) ? this._imgB : this._imgA;
        back.src = preloaded.src;
        this._layoutImg(back);
        if (!this._ready) {
            /* Primera escena: aparece COMPLETA, sin fundido previo. */
            this._ready = true;
            this._setOpacity(back, 1);
            if (this.container.className.indexOf('cine-ready') < 0) {
                this.container.className += ' cine-ready';
            }
            this._front = back;
            return;
        }
        if (back === this._imgB) {
            this._fadeSwap(this._imgB, true);   /* entrante encima */
        } else {
            this._fadeSwap(this._imgB, false);  /* saliente encima */
        }
    };

    /* ================= Rotación (120000 ms) ================= */

    CCACinematics.prototype._tick = function () {
        var self = this;
        this._rotTimer = null;
        if (!this.active) { return; }
        var gen = this._gen;
        var target = this._nextIdx();
        if (target === -1) {
            /* Todas falladas: reintento limpio más tarde. */
            this._failed = {};
            this._rotTimer = window.setTimeout(function () { self._tick(); }, RETRY_MS);
            return;
        }
        this._load(target, gen, function (img, i) {
            if (!self.active || gen !== self._gen) { return; }
            self._idx = i;
            self._swap(img);
            self._rotTimer = window.setTimeout(function () { self._tick(); }, ROTATE_MS);
        }, function (i) {
            /* Fallo: respaldo seguro (siguiente escena) SIN romper la
             * escena actual, que sigue visible tal cual. */
            if (!self.active || gen !== self._gen) { return; }
            self._failed[SCENES[i]] = true;
            if (self._nextIdx() === -1) {
                self._failed = {};
                self._rotTimer = window.setTimeout(function () { self._tick(); }, RETRY_MS);
            } else {
                self._tick();
            }
        });
    };

    /** Primera escena del menú: se muestra solo cuando está COMPLETA;
     *  si falla, respaldo con la siguiente (todas -> reintento luego). */
    CCACinematics.prototype._loadFirst = function (i, gen) {
        var self = this;
        this._load(i, gen, function (img, idx) {
            if (!self.active || gen !== self._gen) { return; }
            self._idx = idx;
            self._swap(img);
            self._rotTimer = window.setTimeout(function () { self._tick(); }, ROTATE_MS);
        }, function (bad) {
            if (!self.active || gen !== self._gen) { return; }
            self._failed[SCENES[bad]] = true;
            var nxt = self._nextIdx();
            if (nxt !== -1) {
                self._loadFirst(nxt, gen);
            } else {
                self._failed = {};
                self._rotTimer = window.setTimeout(function () { self._tick(); }, RETRY_MS);
            }
        });
    };

    /* ================= Redimensionado ================= */

    CCACinematics.prototype._bindResize = function (bind) {
        var self = this;
        if (bind && !this._resizeFn) {
            this._resizeFn = function () { if (self.active) { self._layout(); } };
            on(window, 'resize', this._resizeFn);
            on(window, 'orientationchange', this._resizeFn);
        } else if (!bind && this._resizeFn) {
            off(window, 'resize', this._resizeFn);
            off(window, 'orientationchange', this._resizeFn);
            this._resizeFn = null;
        }
    };

    /* ================= Ciclo de vida (hook de 10-ui.js) ================= */

    CCACinematics.prototype.start = function () {
        var self = this;
        if (this.active) { return; }
        /* Ajuste de usuario (Configuración > Pantalla y controles). */
        var st = CCAW.theme && CCAW.theme.settings;
        if (st && st.cinematics === false) { return; }
        var c = window.document.getElementById('cinematics');
        if (!c) { return; }   /* plantilla sin cinemáticas: no-op seguro */
        this.container = c;
        this.active = true;
        /* Restaura la visibilidad de la capa (stop() la ocultó al salir
         * de los menús): al quitar el valor inline vuelven a mandar las
         * reglas de #cinematics/#cinematics.cine-ready del CSS, así que
         * la primera visita sigue oculta hasta cargar la escena completa. */
        try { c.style.visibility = ''; } catch (e) { }
        this._gen++;
        var gen = this._gen;
        if (!this._imgA) {
            this._imgA = this._mkImg();
            this._imgB = this._mkImg();
            this._front = this._imgA;
        }
        if (!this._started) {
            /* Índice inicial pseudo-aleatorio y estable por ventana de
             * 2 min: cada visita empieza en otra escena del día. */
            this._started = true;
            this._idx = Math.floor(Date.now() / ROTATE_MS) % SCENES.length;
        }
        this._bindResize(true);
        this._t0 = Date.now();
        this._applyDrift();
        this._driftTimer = window.setInterval(function () { self._applyDrift(); }, DRIFT_STEP_MS);
        /* Si ya había una escena de una visita anterior sigue a la vista
         * (continuidad); la rotación continúa desde donde estaba. */
        this._loadFirst(this._idx, gen);
    };

    /** Al salir del menú principal: limpia TODOS los timers/intervalos,
     *  desbindea resize y deja el estado normalizado (sin callbacks
     *  huérfanos: la generación en vuelo queda invalidada). */
    CCACinematics.prototype.stop = function () {
        if (!this.active) { return; }
        this.active = false;
        this._gen++;
        if (this._rotTimer) { window.clearTimeout(this._rotTimer); this._rotTimer = null; }
        if (this._driftTimer) { window.clearInterval(this._driftTimer); this._driftTimer = null; }
        if (this._fadeTimer) { window.clearInterval(this._fadeTimer); this._fadeTimer = null; }
        this._bindResize(false);
        if (this._preload) {
            this._preload.onload = null;
            this._preload.onerror = null;
            this._preload = null;
        }
        /* Oculta la capa: las pantallas fuera de los menús (carga de
         * servidor, juego) muestran su propio fondo, no la cinemática. */
        if (this.container) {
            try { this.container.style.visibility = 'hidden'; } catch (e) { }
        }
        /* Normaliza el fundido interrumpido (invisible: capa oculta). */
        if (this._front) {
            this._setOpacity(this._front, 1);
            this._setOpacity(this._front === this._imgA ? this._imgB : this._imgA, 0);
        }
    };

    CCAW.cinematics = new CCACinematics();
})(this);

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
