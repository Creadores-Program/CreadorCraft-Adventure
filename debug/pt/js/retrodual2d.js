/*!
 * RetroDual2D Engine v1.1.0
 * Motor 2D para CreadorCraft (Web/JavaScript, ECMAScript 3)
 * (c) 2026 Creadores Program
 * https://github.com/Creadores-Program
 *
 * Arquitectura:
 *   00-polyfills.js    - Compatibilidad ES3 (rAF, Date.now, isArray, forEach/map con fallback, Uint8Array de lectura)
 *   01-utils.js        - Matemática de wrap-X, AABB, clamp, strings
 *   02-binary.js       - Lector/Escritor binario Big-Endian alineado al protocolo CreadorCraft 2D
 *   03-config.js       - Constantes del protocolo (opcodes, AssetType, plataformas, clima, click)
 *   03-types.js        - Tipos base: Point, Size, Rect, Color, AssetDef
 *   04-eventemitter.js - EventEmitter minimalista (prototype-based)
 *   05-textures.js     - Gestión de texturas: color primario + caché por proximidad con TTL 60s
 *     06-audio.js      - Audio 3D posicional (PannerNode/StereoPanner/<audio> fallback)
 *   07-world.js        - Mundo 2D: indexado y + (x * maxY), wrap-X, líquidos/void, luz por columna
 *   08-collision.js    - Colisiones RGBA (bounding box de entidades y fila superior alfa>=200 de bloques)
 *   09-physics.js      - Física del jugador local: gravedad, salto estilo Mario, vuelo
 *   10-camera.js       - Cámara 2D con wrap-X continuo (sin cortes)
 *   11-entities.js     - Entidades y jugador (atlas 64x64: normal/caminar/salto/
 *                        salto-caminar, respiración, ítem rotando, auto-animación)
 *   12-input.js        - Input multi-dispositivo: teclado, touch, gamepad
 *   13-renderer.js     - Renderer canvas 2D con triple render wrap-X
 *   14-hud.js          - HUD: vida, rubíes, chat, pausa, hotbar 1 slot + inventario 25 slots
 *   15-interact.js     - Interacción con rango 4 bloques y raycast de oclusión
 *   16-uiframe.js      - UI modulares del protocolo: ModalUI, SimpleUI, CustomUI
 *   17-engine.js       - Núcleo orquestador + API pública
 */
/* ============================================================
 * 00-polyfills.js — Compatibilidad ES3 / navegadores 2009+
 * requestAnimationFrame -> setTimeout, Date.now, Array extras,
 * addEventListener/cancelAnimationFrame seguros, Uint8Array lectura.
 * ============================================================ */
var RD2D = this.RD2D = this.RD2D || {};

/* --- requestAnimationFrame con fallback a setTimeout --- */
RD2D.rAF = (function () {
    var w = typeof window !== 'undefined' ? window : this;
    var fn = w.requestAnimationFrame || w.webkitRequestAnimationFrame ||
             w.mozRequestAnimationFrame || w.oRequestAnimationFrame ||
             w.msRequestAnimationFrame;
    if (fn) {
        return function (cb) { return fn.call(w, cb); };
    }
    return function (cb) { return setTimeout(function () { cb(new Date().getTime()); }, 16); };
})();

/* --- cancelAnimationFrame con fallback (incluye *CancelRequestAnimationFrame,
       variantes prefijadas de Firefox/Opera/IE) --- */
RD2D.cAF = (function () {
    var w = typeof window !== 'undefined' ? window : this;
    var fn = w.cancelAnimationFrame || w.cancelRequestAnimationFrame ||
             w.webkitCancelAnimationFrame || w.webkitCancelRequestAnimationFrame ||
             w.mozCancelAnimationFrame || w.mozCancelRequestAnimationFrame ||
             w.oCancelAnimationFrame || w.oCancelRequestAnimationFrame ||
             w.msCancelAnimationFrame || w.msCancelRequestAnimationFrame ||
             w.clearTimeout;
    return function (id) { return fn.call(w, id); };
})();

/* --- Vendor prefix JS de transformaciones CSS (para aceleración por GPU
       en navegadores antiguos): style.*Transform = 'translateZ(0)' --- */
RD2D.cssTransform = (function () {
    var w = typeof window !== 'undefined' ? window : this;
    var d = w.document, s = d && d.documentElement && d.documentElement.style;
    if (!s) { return 'transform'; }
    if (typeof s.transform !== 'undefined') { return 'transform'; }
    if (typeof s.webkitTransform !== 'undefined') { return 'webkitTransform'; }
    if (typeof s.MozTransform !== 'undefined') { return 'MozTransform'; }
    if (typeof s.msTransform !== 'undefined') { return 'msTransform'; }
    if (typeof s.OTransform !== 'undefined') { return 'OTransform'; }
    return 'transform';
})();
RD2D.applyGpuHint = function (el) {
    /* Hace el elemento promoted a capa GPU en navegadores que lo soporten */
    if (el && el.style) { try { el.style[RD2D.cssTransform] = 'translateZ(0)'; } catch (ex) {} }
    return el;
};

/* --- getContext 2D con variante no estándar 'experimental-2d'
       (motores WebKit/Opera muy antiguos) --- */
RD2D.get2D = function (canvas) {
    if (!canvas || !canvas.getContext) { return null; }
    var ctx = canvas.getContext('2d');
    if (!ctx) {
        try { ctx = canvas.getContext('experimental-2d'); } catch (e2) { ctx = null; }
    }
    return ctx || null;
};

/* --- imageSmoothingEnabled con todos los prefijos (y degradación silenciosa
       en IE8-, que no soporta canvas ni suavizado) --- */
RD2D.setImageSmoothing = function (ctx, on) {
    if (!ctx) { return; }
    try { ctx.imageSmoothingEnabled = !!on; } catch (e0) {}
    try { ctx.webkitImageSmoothingEnabled = !!on; } catch (e1) {}
    try { ctx.mozImageSmoothingEnabled = !!on; } catch (e2) {}
    try { ctx.msImageSmoothingEnabled = !!on; } catch (e3) {}
    try { ctx.oImageSmoothingEnabled = !!on; } catch (e4) {}
};

/* --- Date.now (IE8-, navegadores antiguos) --- */
if (typeof Date.now !== 'function') {
    Date.now = function () { return new Date().getTime(); };
}

/* --- Array.isArray (ES5) --- */
RD2D.isArray = function (o) {
    if (typeof Array.isArray === 'function') { return Array.isArray(o); }
    return Object.prototype.toString.call(o) === '[object Array]';
};

/* --- forEach / indexOf / map con fallback nativo --- */
if (typeof Array.prototype.forEach !== 'function') {
    Array.prototype.forEach = function (fn, thisArg) {
        var i, n = this.length;
        for (i = 0; i < n; i++) {
            if (i in this) { fn.call(thisArg, this[i], i, this); }
        }
    };
}
if (typeof Array.prototype.indexOf !== 'function') {
    Array.prototype.indexOf = function (v, from) {
        var i, n = this.length;
        from = from || 0;
        for (i = from < 0 ? Math.max(0, n + from) : from; i < n; i++) {
            if (i in this && this[i] === v) { return i; }
        }
        return -1;
    };
}
if (typeof Array.prototype.map !== 'function') (function () {
    Array.prototype.map = function (fn, thisArg) {
        var res = [], i, n = this.length;
        for (i = 0; i < n; i++) {
            if (i in this) { res[i] = fn.call(thisArg, this[i], i, this); }
        }
        return res;
    };
})();

/* --- Escuchar eventos con degradación (addEventListener -> attachEvent IE
       -> asignación on+type como último recurso) --- */
RD2D.onEvent = function (target, type, handler, useCapture) {
    if (target.addEventListener) {
        target.addEventListener(type, handler, useCapture || false);
    } else if (target.attachEvent) {
        target.attachEvent('on' + type, handler);
    } else {
        target['on' + type] = handler;
    }
};
RD2D.offEvent = function (target, type, handler, useCapture) {
    if (target.removeEventListener) {
        target.removeEventListener(type, handler, useCapture || false);
    } else if (target.detachEvent) {
        target.detachEvent('on' + type, handler);
    } else {
        target['on' + type] = null;
    }
};

/* --- Prevenir comportamiento por defecto cross-browser --- */
RD2D.preventDefault = function (e) {
    if (e && e.preventDefault) { e.preventDefault(); }
    else if (e && typeof e.returnValue !== 'undefined') { e.returnValue = false; }
    if (e && e.stopPropagation) { e.stopPropagation(); }
    else if (e && typeof e.cancelBubble !== 'undefined') { e.cancelBubble = true; }
};

/* --- Compatibilidad de target de evento --- */
RD2D.eventTarget = function (e) {
    return (e && (e.target || e.srcElement)) || document;
};

/* --- Pointer normalizado (mouse + touch) --- */
RD2D.eventPos = function (e) {
    var t = e && (e.touches && e.touches[0]) || e || {};
    return { x: t.clientX || 0, y: t.clientY || 0 };
};

/* --- Uint8Array de lectura segura (IE9-, navegadores sin typed arrays) --- */
RD2D.u8 = function (arrLike) {
    if (typeof Uint8Array === 'function') {
        return new Uint8Array(arrLike);
    }
    var a = [], i, n = arrLike.length;
    for (i = 0; i < n; i++) { a[i] = arrLike[i] & 0xFF; }
    return a;
};

/* --- String.trim (IE9-) --- */
if (typeof String.prototype.trim !== 'function') {
    String.prototype.trim = function () {
        return this.replace(/^\s+|\s+$/g, '');
    };
}
/* ============================================================
 * 01-utils.js — Matemática wrap-X, AABB, helpers
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util = {};

    /* --- Resto de división que funciona también con negativos --- */
    U.mod = function (a, n) {
        return ((a % n) + n) % n;
    };

    /* --- Distancia mínima en X con mundo cíclico (wrap-around) --- */
    U.deltaWrapX = function (from, to, maxX) {
        var d = U.mod(to - from, maxX);
        if (d > maxX / 2) { d -= maxX; }
        return d;
    };

    /* --- Distancia euclídea entre dos puntos respetando wrap en X --- */
    U.distWrapX = function (x1, y1, x2, y2, maxX) {
        var dx = U.deltaWrapX(x1, x2, maxX);
        return Math.sqrt(dx * dx + (y2 - y1) * (y2 - y1));
    };

    U.clamp = function (v, lo, hi) {
        return v < lo ? lo : (v > hi ? hi : v);
    };

    U.lerp = function (a, b, t) {
        return a + (b - a) * t;
    };

    /* --- AABB estándar --- */
    U.aabb = function (x1, y1, w1, h1, x2, y2, w2, h2) {
        return x1 < x2 + w2 && x1 + w1 > x2 && y1 < y2 + h2 && y1 + h1 > y2;
    };

    /* --- AABB con distancia X mínima por wrap-around --- */
    U.aabbWrapX = function (x1, y1, w1, h1, x2, y2, w2, h2, maxX) {
        if (U.aabb(x1, y1, w1, h1, x2, y2, w2, h2)) { return true; }
        var d = U.deltaWrapX(x1, x2, maxX);
        return U.aabb(x1 + d, y1, w1, h1, x2, y2, w2, h2);
    };

    U.rectsOverlap = U.aabb;

    /* --- Formato de hora del ambiente: ticks (0-24000) -> "HH:MM" --- */
    U.ticksToClock = function (ticks) {
        var t = U.mod(Math.round(ticks), 24000);
        /* 24000 ticks = 24h; 1000 ticks = 1h */
        var h = Math.floor(t / 1000);
        var m = Math.floor((t % 1000) / 1000 * 60);
        function p(n) { return n < 10 ? '0' + n : '' + n; }
        return p(h) + ':' + p(m);
    };

    /* --- Padding numérico --- */
    U.pad2 = function (n) { return n < 10 ? '0' + n : '' + n; };

    /* --- Copia superficial segura de objeto plano --- */
    U.copy = function (o) {
        var c = {}, k;
        if (!o) { return c; }
        for (k in o) { if (o.hasOwnProperty(k)) { c[k] = o[k]; } }
        return c;
    };

    /* --- Determinar idioma del navegador (ISO-639-1 lowercase) --- */
    U.browserLang = function () {
        var l = (typeof navigator !== 'undefined' && (navigator.language || navigator.userLanguage)) || 'en';
        l = ('' + l).toLowerCase();
        return l.substring(0, 2);
    };

    /* --- Escape HTML mínimo para chat/UI --- */
    U.escapeHTML = function (s) {
        return ('' + (s === null || typeof s === 'undefined' ? '' : s))
            .replace(/&/g, '&amp;').replace(/</g, '&lt;')
            .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    };

    /* --- Detección táctil (aproximada, con degradación) --- */
    U.isTouchDevice = function () {
        if (typeof document === 'undefined') { return false; }
        var d = document;
        if ('ontouchstart' in d) { return true; }
        if (d.documentElement && 'ontouchstart' in d.documentElement) { return true; }
        try { return typeof window.ontouchstart !== 'undefined'; } catch (ex) { return false; }
    };

    /* --- Hex de color a RGB {r,g,b} --- */
    U.hexToRgb = function (hex) {
        var h = ('' + hex).replace('#', '');
        if (h.length === 3) {
            h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
        }
        var n = parseInt(h, 16);
        if (isNaN(n)) { return { r: 0, g: 0, b: 0 }; }
        return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
    };

    U.rgbToCss = function (r, g, b) {
        function h2(n) {
            var s = (n & 255).toString(16);
            return s.length < 2 ? '0' + s : s;
        }
        return '#' + h2(r) + h2(g) + h2(b);
    };

    /* --- Distancia de audio: ganancia por distancia (rolloff suave) --- */
    U.distGain = function (distBlocks) {
        if (distBlocks <= 0) { return 1; }
        /* Atenuación ~1/d con suelo de -60dB, clamp 0..1 */
        var g = 1 / (1 + distBlocks * 0.25);
        return g < 0.015 ? 0 : g;
    };

    /* --- Pan estéreo por delta X (-1..1) --- */
    U.panFromDeltaX = function (dxBlocks) {
        var p = dxBlocks / 16;
        return p < -1 ? -1 : (p > 1 ? 1 : p);
    };

})(RD2D);
/* ============================================================
 * 02-binary.js — Lector/Escritor binario Big-Endian
 * Alineado 1:1 con el protocolo CreadorCraft 2D:
 *   byte(int8) / ubyte(uint8) / short(int16) / ushort(uint16)
 *   boolean (0x01|0x00) / String (ushort len + bytes UTF-8)
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;

    /* ---------------- Lector ---------------- */
    function BinaryReader(buffer) {
        this._u8 = RD2D.u8(buffer);
        this._v = null;
        this._pos = 0;
        if (typeof DataView === 'function' && buffer && (buffer.byteLength !== undefined || buffer.buffer)) {
            try {
                this._v = new DataView(buffer.byteLength !== undefined ? buffer : buffer.buffer);
            } catch (ex) { this._v = null; }
        }
        this.length = this._u8.length;
    }

    BinaryReader.prototype.rewind = function () { this._pos = 0; return this; };
    BinaryReader.prototype.eof = function () { return this._pos >= this.length; };
    BinaryReader.prototype.remaining = function () { return this.length - this._pos; };

    BinaryReader.prototype.ubyte = function () {
        return this._u8[this._pos++] & 0xFF;
    };

    BinaryReader.prototype.byte = function () {
        var v = this.ubyte();
        return v > 127 ? v - 256 : v;
    };

    BinaryReader.prototype.ushort = function () {
        var hi = this.ubyte(), lo = this.ubyte();
        return (hi << 8) | lo;
    };

    BinaryReader.prototype.short = function () {
        var v = this.ushort();
        return v > 32767 ? v - 65536 : v;
    };

    /* Coordenada escalada: pos*100 (ushort) -> float */
    BinaryReader.prototype.coord = function () {
        return this.ushort() / 100;
    };

    BinaryReader.prototype.boolean = function () {
        return this.ubyte() === 0x01;
    };

    BinaryReader.prototype.string = function () {
        var len = this.ushort();
        var bytes = [], i;
        for (i = 0; i < len; i++) { bytes.push(this.ubyte()); }
        return RD2D.decodeUTF8(bytes);
    };

    BinaryReader.prototype.bytes = function (n) {
        var out = [], i;
        for (i = 0; i < n; i++) { out.push(this.ubyte()); }
        return out;
    };

    /* ushortArray(n): n opcional (si se omite lee primero un ushort de cantidad) */
    BinaryReader.prototype.ushortArray = function (n) {
        var count = typeof n === 'number' ? n : this.ushort(), i, out = [];
        for (i = 0; i < count; i++) { out.push(this.ushort()); }
        return out;
    };

    /* ---------------- Escritor ---------------- */
    function BinaryWriter() {
        this._bytes = [];
    }

    BinaryWriter.prototype.ubyte = function (v) {
        this._bytes.push(v & 0xFF);
        return this;
    };

    BinaryWriter.prototype.byte = function (v) {
        v = v < 0 ? v + 256 : v;
        return this.ubyte(v & 0xFF);
    };

    BinaryWriter.prototype.ushort = function (v) {
        v = Math.round(v) & 0xFFFF;
        return this.ubyte((v >> 8) & 0xFF).ubyte(v & 0xFF);
    };

    BinaryWriter.prototype.short = function (v) {
        return this.ushort(v);
    };

    /* Coordenada escalada: float -> pos*100 (ushort, clamp) */
    BinaryWriter.prototype.coord = function (v) {
        var c = Math.round(v * 100);
        if (c < 0) { c = 0; }
        if (c > 65535) { c = 65535; }
        return this.ushort(c);
    };

    BinaryWriter.prototype.boolean = function (v) {
        return this.ubyte(v ? 0x01 : 0x00);
    };

    BinaryWriter.prototype.string = function (s) {
        var bytes = RD2D.encodeUTF8('' + (s === null || typeof s === 'undefined' ? '' : s));
        this.ushort(bytes.length);
        var i, n = bytes.length;
        for (i = 0; i < n; i++) { this._bytes.push(bytes[i] & 0xFF); }
        return this;
    };

    BinaryWriter.prototype.byteArray = function (arr) {
        var i, n = arr.length;
        for (i = 0; i < n; i++) { this._bytes.push(arr[i] & 0xFF); }
        return this;
    };

    BinaryWriter.prototype.ushortArray = function (arr) {
        var i, n = arr.length;
        for (i = 0; i < n; i++) { this.ushort(arr[i]); }
        return this;
    };

    BinaryWriter.prototype.toBytes = function () {
        return this._bytes.slice(0);
    };

    /* Convierte a ArrayBuffer en navegadores que lo soporten, si no a array plano */
    BinaryWriter.prototype.toArrayBuffer = function () {
        if (typeof ArrayBuffer === 'function' && typeof Uint8Array === 'function') {
            return new Uint8Array(this._bytes).buffer;
        }
        return this.toBytes();
    };

    /* ---------------- UTF-8 (sin TextEncoder/TextDecoder, ES3) ---------------- */
    RD2D.encodeUTF8 = function (str) {
        var out = [], i, n = str.length, c, c2;
        for (i = 0; i < n; i++) {
            c = str.charCodeAt(i);
            if (c < 0x80) {
                out.push(c);
            } else if (c < 0x800) {
                out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
            } else {
                /* Pares sustitutos BMP -> 4 bytes */
                if (c >= 0xD800 && c <= 0xDBFF && i + 1 < n) {
                    c2 = str.charCodeAt(i + 1);
                    if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
                        var cp = ((c - 0xD800) << 10) + (c2 - 0xDC00) + 0x10000;
                        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F),
                                 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
                        i++;
                        continue;
                    }
                }
                out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
            }
        }
        return out;
    };

    RD2D.decodeUTF8 = function (bytes) {
        var out = [], i = 0, n = bytes.length, c, c2, c3, c4, cp;
        while (i < n) {
            c = bytes[i++] & 0xFF;
            if (c < 0x80) {
                out.push(String.fromCharCode(c));
            } else if ((c & 0xE0) === 0xC0) {
                c2 = bytes[i++] & 0xFF;
                out.push(String.fromCharCode(((c & 0x1F) << 6) | (c2 & 0x3F)));
            } else if ((c & 0xF0) === 0xE0) {
                c2 = bytes[i++] & 0xFF; c3 = bytes[i++] & 0xFF;
                out.push(String.fromCharCode(((c & 0x0F) << 12) | ((c2 & 0x3F) << 6) | (c3 & 0x3F)));
            } else if ((c & 0xF8) === 0xF0) {
                c2 = bytes[i++] & 0xFF; c3 = bytes[i++] & 0xFF; c4 = bytes[i++] & 0xFF;
                cp = ((c & 0x07) << 18) | ((c2 & 0x3F) << 12) | ((c3 & 0x3F) << 6) | (c4 & 0x3F);
                cp -= 0x10000;
                out.push(String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF)));
            } else {
                out.push('\uFFFD');
            }
        }
        return out.join('');
    };

    RD2D.BinaryReader = BinaryReader;
    RD2D.BinaryWriter = BinaryWriter;

})(RD2D);
/* ============================================================
 * 03-config.js — Constantes del protocolo CreadorCraft 2D
 * (opcodes 0x01-0x21, AssetType, plataformas, clima, clicks)
 * ============================================================ */
(function (RD2D) {

    var C = RD2D.config = {};

    /* --- Versiones --- */
    C.ENGINE_VERSION   = '1.1.0';
    C.PROTOCOL_VERSION = 0x01;

    /* --- Plataformas (LoginDatapacket) --- */
    C.PLATFORM = {
        UNKNOWN: 0x00, ANDROID: 0x01, LINUX: 0x02, J2ME: 0x03, MAC: 0x04,
        BSD: 0x05, SOLARIS: 0x06, RASPBERRY_PI: 0x07, IOS: 0x08, NINTENDO: 0x09,
        PSP: 0x0A, PS_VITA: 0x0B, SYMBIAN_OS: 0x0C, BLACKBERRY: 0x0D, PALM_OS: 0x0E,
        FIREFOX_OS: 0x0F, XBOX: 0x10, PLAYSTATION: 0x11, WEB: 0x12,
        WINDOWS_PHONE: 0x13, WINDOWS: 0x14, JAVA: 0x15, KAIOS: 0x16, WEBOS: 0x17,
        TITEN_OS: 0x18, CHROME_OS: 0x19, FIRE_OS: 0x1A
    };

    /* --- OpCodes de DataPackets --- */
    C.OP = {
        LOGIN: 0x01, PING: 0x02, DISCONNECT: 0x03, ASSETS: 0x04, LEVEL: 0x05,
        SET_AMBIENT: 0x06, SET_BG_COLOR: 0x07, SET_BG_ASSET: 0x08, SET_TIME: 0x09,
        SET_WEATHER: 0x0A, SET_LIQUID_BLOCKS: 0x0B, SET_VOID_BLOCKS: 0x0C,
        SET_INVENTORY: 0x0D, SET_PLAYER_ENTITY: 0x0E, SPAWN_ENTITY: 0x0F,
        SET_SPAWN: 0x10, DONE: 0x11, SET_RUBIES: 0x12, SET_XP: 0x13,
        REMOVE_ENTITY: 0x14, BULK_BLOCK_UPDATE: 0x15, BLOCK_UPDATE: 0x16,
        SET_ITEM_HAND: 0x16, SET_ITEM_BY_INDEX: 0x17, INTERACT: 0x18,
        SET_SPEED: 0x19, SET_HEALTH: 0x1A, SET_GRAVITY: 0x1C, SET_PAUSE: 0x1C,
        CHAT: 0x1D, MOVE: 0x1E, UI: 0x1F, PLAY_SOUND: 0x20, STOP_SOUND: 0x21
    };
    /* Nota: el protocolo define 0x16 para BlockUpdate y SetItemHand y 0x1C para
       SetPause y (doc README) SetGravity=0x1B / SetPause=0x1C. Mantenemos ambos
       mapeos; el despachador de red usa el contexto de dirección para 0x16/0x1C. */

    C.OP.SET_GRAVITY = 0x1B;

    /* --- AssetType (AssetsDatapacket) --- */
    C.ASSET_TYPE = {
        BLOCK: 0x01, ENTITY: 0x02, AUDIO: 0x03, ITEM: 0x04, SUN: 0x05,
        MOON: 0x06, CLICK_SOUND: 0x07, DAY_CLOUD: 0x08, NIGHT_CLOUD: 0x09,
        RAIN_CLOUD: 0x10, BACKGROUND: 0x11, RUBY: 0x12
    };

    /* --- Clima (SetWeather) --- */
    C.WEATHER = { CLEAR: 0x01, RAIN: 0x02, SNOW: 0x03 };

    /* --- Tipo de click (InteractDatapacket) --- */
    C.CLICK = { SHORT: 0x01, LONG: 0x02 };

    /* --- UI (UIDatapacket) --- */
    C.UI_TYPE = { MODAL: 0x01, SIMPLE: 0x02, CUSTOM: 0x03 };
    C.UI_ELEMENT = { BUTTON: 0x01, TEXT: 0x02, IMAGE: 0x03, CHECK: 0x04, INPUT: 0x05 };
    C.UI_RESPONSE = { MODAL: 0x01, SIMPLE: 0x02, CUSTOM: 0x03 };

    /* --- Mundo --- */
    C.WORLD = {
        MAX_Y: 100,             /* altura fija en bloques */
        MIN_MAX_X: 50,          /* mínimo 50 bloques de ancho */
        MAX_MAX_X: 500,         /* máximo 500 bloques de ancho */
        TICKS_PER_DAY: 24000,
        INVENTORY_SIZE: 25,
        DEFAULT_SPEED: 0.20,    /* bloques/tick */
        DEFAULT_GRAVITY: true
    };

    /* --- Motor --- */
    C.ENGINE = {
        TICK_MS: 50,            /* 20 ticks/s como Minecraft */
        TEXTURE_TTL_MS: 60000,  /* 60s de gracia tras salir del radio de caché */
        PRELOAD_SCREENS: 1,     /* ±1 pantalla de precarga de texturas */
        INTERACT_RANGE: 4,      /* rango de interacción en bloques */
        TEXTURE_ALPHA_SOLID: 200, /* alfa mínimo de la fila superior del bloque */
        BLOCK_PX: 16,           /* tamaño de textura de bloque/ítem/sol/luna/rubí */
        CLOUD_PX: 32,           /* tamaño de nubes */
        ENTITY_ATLAS_PX: 64,    /* atlas de entidades 64x64 */
        ENTITY_QUAD_PX: 32,     /* cuadrante 32x32 */
        ENTITY_RENDER_PX: 32,   /* tamaño de render de entidad (1 cuadrante) */
        AUDIO_MAX_DIST: 48,     /* distancia máx. de audio en bloques (~3 pantallas) */

        /* --- Animación de entidades (v1.1.0) --- */
        WALK_FRAME_MS: 125,     /* ciclo de caminar: 2 frames (Q1<->Q2) a 8 fps */
        BREATHE_PERIOD_MS: 2400, /* ciclo de respiración en reposo */
        BREATHE_AMPLITUDE_PX: 2, /* bajada máx. al respirar (px, muy poco) */
        ITEM_ROT_SPEED: 6.2832, /* rad/s de rotación del ítem al interactuar (2π) */
        AIR_EPSILON: 0.5,       /* bloques sobre la línea base para sprite de salto */
        TP_BLOCKS: 16,          /* desplazamiento mayor a esto en 1 Move = teleport */
        MOVE_TIMEOUT_MS: 300,   /* sin Moves: la entidad deja de caminar */
        AIR_STABLE_MS: 450      /* sin cambio de Y en el aire: re-basar (aterrizó) */
    };

    /* --- Login corto ISO-639-1 -> short big-endian (ej. 'es' -> 0x6573) --- */
    C.langToShort = function (lang2) {
        var a = lang2.charCodeAt(0) || 0x65, b = lang2.charCodeAt(1) || 0x6E;
        return ((a & 0xFF) << 8) | (b & 0xFF);
    };

    C.shortToLang = function (s) {
        return String.fromCharCode((s >> 8) & 0xFF, s & 0xFF).toLowerCase();
    };

    /* --- URL de assets según AssetsDatapacket --- */
    C.assetUrl = function (baseUrl, type, id) {
        /* urlBase sin protocolo -> siempre https:// */
        var base = ('' + baseUrl).replace(/^https?:\/\//, '').replace(/\/+$/, '');
        switch (type) {
        case C.ASSET_TYPE.BLOCK:      return 'https://' + base + '/b/' + id + '.png';
        case C.ASSET_TYPE.ENTITY:     return 'https://' + base + '/e/' + id + '.png';
        case C.ASSET_TYPE.AUDIO:      return 'https://' + base + '/a/' + id + '.ogg';
        case C.ASSET_TYPE.ITEM:       return 'https://' + base + '/i/' + id + '.png';
        case C.ASSET_TYPE.BACKGROUND: return 'https://' + base + '/f/' + id + '.png';
        case C.ASSET_TYPE.SUN:        return 'https://' + base + '/sun.png';
        case C.ASSET_TYPE.MOON:       return 'https://' + base + '/moon.png';
        case C.ASSET_TYPE.CLICK_SOUND:return 'https://' + base + '/click.ogg';
        case C.ASSET_TYPE.DAY_CLOUD:  return 'https://' + base + '/daycloud.png';
        case C.ASSET_TYPE.NIGHT_CLOUD:return 'https://' + base + '/nightcloud.png';
        case C.ASSET_TYPE.RAIN_CLOUD: return 'https://' + base + '/raincloud.png';
        case C.ASSET_TYPE.RUBY:       return 'https://' + base + '/ruby.png';
        default: return 'https://' + base + '/b/' + id + '.png';
        }
    };

    /* Formato de audio alternativo (J2ME/retro): .wav PCM 8kHz 8-bit mono */
    C.assetUrlAudioWav = function (baseUrl, id) {
        var base = ('' + baseUrl).replace(/^https?:\/\//, '').replace(/\/+$/, '');
        return 'https://' + base + '/a/' + id + '.wav';
    };

})(RD2D);
/* ============================================================
 * 03-types.js — Tipos base: Point, Size, Rect, Color, AssetDef
 * ============================================================ */
(function (RD2D) {

    /* --------- Point --------- */
    function Point(x, y) { this.x = x || 0; this.y = y || 0; }
    Point.prototype.set = function (x, y) { this.x = x; this.y = y; return this; };
    Point.prototype.clone = function () { return new Point(this.x, this.y); };
    RD2D.Point = Point;

    /* --------- Size --------- */
    function Size(w, h) { this.w = w || 0; this.h = h || 0; }
    Size.prototype.set = function (w, h) { this.w = w; this.h = h; return this; };
    RD2D.Size = Size;

    /* --------- Rect --------- */
    function Rect(x, y, w, h) { this.x = x || 0; this.y = y || 0; this.w = w || 0; this.h = h || 0; }
    Rect.prototype.set = function (x, y, w, h) { this.x = x; this.y = y; this.w = w; this.h = h; return this; };
    Rect.prototype.contains = function (px, py) {
        return px >= this.x && px <= this.x + this.w && py >= this.y && py <= this.y + this.h;
    };
    Rect.prototype.intersects = function (r) {
        return RD2D.util.aabb(this.x, this.y, this.w, this.h, r.x, r.y, r.w, r.h);
    };
    RD2D.Rect = Rect;

    /* --------- Color --------- */
    function Color(r, g, b, a) {
        this.r = r || 0; this.g = g || 0; this.b = b || 0; this.a = (typeof a === 'number') ? a : 255;
    }
    Color.prototype.css = function () {
        function h2(n) { var s = (n & 255).toString(16); return s.length < 2 ? '0' + s : s; }
        return '#' + h2(this.r) + h2(this.g) + h2(this.b);
    };
    Color.prototype.rgba = function () {
        return 'rgba(' + (this.r & 255) + ',' + (this.g & 255) + ',' + (this.b & 255) + ',' + (this.a / 255) + ')';
    };
    Color.prototype.clone = function () { return new Color(this.r, this.g, this.b, this.a); };
    RD2D.Color = Color;

    /* --------- AssetDef (de AssetsDatapacket) ---------
     * { id: ushort, version: ubyte, type: AssetType }
     * ----------------------------------------------- */
    function AssetDef(id, version, type) {
        this.id = id;
        this.version = version;
        this.type = type;
    }
    AssetDef.prototype.key = function () { return this.type + ':' + this.id; };
    RD2D.AssetDef = AssetDef;

})(RD2D);
/* ============================================================
 * 04-eventemitter.js — EventEmitter minimalista (prototype-based)
 * ============================================================ */
(function (RD2D) {

    function EventEmitter() {
        this._listeners = {};
    }

    EventEmitter.prototype.on = function (name, fn) {
        if (!this._listeners[name]) { this._listeners[name] = []; }
        this._listeners[name].push(fn);
        return this;
    };

    /* Alias compatibles */
    EventEmitter.prototype.addListener = EventEmitter.prototype.on;
    EventEmitter.prototype.bind = EventEmitter.prototype.on;

    EventEmitter.prototype.off = function (name, fn) {
        var arr = this._listeners[name], i;
        if (!arr) { return this; }
        for (i = arr.length - 1; i >= 0; i--) {
            if (arr[i] === fn) { arr.splice(i, 1); }
        }
        return this;
    };

    EventEmitter.prototype.removeListener = EventEmitter.prototype.off;

    EventEmitter.prototype.once = function (name, fn) {
        var self = this;
        function wrap() {
            self.off(name, wrap);
            fn.apply(self, arguments);
        }
        return this.on(name, wrap);
    };

    EventEmitter.prototype.emit = function (name) {
        var arr = this._listeners[name], i, n, args, ok = false;
        if (!arr || arr.length === 0) { return ok; }
        args = [];
        for (i = 1, n = arguments.length; i < n; i++) { args.push(arguments[i]); }
        /* Copia: un listener puede deregistrarse durante el emit */
        arr = arr.slice(0);
        for (i = 0, n = arr.length; i < n; i++) {
            if (typeof arr[i] === 'function') {
                arr[i].apply(this, args);
                ok = true;
            }
        }
        return ok;
    };

    RD2D.EventEmitter = EventEmitter;

})(RD2D);
/* ============================================================
 * 05-textures.js — Texturas: color primario + caché por
 * proximidad (±1 pantalla) con TTL de 60s.
 *
 * Flujo por textura (clave type:id):
 *   1. registro del asset (id, version, type, url)
 *   2. petición de carga (async) -> al completarse: extracción
 *      del COLOR PRIMARIO (histograma ponderado por alfa) y
 *      bounding-box de píxeles visibles (para colisión RGBA)
 *   3. si un bloque se dibuja antes de que cargue -> se pinta
 *      con su color primario (rectángulo) hasta que la textura
 *      real esté disponible.
 * Caché por proximidad:
 *   - La TexturaStore mantiene "hot" (en radio de ±1 pantalla
 *     del jugador) y "cooling" (salió del radio, TTL 60s).
 *   - Si vuelve a entrar en el radio antes de expirar el TTL,
 *     se reutiliza sin descargar de nuevo.
 *   - Al expirar el TTL se libera la referencia a la imagen.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* ---------------- Extracción de datos de una imagen ---------------- */
    /* Devuelve { primary: {r,g,b}, bbox: {x,y,w,h}, topRowSolid: bool, canvas: ... } */
    RD2D.analyzeImage = function (img, opt) {
        var opts = opt || {};
        var w = img.width, h = img.height;
        var data = null;
        try {
            var cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            var ctx = RD2D.get2D(cv);
            if (ctx) {
                RD2D.setImageSmoothing(ctx, false); /* análisis píxel-exacto */
                ctx.drawImage(img, 0, 0);
                data = ctx.getImageData(0, 0, w, h).data;
                if (opts.keepCanvas) { opts.outCanvas = cv; }
            }
        } catch (ex) { data = null; /* tainted canvas o sin 2d ctx */ }

        var result = {
            primary: null,
            bbox: { x: 0, y: 0, w: w, h: h },
            topRowSolid: false,
            width: w,
            height: h
        };
        if (!data) { return result; }

        /* --- Histograma ponderado por alfa para color primario --- */
        var buckets = {}, maxCount = 0, maxKey = null;
        var i, x, y, r, g, b, a, key;
        var minX = w, minY = h, maxX = -1, maxY = -1;

        for (y = 0; y < h; y++) {
            for (x = 0; x < w; x++) {
                i = (y * w + x) * 4;
                a = data[i + 3];
                if (a < 16) { continue; } /* transparente */
                r = data[i]; g = data[i + 1]; b = data[i + 2];
                /* Cuantización 4x4x4 para agrupar tonos parecidos */
                key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
                if (buckets[key]) { buckets[key] += a / 255; }
                else { buckets[key] = a / 255; }
                if (buckets[key] > maxCount) {
                    maxCount = buckets[key];
                    maxKey = key;
                }
                if (x < minX) { minX = x; }
                if (y < minY) { minY = y; }
                if (x > maxX) { maxX = x; }
                if (y > maxY) { maxY = y; }
            }
        }

        if (maxKey !== null) {
            /* Promedio fino de los píxeles del bucket ganador */
            var sr = 0, sg = 0, sb = 0, cnt = 0;
            for (y = 0; y < h; y++) {
                for (x = 0; x < w; x++) {
                    i = (y * w + x) * 4;
                    a = data[i + 3];
                    if (a < 16) { continue; }
                    r = data[i]; g = data[i + 1]; b = data[i + 2];
                    if ((((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)) === maxKey) {
                        sr += r; sg += g; sb += b; cnt++;
                    }
                }
            }
            if (cnt > 0) {
                result.primary = { r: Math.round(sr / cnt), g: Math.round(sg / cnt), b: Math.round(sb / cnt) };
            }
        }
        if (maxX >= minX) {
            result.bbox = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
        } else {
            result.bbox = { x: 0, y: 0, w: 0, h: 0 };
        }

        /* --- Fila superior: solidez anti micro-saltos --- */
        if (opts.checkTopRow) {
            var minAlpha = (typeof opts.minAlpha === 'number') ? opts.minAlpha : C.ENGINE.TEXTURE_ALPHA_SOLID;
            var solidCount = 0, totalCount = 0;
            /* BoundingBox top row (la "primera hilera superior" visible del bloque) */
            var rowY = result.bbox.y;
            for (x = result.bbox.x; x < result.bbox.x + result.bbox.w; x++) {
                i = (rowY * w + x) * 4;
                totalCount++;
                if (data[i + 3] >= minAlpha) { solidCount++; }
            }
            result.topRowSolid = totalCount > 0 && solidCount === totalCount;
        }
        return result;
    };

    /* ---------------- Textura individual ---------------- */
    function Texture(key, url, version, type, id) {
        this.key = key;
        this.url = url;
        this.version = version || 1;
        this.type = type;
        this.id = id;
        this.img = null;          /* HTMLImageElement cargado */
        this.ready = false;
        this.failed = false;
        this.loading = false;
        this.primary = null;      /* {r,g,b} color primario */
        this.bbox = null;         /* bbox de píxeles visibles */
        this.topRowSolid = false; /* fila superior alfa>=200 */
        this.state = Texture.HOT; /* HOT | COOLING | EXPIRED */
        this.coolSince = 0;       /* timestamp al pasar a COOLING */
    }

    Texture.HOT = 0;
    Texture.COOLING = 1;
    Texture.EXPIRED = 2;

    /* ---------------- Almacén de texturas ---------------- */
    function TextureStore() {
        this._tex = {};        /* key -> Texture */
        this._pending = [];    /* claves en espera de ser cargadas (cola) */
        this._loading = 0;
        this.maxConcurrent = 4;
        this.baseUrl = '';
        this.onLoaded = null;  /* callback(key, texture) */
        this.stats = { downloads: 0, cacheHits: 0, expirations: 0, primaryOnly: 0 };
    }

    /* Registra el manifiesto de assets (AssetsDatapacket) */
    TextureStore.prototype.setBaseUrl = function (u) { this.baseUrl = u; return this; };

    TextureStore.prototype.register = function (id, version, type) {
        var key = type + ':' + id;
        var url = C.assetUrl(this.baseUrl, type, id);
        var t = this._tex[key];
        if (t) {
            /* Versión distinta -> invalidar y recargar */
            if (t.version !== version) {
                t.version = version;
                t.ready = false; t.failed = false; t.img = null;
                t.primary = null; t.bbox = null; t.topRowSolid = false;
                this._enqueueLoad(t);
            }
            return t;
        }
        t = new Texture(key, url, version, type, id);
        this._tex[key] = t;
        return t;
    };

    TextureStore.prototype.get = function (key) { return this._tex[key] || null; };

    TextureStore.prototype._enqueueLoad = function (t) {
        if (t.loading || t.ready) { return; }
        this._pending.push(t);
        this._pump();
    };

    TextureStore.prototype._pump = function () {
        var self = this;
        while (self._loading < self.maxConcurrent && self._pending.length > 0) {
            (function (t) {
                t.loading = true;
                self._loading++;
                self.stats.downloads++;
                var img = new Image();
                img.onload = function () {
                    t.loading = false;
                    self._loading--;
                    t.img = img;
                    var info = RD2D.analyzeImage(img, {
                        checkTopRow: t.type === C.ASSET_TYPE.BLOCK,
                        minAlpha: C.ENGINE.TEXTURE_ALPHA_SOLID
                    });
                    t.primary = info.primary;
                    t.bbox = info.bbox;
                    t.topRowSolid = info.topRowSolid;
                    t.ready = true;
                    if (self.onLoaded) { self.onLoaded(t.key, t); }
                    self._pump();
                };
                img.onerror = function () {
                    t.loading = false;
                    self._loading--;
                    t.failed = true;
                    t.ready = true; /* listo pero fallido: se dibuja con color plano */
                    if (self.onLoaded) { self.onLoaded(t.key, t); }
                    self._pump();
                };
                img.src = t.url;
            })(self._pending.shift());
        }
    };

    /* Pide una textura: si ya está en caché la devuelve; si no, encola descarga */
    TextureStore.prototype.request = function (type, id) {
        var key = type + ':' + id;
        var t = this._tex[key];
        if (!t) { return null; }
        if (t.state === Texture.HOT) {
            if (!t.ready) { this._enqueueLoad(t); }
            return t;
        }
        if (t.state === Texture.COOLING) {
            /* Reutilización sin descarga (cache hit dentro del TTL) */
            this.stats.cacheHits++;
            t.state = Texture.HOT;
            t.coolSince = 0;
            if (!t.ready) { this._enqueueLoad(t); }
            return t;
        }
        /* EXPIRED: la imagen se liberó -> recargar */
        this._enqueueLoad(t);
        t.state = Texture.HOT;
        return t;
    };

    /* Purga de caché: gestiona HOT->COOLING->EXPIRED según radio del jugador */
    /* hotKeys: array de claves que deben permanecer HOT */
    TextureStore.prototype.updateCache = function (hotKeys, now) {
        var i, n, key, t;
        for (i = 0, n = hotKeys.length; i < n; i++) {
            t = this._tex[hotKeys[i]];
            if (t && t.state !== Texture.HOT) {
                /* (el cache hit se cuenta en request()) */
                t.state = Texture.HOT;
                t.coolSince = 0;
                if (!t.ready) { this._enqueueLoad(t); }
            }
        }
        for (key in this._tex) {
            if (!this._tex.hasOwnProperty(key)) { continue; }
            t = this._tex[key];
            if (t.state === Texture.HOT) {
                var inHot = false;
                for (i = 0, n = hotKeys.length; i < n; i++) {
                    if (hotKeys[i] === key) { inHot = true; break; }
                }
                if (!inHot) {
                    t.state = Texture.COOLING;
                    t.coolSince = now;
                }
            } else if (t.state === Texture.COOLING) {
                if (now - t.coolSince >= C.ENGINE.TEXTURE_TTL_MS) {
                    /* Expiración: liberar imagen (cacheable por el navegador,
                       pero soltamos la referencia para liberar memoria) */
                    t.state = Texture.EXPIRED;
                    t.img = null;
                    t.ready = false;
                    this.stats.expirations++;
                }
            }
        }
    };

    /* Fuerza expiración inmediata (para tests) */
    TextureStore.prototype.expireNow = function (key) {
        var t = this._tex[key];
        if (t) {
            t.state = Texture.EXPIRED;
            t.img = null;
            t.ready = false;
        }
    };

    TextureStore.prototype.countByState = function (state) {
        var key, n = 0;
        for (key in this._tex) {
            if (this._tex.hasOwnProperty(key) && this._tex[key].state === state) { n++; }
        }
        return n;
    };

    RD2D.TextureStore = TextureStore;
    RD2D.Texture = Texture;

})(RD2D);
/* ============================================================
 * 06-audio.js — Audio 3D posicional con degradación elegante
 * Cadena: Web Audio (PannerNode | StereoPanner | GainNode)
 *         -> <audio> con volumen/estéreo no soportado -> silencio
 * La atenuación y paneo respetan la distancia X mínima por
 * wrap-around del mundo.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function AudioSystem() {
        this.ctx = null;             /* AudioContext */
        this.master = null;          /* GainNode maestro */
        this.mode = 'none';          /* webaudio | htmlaudio | none */
        this._sounds = {};           /* id -> { url, buffer: ArrayBuffer|null, el: audio|null } */
        this._playing = {};          /* id -> instancia activa */
        this._idSeed = 1;
        this.baseUrl = '';
        this.enabled = true;
        this._unlockBound = false;
    }

    /* --- Inicialización perezosa (requiere gesto del usuario en móviles) --- */
    AudioSystem.prototype._init = function () {
        if (this.ctx || !this.enabled) { return; }
        var AC = window.AudioContext || window.webkitAudioContext ||
                 window.mozAudioContext || window.oAudioContext ||
                 window.msAudioContext;
        if (AC) {
            try {
                this.ctx = new AC();
                this.master = this.ctx.createGain();
                this.master.gain.value = 1;
                this.master.connect(this.ctx.destination);
                this.mode = 'webaudio';
            } catch (ex) {
                this.ctx = null;
                this.mode = typeof Audio !== 'undefined' || typeof document.createElement('audio').canPlayType === 'function' ? 'htmlaudio' : 'none';
            }
        } else {
            this.mode = 'none';
            /* <audio> básico como fallback aceptable */
            if (typeof Audio !== 'undefined') { this.mode = 'htmlaudio'; }
        }
    };

    /* Desbloqueo en primer gesto (iOS/Android requieren interacción) */
    AudioSystem.prototype.unlock = function () {
        var self = this;
        self._init();
        if (self.mode === 'webaudio' && self.ctx && self.ctx.state === 'suspended' && self.ctx.resume) {
            try { self.ctx.resume(); } catch (ex) {}
        }
        self._unlockBound = true;
    };

    AudioSystem.prototype.setVolume = function (v) {
        if (this.master) { this.master.gain.value = U.clamp(v, 0, 1); }
        this._htmlVolume = U.clamp(v, 0, 1);
        return this;
    };

    /* --- Registro de assets de audio (AssetsDatapacket) --- */
    AudioSystem.prototype.registerSound = function (id, url) {
        if (!this._sounds[id]) {
            this._sounds[id] = { url: url, buffer: null, decoded: false, el: null };
        } else {
            this._sounds[id].url = url;
        }
        return this;
    };

    /* Decodificación asíncrona del buffer (Web Audio) */
    AudioSystem.prototype._decode = function (snd, cb) {
        var self = this;
        if (self.mode !== 'webaudio') { if (cb) { cb(false); } return; }
        if (snd.decoded && snd.buffer) { if (cb) { cb(true); } return; }
        if (snd.decoding) { return; }
        snd.decoding = true;
        /* Descarga con XHR (no fetch: ES3) */
        var xhr = new XMLHttpRequest();
        xhr.open('GET', snd.url, true);
        xhr.responseType = 'arraybuffer';
        xhr.onreadystatechange = function () {
            if (xhr.readyState === 4) {
                snd.decoding = false;
                if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
                    try {
                        self.ctx.decodeAudioData(xhr.response, function (buf) {
                            snd.buffer = buf;
                            snd.decoded = true;
                            if (cb) { cb(true); }
                        }, function () { if (cb) { cb(false); } });
                    } catch (ex) { if (cb) { cb(false); } }
                } else { if (cb) { cb(false); } }
            }
        };
        try { xhr.send(); } catch (ex) { if (cb) { cb(false); } }
    };

    /* --- Reproducción posicional ---
     * x, y: posición del emisor en bloques (mundo)
     * listener: {x, y} posición del jugador local
     * maxX: para distancia mínima por wrap-around
     * id: id de asset de audio; instanceKey: clave para detener después
     */
    AudioSystem.prototype.playAt = function (id, x, y, listener, maxX, loop, instanceKey) {
        var self = this;
        if (!self.enabled) { return 0; }
        self._init();
        var snd = self._sounds[id];
        if (!snd) { return 0; }

        /* Distancia mínima con wrap-around en X */
        var dx = U.deltaWrapX(listener.x, x, maxX);
        var dy = (y - listener.y);
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > C.ENGINE.AUDIO_MAX_DIST) { return 0; } /* fuera de alcance */
        var gain = U.distGain(dist);
        if (gain <= 0) { return 0; }
        var pan = U.panFromDeltaX(dx);

        if (self.mode === 'webaudio') {
            self._decode(snd, function (ok) {
                if (!ok) { return; }
                var src = self.ctx.createBufferSource();
                src.buffer = snd.buffer;
                src.loop = !!loop;
                var gainNode = self.ctx.createGain();
                gainNode.gain.value = gain;
                var out = gainNode;
                /* PannerNode (3D) -> StereoPannerNode -> seco */
                if (typeof self.ctx.createPanner === 'function') {
                    var panner = self.ctx.createPanner();
                    panner.panningModel = 'equalpower';
                    try {
                        panner.setPosition(dx, -dy, 0);
                        panner.setOrientation(0, 0, 1);
                    } catch (ex) {
                        try { panner.positionX.value = dx; panner.positionY.value = -dy; panner.positionZ.value = 0; } catch (ex2) {}
                    }
                    gainNode.connect(panner);
                    out = panner;
                } else if (typeof self.ctx.createStereoPanner === 'function') {
                    var sp = self.ctx.createStereoPanner();
                    sp.pan.value = pan;
                    gainNode.connect(sp);
                    out = sp;
                }
                out.connect(self.master);
                src.connect(gainNode);
                src.start ? src.start(0) : src.noteOn(0);
                var inst = { src: src, gain: gainNode, stopped: false };
                self._track(instanceKey, inst);
                src.onended = function () { self._untrack(instanceKey, inst); };
            });
            return self._idSeed++;
        }

        if (self.mode === 'htmlaudio') {
            /* <audio> sin paneo: solo atenuación por distancia */
            var el = null;
            if (!snd.el) {
                el = document.createElement('audio');
                el.src = snd.url;
                el.preload = 'auto';
                snd.el = el;
            } else { el = snd.el; }
            el.volume = U.clamp(gain * (self._htmlVolume || 1), 0, 1);
            el.loop = !!loop;
            try {
                if (el.currentTime > 0) { el.currentTime = 0; }
                el.play();
            } catch (ex) {}
            var inst2 = { el: el, stopped: false };
            self._track(instanceKey, inst2);
            return self._idSeed++;
        }
        return 0;
    };

    /* Reproducción no posicional (UI, clicks) */
    AudioSystem.prototype.playGlobal = function (id, loop, instanceKey) {
        return this.playAt(id, 0, 0, { x: 0, y: 0 }, 1, loop, instanceKey);
    };

    AudioSystem.prototype._track = function (key, inst) {
        if (!key) { return; }
        if (!this._playing[key]) { this._playing[key] = []; }
        this._playing[key].push(inst);
    };

    AudioSystem.prototype._untrack = function (key, inst) {
        var arr = this._playing[key], i;
        if (!arr) { return; }
        for (i = arr.length - 1; i >= 0; i--) {
            if (arr[i] === inst) { arr.splice(i, 1); }
        }
    };

    AudioSystem.prototype.stop = function (key) {
        var arr = this._playing[key], i, inst;
        if (!arr) { return; }
        for (i = arr.length - 1; i >= 0; i--) {
            inst = arr[i];
            if (inst.stopped) { continue; }
            inst.stopped = true;
            if (inst.src) {
                try { inst.src.stop ? inst.src.stop(0) : inst.src.noteOff(0); } catch (ex) {}
            } else if (inst.el) {
                try { inst.el.pause(); } catch (ex) {}
            }
        }
        delete this._playing[key];
    };

    AudioSystem.prototype.stopAll = function () {
        var key;
        for (key in this._playing) {
            if (this._playing.hasOwnProperty(key)) { this.stop(key); }
        }
    };

    /* Cálculo audible puro (para tests): ganancia y pan de un emisor */
    AudioSystem.computeSpatial = function (listenerX, listenerY, x, y, maxX) {
        var dx = U.deltaWrapX(listenerX, x, maxX);
        var dy = y - listenerY;
        var dist = Math.sqrt(dx * dx + dy * dy);
        return {
            dist: dist,
            gain: U.distGain(dist),
            pan: U.panFromDeltaX(dx),
            audible: dist <= C.ENGINE.AUDIO_MAX_DIST && U.distGain(dist) > 0
        };
    };

    RD2D.AudioSystem = AudioSystem;

})(RD2D);
/* ============================================================
 * 07-world.js — Mundo 2D cíclico en X (wrap-around), con Y limitado
 * Indexado: index = y + (x * maxY); length = maxX * maxY
 * Límites: maxX 50..500, maxY fijo 100.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function World() {
        this.maxX = 0;
        this.maxY = C.WORLD.MAX_Y;
        this.blocks = [];        /* ushort[] índice -> id de bloque */
        this.liquidIds = {};     /* id de bloque -> true */
        this.voidIds = {};       /* id de bloque -> true */
        this.backgroundAssetId = 0;
        this.backgroundColor = { r: 92, g: 148, b: 252 };
        this.ambient = true;
        this.time = 6000;
        this.weather = C.WEATHER.CLEAR;
    }

    World.prototype.setDimensions = function (maxX, maxY) {
        this.maxX = maxX;
        this.maxY = maxY || C.WORLD.MAX_Y;
        this.blocks = [];
        var i, n = this.maxX * this.maxY;
        for (i = 0; i < n; i++) { this.blocks.push(0); }
        return this;
    };

    /* --- Normalización de coordenadas --- */
    World.prototype.wrapX = function (x) {
        return U.mod(Math.round(x), this.maxX);
    };

    /* Índice lineal del protocolo */
    World.prototype.index = function (x, y) {
        return y + (this.wrapX(x) * this.maxY);
    };

    World.prototype.getBlock = function (x, y) {
        if (y < 0 || y >= this.maxY) { return 0; }
        return this.blocks[this.index(x, y)] || 0;
    };

    World.prototype.setBlock = function (x, y, id) {
        if (y < 0 || y >= this.maxY) { return false; }
        this.blocks[this.index(x, y)] = id;
        return true;
    };

    /* --- Actualización por índice directo (BlockUpdate / BulkBlockUpdate) --- */
    World.prototype.getBlockByIndex = function (idx) {
        return this.blocks[idx] || 0;
    };

    World.prototype.setBlockByIndex = function (idx, id) {
        if (idx < 0 || idx >= this.blocks.length) { return false; }
        this.blocks[idx] = id;
        return true;
    };

    /* Coordenadas de un índice (inverso de index = y + x*maxY) */
    World.prototype.coordsOfIndex = function (idx) {
        var x = Math.floor(idx / this.maxY);
        var y = idx - (x * this.maxY);
        return { x: x, y: y };
    };

    /* --- Clasificación de bloques --- */
    World.prototype.isLiquid = function (id) { return !!this.liquidIds[id]; };
    World.prototype.isVoid = function (id) { return !!this.voidIds[id]; };
    World.prototype.isSolid = function (id) {
        return id !== 0 && !this.liquidIds[id] && !this.voidIds[id];
    };
    World.prototype.isSolidAt = function (x, y) {
        return this.isSolid(this.getBlock(x, y));
    };

    World.prototype.setLiquidIds = function (ids) {
        this.liquidIds = {};
        var i, n = ids.length;
        for (i = 0; i < n; i++) { this.liquidIds[ids[i]] = true; }
        return this;
    };

    World.prototype.setVoidIds = function (ids) {
        this.voidIds = {};
        var i, n = ids.length;
        for (i = 0; i < n; i++) { this.voidIds[ids[i]] = true; }
        return this;
    };

    /* --- Línea de visión (raycast con muestreo denso y wrap en X) ---
     * Devuelve true si NO hay bloques sólidos entre (x1,y1) y (x2,y2).
     * Muestreo cada 0.25 bloques para no atravesar muros de 1 bloque.
     * La celda que contiene al punto destino no se auto-ocluye (permite
     * interactuar con el bloque que está justo delante).
     */
    World.prototype.lineOfSight = function (x1, y1, x2, y2) {
        var dx = U.deltaWrapX(x1, x2, this.maxX);
        var dy = y2 - y1;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.5) { return true; }
        var steps = Math.ceil(dist / 0.25);
        var tx = Math.floor(U.mod(x2, this.maxX));
        var ty = Math.floor(y2);
        var i, t, x, y, cx, cy;
        for (i = 1; i < steps; i++) {
            t = i / steps;
            x = x1 + dx * t;
            y = y1 + dy * t;
            cx = Math.floor(U.mod(x, this.maxX));
            cy = Math.floor(y);
            if (cx === tx && cy === ty) { continue; } /* celda destino */
            if (y < 0 || y >= this.maxY) { continue; }
            if (this.isSolidAt(cx, cy)) { return false; }
        }
        return true;
    };

    RD2D.World = World;

})(RD2D);
/* ============================================================
 * 08-collision.js — Colisiones por RGBA
 *
 * Entidades: la caja de colisión se recorta al bounding-box de
 *   píxeles visibles (alfa>16) de su textura, con esquinas
 *   recortadas ("redondeadas") según la distribución de color
 *   visible de cada esquina.
 * Bloques sólidos: si TODA la primera hilera superior de
 *   píxeles visibles tiene alfa >= 200, esa fila define el
 *   borde superior sólido (anti micro-saltos en pasto etc.).
 * Exclusiones: void, líquidos, sol, nubes y entidad-vs-entidad
 *   NUNCA colisionan.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* ------------- Recorte de caja para entidades ------------- */
    /* img: imagen; devuelve offset de colisión en unidades de textura (0..1)
     * { ox, oy, w, h, corner: {tl,tr,bl,br} } fracciones del cuadrante 32x32 */
    function EntityHitbox(img) {
        this.ox = 0; this.oy = 0; this.w = 1; this.h = 1;
        this.corner = { tl: 0, tr: 0, bl: 0, br: 0 }; /* recorte de esquina 0..0.5 */
        if (img) { this.fromImage(img); }
    }

    EntityHitbox.prototype.fromImage = function (img) {
        /* Analizar el cuadrante Q1 (0,0)-(32,32) del atlas 64x64;
         * si la imagen ya es 32x32 (o menor) se analiza completa.
         * quadCanvas es un <canvas> real de 32x32: los canvas son
         * fuentes válidas para drawImage en todos los navegadores. */
        var quadImg = img;
        if (img.width >= 64 && img.height >= 64) {
            try {
                var cv = document.createElement('canvas');
                cv.width = 32; cv.height = 32;
                var ctx = RD2D.get2D(cv);
                if (ctx) {
                    RD2D.setImageSmoothing(ctx, false);
                    ctx.drawImage(img, 0, 0, 32, 32, 0, 0, 32, 32);
                    quadImg = cv;
                }
            } catch (ex) { quadImg = img; }
        }
        var info = RD2D.analyzeImage(quadImg, {});
        if (!info.bbox || info.bbox.w === 0) { return this; }
        var W = quadImg.width, H = quadImg.height;
        this.ox = info.bbox.x / W;
        this.oy = info.bbox.y / H;
        this.w = info.bbox.w / W;
        this.h = info.bbox.h / H;
        this.corner = analyzeCorners(quadImg, info.bbox);
        return this;
    };

    /* Mide cuánto se puede recortar cada esquina (en fracción del lado)
     * buscando la mayor "muesca" cuadrada vacía de hasta 8px (25% de 32) */
    function analyzeCorners(img, bbox) {
        var corner = { tl: 0, tr: 0, bl: 0, br: 0 };
        var data = null, w = img.width, h = img.height;
        try {
            var cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            var ctx = RD2D.get2D(cv);
            if (!ctx) { return corner; }
            RD2D.setImageSmoothing(ctx, false);
            ctx.drawImage(img, 0, 0);
            data = ctx.getImageData(0, 0, w, h).data;
        } catch (ex) { return corner; }
        if (!data) { return corner; }

        /* La imagen analizada es el cuadrante (32x32) o el atlas (64x64):
         * para atlas usamos el cuadrante Q1 (0,0)-(32,32). */
        var offX = 0, offY = 0;
        if (w >= 64 && h >= 64) { offX = 0; offY = 0; } /* Q1 por defecto */

        var maxCut = Math.min(8, Math.floor(Math.min(bbox.w, bbox.h) / 2));
        var x, y, s, empty, i, px, py;

        /* Esquina superior izquierda */
        for (s = 1; s <= maxCut; s++) {
            empty = true;
            for (y = 0; y < s && empty; y++) {
                for (x = 0; x < s; x++) {
                    px = bbox.x + x; py = bbox.y + y;
                    i = (py * w + px) * 4;
                    if (data[i + 3] >= 16) { empty = false; break; }
                }
            }
            if (empty) { corner.tl = s / 32; }
        }
        /* Superior derecha */
        for (s = 1; s <= maxCut; s++) {
            empty = true;
            for (y = 0; y < s && empty; y++) {
                for (x = 0; x < s; x++) {
                    px = bbox.x + bbox.w - 1 - x; py = bbox.y + y;
                    i = (py * w + px) * 4;
                    if (data[i + 3] >= 16) { empty = false; break; }
                }
            }
            if (empty) { corner.tr = s / 32; }
        }
        /* Inferior izquierda */
        for (s = 1; s <= maxCut; s++) {
            empty = true;
            for (y = 0; y < s && empty; y++) {
                for (x = 0; x < s; x++) {
                    px = bbox.x + x; py = bbox.y + bbox.h - 1 - y;
                    i = (py * w + px) * 4;
                    if (data[i + 3] >= 16) { empty = false; break; }
                }
            }
            if (empty) { corner.bl = s / 32; }
        }
        /* Inferior derecha */
        for (s = 1; s <= maxCut; s++) {
            empty = true;
            for (y = 0; y < s && empty; y++) {
                for (x = 0; x < s; x++) {
                    px = bbox.x + bbox.w - 1 - x; py = bbox.y + bbox.h - 1 - y;
                    i = (py * w + px) * 4;
                    if (data[i + 3] >= 16) { empty = false; break; }
                }
            }
            if (empty) { corner.br = s / 32; }
        }
        return corner;
    }

    /* Colisión AABB entre entidad y bloque sólido */
    /* e: {x, y, w, h} en bloques (w/h ya recortados por hitbox) */
    function rectHitsBlock(e, bx, by) {
        return U.aabb(e.x, e.y, e.w, e.h, bx, by, 1, 1);
    }

    /* ------------- Sistema de colisiones ------------- */
    function CollisionSystem(world) {
        this.world = world;
    }

    /* ¿El rect del jugador (en bloques, con wrap) colisiona con algún bloque sólido? */
    CollisionSystem.prototype.rectCollidesWorld = function (x, y, w, h) {
        var wld = this.world;
        var x0 = Math.floor(x), x1 = Math.floor(x + w - 0.001);
        var y0 = Math.floor(y), y1 = Math.floor(y + h - 0.001);
        var bx, by;
        for (bx = x0; bx <= x1; bx++) {
            for (by = y0; by <= y1; by++) {
                if (by < 0 || by >= wld.maxY) { continue; }
                if (wld.isSolidAt(bx, by)) { return true; }
            }
        }
        return false;
    };

    /* Versión wrap-X: prueba el rect en la posición dada y, si cruza el borde,
     * también desplazado ±maxX. Devuelve true si colisiona. */
    CollisionSystem.prototype.rectCollides = function (x, y, w, h) {
        if (this.rectCollidesWorld(x, y, w, h)) { return true; }
        var wld = this.world;
        /* Si el rect cruza el borde del mundo en X, probar copias desplazadas */
        var leftEdge = U.mod(x, wld.maxX);
        var rightEdge = U.mod(x + w, wld.maxX);
        if (leftEdge > rightEdge) {
            if (this.rectCollidesWorld(x - wld.maxX, y, w, h)) { return true; }
            if (this.rectCollidesWorld(x + wld.maxX, y, w, h)) { return true; }
        }
        return false;
    };

    /* Suelo bajo el jugador: devuelve la Y del bloque sólido más cercano bajo y,
     * o -1. Solo la fila superior sólida (alfa>=200) cuenta como superficie. */
    CollisionSystem.prototype.groundBelow = function (x, y, w) {
        var wld = this.world;
        var bx, by;
        for (by = Math.floor(y); by < wld.maxY; by++) {
            for (bx = Math.floor(x); bx <= Math.floor(x + w - 0.001); bx++) {
                if (wld.isSolidAt(bx, by)) { return by; }
            }
        }
        return -1;
    };

    RD2D.CollisionSystem = CollisionSystem;
    RD2D.EntityHitbox = EntityHitbox;
    RD2D.rectHitsBlock = rectHitsBlock;

})(RD2D);
/* ============================================================
 * 09-physics.js — Física del jugador local
 * Gravedad predicha por el cliente (SetGravity), salto estilo
 * Mario, velocidad por tick (SetSpeed, 0.20 bloques/tick),
 * colisiones AABB con wrap-X, vuelo sin gravedad.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    var GRAVITY = 0.04;      /* bloques/tick^2 */
    var JUMP_V  = 0.42;      /* velocidad inicial de salto (estilo Mario) */
    var MAX_FALL = 0.9;      /* velocidad terminal */

    function Physics(collision) {
        this.collision = collision;
        this.speed = C.WORLD.DEFAULT_SPEED;
        this.gravityOn = true;
        this.entityW = 0.72;  /* ancho de colisión del jugador en bloques */
        this.entityH = 1.62;  /* alto de colisión (recortado por RGBA luego) */
    }

    /* Avanza la física un tick. p: {x, y, vx, vy, onGround, flying}
     * input: {left, right, jump} */
    Physics.prototype.step = function (p, input) {
        var wld = this.collision.world;
        var moved = false;

        /* --- Movimiento horizontal --- */
        var dx = 0;
        if (input.left) { dx -= this.speed; }
        if (input.right) { dx += this.speed; }
        if (dx !== 0) {
            var nx = p.x + dx;
            if (!this.collision.rectCollides(nx, p.y, this.entityW, this.entityH)) {
                p.x = nx;
                moved = true;
            } else {
                /* Intentar subir un escalón de 1 bloque si hay hueco (auto-step suave) */
                var ny = p.y - 1.0;
                if (p.onGround && !this.collision.rectCollides(nx, ny, this.entityW, this.entityH) &&
                    !this.collision.rectCollides(p.x, ny, this.entityW, this.entityH)) {
                    p.x = nx; p.y = ny; moved = true;
                }
            }
            /* Wrap en X: la posición puede exceder maxX, se normaliza al render/colisión */
        }

        /* --- Salto / vuelo --- */
        if (this.gravityOn) {
            if (input.jump && p.onGround) {
                p.vy = -JUMP_V;
                p.onGround = false;
                moved = true;
            }
            p.vy += GRAVITY;
            if (p.vy > MAX_FALL) { p.vy = MAX_FALL; }
            var ny2 = p.y + p.vy;
            if (!this.collision.rectCollides(p.x, ny2, this.entityW, this.entityH)) {
                p.y = ny2;
            } else {
                /* Resolver colisión vertical: colocarse sobre el bloque */
                if (p.vy > 0) {
                    p.y = Math.floor(p.y + this.entityH + p.vy) - this.entityH - 0.001;
                    p.onGround = true;
                } else {
                    p.y = Math.floor(ny2) + 1 + 0.001;
                }
                p.vy = 0;
            }
            /* Chequeo de suelo */
            if (!this.collision.rectCollides(p.x, p.y + 0.06, this.entityW, this.entityH)) {
                p.onGround = false;
            } else if (p.vy >= 0) {
                p.onGround = true;
            }
        } else {
            /* Sin gravedad (vuelo) */
            if (input.jump) { p.y -= this.speed; }
            if (input.down) { p.y += this.speed; }
            p.vy = 0;
            p.onGround = false;
            moved = true;
        }

        /* --- Límites Y (no cíclico) --- */
        if (p.y < 0) { p.y = 0; p.vy = 0; }
        if (p.y + this.entityH > wld.maxY) { p.y = wld.maxY - this.entityH; p.vy = 0; }

        /* Normalización suave de X dentro de [0, maxX) */
        p.x = U.mod(p.x, wld.maxX);

        return moved;
    };

    RD2D.Physics = Physics;
    RD2D.PHYS = { GRAVITY: GRAVITY, JUMP_V: JUMP_V, MAX_FALL: MAX_FALL };

})(RD2D);
/* ============================================================
 * 10-camera.js — Cámara 2D con wrap-X continuo
 * La cámara sigue al jugador; el mundo se dibuja 3 veces en X
 * (x-maxX, x, x+maxX) para que el wrap sea visualmente continuo.
 * En Y se clampea a los límites del mundo.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function Camera(world) {
        this.world = world;
        this.x = 0; this.y = 0;         /* esquina superior izquierda, en bloques */
        this.viewW = 30;                /* ancho visible en bloques */
        this.viewH = 18.75;             /* alto visible en bloques */
        this.zoom = 1;
    }

    /* Ajusta el viewport según el canvas (px) y el tamaño de bloque (px) */
    Camera.prototype.resize = function (canvasW, canvasH, blockPx) {
        this.viewW = canvasW / blockPx;
        this.viewH = canvasH / blockPx;
        return this;
    };

    /* Centra la cámara en el jugador con suavizado; wrap continuo en X */
    Camera.prototype.follow = function (px, py, pw, ph) {
        var wld = this.world;
        var targetX = U.mod(px + pw / 2 - this.viewW / 2, wld.maxX);
        var targetY = py + ph / 2 - this.viewH / 2;

        /* Suavizado por el camino más corto con wrap: la posición interna
         * this.x se mantiene en espacio continuo (sin normalizar) y solo
         * se usa mod al calcular la esquina visible. Así nunca hay saltos. */
        var cur = this.x;
        var delta = U.deltaWrapX(cur, targetX, wld.maxX);
        /* Solo suavizar si la distancia es grande (teleport/spawn) */
        if (Math.abs(delta) > wld.maxX / 2) {
            this.x = targetX; /* teleport */
        } else {
            this.x = cur + delta * 0.35;
        }

        /* Clamp Y: límites del mundo (no cíclico) */
        var maxY = wld.maxY - this.viewH;
        if (targetY < 0) { targetY = 0; }
        if (maxY > 0 && targetY > maxY) { targetY = maxY; }
        if (maxY <= 0) { targetY = Math.max(0, (wld.maxY - this.viewH) / 2); }
        this.y = this.y + (targetY - this.y) * 0.35;
        if (Math.abs(targetY - this.y) < 0.01) { this.y = targetY; }

        return this;
    };

    /* Bloques visibles: rango [x0..x1] normalizado + offset del render triple */
    Camera.prototype.visibleRange = function () {
        var wld = this.world;
        /* Esquina izquierda normalizada (la posición interna es continua) */
        var x0 = Math.floor(U.mod(this.x, wld.maxX));
        var span = Math.ceil(this.viewW) + 2;
        return { x0: x0, span: span, y0: Math.max(0, Math.floor(this.y)), y1: Math.min(wld.maxY - 1, Math.ceil(this.y + this.viewH)) };
    };

    RD2D.Camera = Camera;

})(RD2D);
/* ============================================================
 * 11-entities.js — Entidades y jugador (atlas 64x64, 4 cuadrantes)
 *
 * Formato de atlas de entidad (64x64 px, 4 cuadrantes de 32x32):
 *   Q1 (0,0)   : normal (reposo) — con respiración (baja muy poco y sube)
 *   Q2 (32,0)  : CAMINAR — piernas en zancada, mano adelantada
 *   Q3 (0,32)  : salto estilo Mario (sin avance horizontal)
 *   Q4 (32,32) : salto caminando (zancada en el aire)
 *
 * ANIMACIÓN (v1.1.0):
 *   - Caminar: ciclo de 2 frames (Q2 <-> Q1) a 8 fps.
 *   - Interactuar: el cuerpo cambia a como si caminara (ciclo Q2<->Q1
 *     en suelo; Q3/Q4 en el aire) y el ítem de la mano ROTA
 *     (1 vuelta/s) mientras dura el uso.
 *   - Reposo: respiración — el personaje baja unos pocos píxeles
 *     (0..2 px) y vuelve a su posición normal.
 *   - Entidades remotas: animación automática a partir de los Move:
 *     caminar si el desplazamiento es corto, salto si sube más de
 *     0.5 bloques sobre su línea base de suelo, y TELEPORT (sin
 *     animación, snap directo) si el destino está muy lejos.
 *
 * COORDENADAS DE LA MANO (dentro de cada cuadrante 32x32, mirando a la DERECHA):
 *   Q1 normal:         (23, 20)  mano relajada a la altura de la cadera
 *   Q2 caminar:         (25, 20)  poco más adelante que el normal (+2 px),
 *                                 para simular que mueve la mano al caminar
 *   Q3 salto:           (22, 18)  mano levemente atrás (equilibrio)
 *   Q4 salto caminando: (24, 18)  adelantada 2 px respecto a Q3
 * Al mirar a la IZQUIERDA el cuadrante se espeja horizontalmente:
 *   x' = 32 - x - manoAncho, y se conserva la y. El ítem en mano se dibuja
 *   anclado a esa coordenada de mano y se espeja igual.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* Coordenadas de mano por cuadrante (px dentro de 32x32) */
    var HAND = {
        REST:      { x: 23, y: 20 },   /* Q1 normal */
        WALK:      { x: 25, y: 20 },   /* Q2 caminar: +2 px adelante */
        JUMP:      { x: 22, y: 18 },   /* Q3 salto */
        JUMP_WALK: { x: 24, y: 18 }    /* Q4 salto caminando */
    };
    RD2D.HAND_POINTS = HAND;

    /* Estados visuales de la entidad (= índice de cuadrante) */
    var ST = { NORMAL: 0, WALK: 1, JUMP: 2, JUMP_WALK: 3 };
    RD2D.ENTITY_STATE = ST;

    function Entity(worldId, assetId, x, y, name) {
        this.worldId = worldId;   /* ID mundial (0 = jugador local) */
        this.assetId = assetId;   /* ID de asset tipo entidad */
        this.x = x || 0;
        this.y = y || 0;
        this.name = name || '';
        this.facing = 1;          /* 1 derecha, -1 izquierda */
        this.state = ST.NORMAL;
        this.moving = false;      /* avance horizontal: activa ciclo de caminar */
        this.using = false;       /* animación de uso activa (ítem rotando) */
        this.jumping = false;     /* en el aire (sprite de salto) */
        this.useUntil = 0;        /* timestamp fin de anim de uso */
        this.useStart = 0;         /* timestamp inicio de anim de uso */
        this.vy = 0;
        this.onGround = false;
        this.hitbox = null;       /* EntityHitbox al cargar textura */
        this.textureKey = null;
        this.lastMoveTs = 0;       /* último Move recibido (entidades remotas) */
        this.lastYChangeTs = 0;   /* último cambio de Y (re-basado en el aire) */
        this.groundY = y || 0;    /* línea base de suelo (salto remoto > 0.5) */
        this.tp = false;          /* el último Move fue teleport */
        /* Desfase por entidad para no sincronizar todos los ciclos */
        this.animOffset = ((worldId || 0) * 137) % 250;
    }

    /* Cuadrante del atlas según estado y tiempo.
     * - En el aire: Q3 (salto) o Q4 (salto caminando), estáticos.
     * - En el suelo caminando o interactuando: ciclo de 2 frames
     *   Q2 (paso) <-> Q1 (normal) a 8 fps.
     * - En reposo: Q1 (la respiración se aplica como offset de render). */
    Entity.prototype.quad = function (now) {
        if (now === undefined || now === null) { now = Date.now(); }
        if (this.jumping) {
            return this.moving ? ST.JUMP_WALK : ST.JUMP;
        }
        if (this.moving || this.using) {
            var frame = Math.floor((now + this.animOffset) / C.ENGINE.WALK_FRAME_MS) % 2;
            return frame === 0 ? ST.WALK : ST.NORMAL;
        }
        return ST.NORMAL;
    };

    /* Offset vertical de respiración (px dentro del cuadrante 32x32).
     * Solo en reposo: baja muy poco (0..-AMPLITUDE px) y vuelve a 0. */
    Entity.prototype.breatheOffset = function (now) {
        if (now === undefined || now === null) { now = Date.now(); }
        if (this.moving || this.using || this.jumping) { return 0; }
        var t = (now + this.animOffset) / C.ENGINE.BREATHE_PERIOD_MS;
        var ph = (Math.sin(t * Math.PI * 2) + 1) / 2; /* 0..1..0 */
        return -Math.round(ph * C.ENGINE.BREATHE_AMPLITUDE_PX);
    };

    /* Ángulo de rotación del ítem mientras se usa (radianes, 0 si no).
     * El renderer lo aplica girando el ítem alrededor de la mano. */
    Entity.prototype.itemAngle = function (now) {
        if (now === undefined || now === null) { now = Date.now(); }
        if (!this.using) { return 0; }
        return ((now - this.useStart) / 1000) * C.ENGINE.ITEM_ROT_SPEED;
    };

    /* Rect de colisión de la entidad en bloques (recortado por RGBA) */
    Entity.prototype.hitRect = function () {
        var w = 0.75, h = 1.6875, ox = 0, oy = 0; /* 24x54 px de 32x32... cuadrante escala 1 quad = 1.6875 bloques? */
        /* Cuadrante 32x32 px a escala de 1 bloque = 16px -> 2x2 bloques; recortado por hitbox */
        w = 2; h = 2;
        if (this.hitbox) {
            ox = this.hitbox.ox * 2;
            oy = this.hitbox.oy * 2;
            w = this.hitbox.w * 2;
            h = this.hitbox.h * 2;
        }
        return { x: this.x + ox, y: this.y + oy, w: w, h: h };
    };

    /* Activa la animación de uso por un tiempo corto (ítem rotando) */
    Entity.prototype.playUse = function (now, ms) {
        this.using = true;
        this.useStart = now;
        this.useUntil = now + (ms || 300);
    };

    /* Animación automática de una ENTIDAD REMOTA a partir de un Move
     * (x, y en bloques). maxX: ancho del mundo (wrap).
     * - Movimiento corto -> ciclo de caminar + mirada por camino más corto.
     * - Sube > 0.5 bloques sobre su línea base -> sprite de salto.
     * - Desplazamiento a una parte del mundo muy lejos -> TELEPORT:
     *   sin animación de caminar/saltar, snap directo y nueva línea base.
     * Devuelve 'walk' | 'idle' | 'jump' | 'tp'. */
    Entity.prototype.autoAnim = function (newX, newY, maxX, now) {
        var dx = U.deltaWrapX(this.x, newX, maxX); /* camino más corto con wrap */
        var dy = newY - this.y;
        var adx = dx < 0 ? -dx : dx;
        var ady = dy < 0 ? -dy : dy;
        this.lastMoveTs = now;

        if (adx > C.ENGINE.TP_BLOCKS || ady > C.ENGINE.TP_BLOCKS) {
            /* Teleport a una parte muy lejana del mundo */
            this.tp = true;
            this.moving = false;
            this.jumping = false;
            this.x = U.mod(newX, maxX);
            this.y = newY;
            this.groundY = newY;
            this.lastYChangeTs = now;
            return 'tp';
        }

        this.tp = false;
        /* Mirada según la dirección real del movimiento (con wrap) */
        if (dx > 0.001) { this.facing = 1; }
        else if (dx < -0.001) { this.facing = -1; }
        this.moving = adx > 0.001;
        this.x = U.mod(newX, maxX);
        this.y = newY;

        /* Salto si quedó a más de 0.5 bloques sobre su línea base de suelo */
        if (newY < this.groundY - C.ENGINE.AIR_EPSILON) {
            this.jumping = true;
            if (ady > 0.001) { this.lastYChangeTs = now; }
        } else {
            /* En suelo: la línea base sigue a la entidad */
            this.jumping = false;
            this.groundY = newY;
            this.lastYChangeTs = now;
        }
        return this.jumping ? 'jump' : (this.moving ? 'walk' : 'idle');
    };

    Entity.prototype.tick = function (now) {
        if (this.using && now >= this.useUntil) { this.using = false; }
        /* Entidades remotas: si dejan de llegar Moves, dejar de caminar;
         * y si llevan un buen rato "en el aire" sin cambiar de Y,
         * aterrizó en un nivel superior: re-basar la línea de suelo. */
        if (this.worldId !== 0 && this.lastMoveTs) {
            if (this.moving && now - this.lastMoveTs > C.ENGINE.MOVE_TIMEOUT_MS) {
                this.moving = false;
            }
            if (this.jumping && now - this.lastYChangeTs > C.ENGINE.AIR_STABLE_MS) {
                this.groundY = this.y;
                this.jumping = false;
            }
        }
        this.state = this.jumping ? (this.moving ? ST.JUMP_WALK : ST.JUMP)
                                  : ((this.moving || this.using) ? ST.WALK : ST.NORMAL);
    };

    /* --- Jugador local (wrapper de Entity con estado extra) --- */
    function Player() {
        Entity.call(this, 0, 0, 0, 0, '');
        this.vx = 0; this.vy = 0;
        this.health = -1;         /* -1 inmortal (protocolo) */
        this.rubies = 0;
        this.xpLevel = 0;
        this.xpPercent = 0;
        this.inventory = [];      /* 25 slots (IDs de ítems) */
        this.handIndex = 0;       /* índice 0..24 del ítem en mano */
        this.gravityOn = true;
        this.onGround = false;
        this.spawnX = 0; this.spawnY = 0;
    }

    /* Herencia ES3 por prototype chaining */
    function inheritPrototype(child, parent) {
        function F() {}
        F.prototype = parent.prototype;
        child.prototype = new F();
        child.prototype.constructor = child;
    }
    RD2D.inherit = inheritPrototype;
    inheritPrototype(Player, Entity);

    Player.prototype.setItemInHand = function (index) {
        if (index >= 0 && index < C.WORLD.INVENTORY_SIZE) { this.handIndex = index; }
        return this;
    };

    Player.prototype.itemInHand = function () {
        return this.inventory[this.handIndex] || 0;
    };

    Player.prototype.setInventory = function (items) {
        var i;
        this.inventory = [];
        for (i = 0; i < C.WORLD.INVENTORY_SIZE; i++) {
            this.inventory.push(items && items[i] !== undefined ? items[i] : 0);
        }
        return this;
    };

    RD2D.Entity = Entity;
    RD2D.Player = Player;

})(RD2D);
/* ============================================================
 * 12-input.js — Input multi-dispositivo
 * Teclado (A/W/D + flechas), touch (botones en pantalla),
 * mouse (clic corto/prolongado) y gamepad (stick/D-pad +
 * A/B interacción, X inventario, Y chat, Start pausa).
 * Detecta el dispositivo y expone el estado por tick.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* Códigos de botón estándar de Gamepad API */
    var GB = { A: 0, B: 1, X: 2, Y: 3, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

    function InputSystem(engine) {
        this.engine = engine;
        this.keys = {};          /* keycode -> true */
        this.state = { left: false, right: false, jump: false, down: false };
        this.touch = { left: false, right: false, jump: false };
        this.pointer = { x: 0, y: 0, down: false, downSince: 0, longFired: false, wasTouch: false };
        this.gamepadIndex = -1;
        this.buttons = {};       /* botones táctiles DOM (creados por HUD) */
        this.deviceType = 'pc';  /* pc | mobile | gamepad */
        this._bound = false;
        this._longPressMs = 350;
        this._onInteractCb = null;
        this._onUiCb = { inventory: null, chat: null, pause: null };
    }

    InputSystem.prototype.bind = function () {
        var self = this;
        if (self._bound) { return; }
        self._bound = true;

        var d = document;

        /* --- Teclado --- */
        function onKey(e, down) {
            var k = e.keyCode || e.which;
            self.keys[k] = down;
            /* 87=W 38=Up 65=A 37=Left 68=D 39=Right 83=S 40=Down */
            if (k === 69 && down) { self.engine.toggleInventory(); }        /* E: inventario */
            if (k === 84 && down) { self.engine.toggleChat(); }             /* T: chat */
            if (k === 27 && down) { self.engine.togglePause(); }            /* Esc: pausa */
            if (k === 9) { U.preventDefault(e); }                           /* Tab */
        }
        RD2D.onEvent(d, 'keydown', function (e) { onKey(e, true); });
        RD2D.onEvent(d, 'keyup', function (e) { onKey(e, false); });

        /* --- Mouse sobre el canvas --- */
        var cv = self.engine.canvas;
        RD2D.onEvent(cv, 'mousedown', function (e) {
            self.pointer.down = true;
            self.pointer.downSince = Date.now();
            self.pointer.longFired = false;
            self.pointer.wasTouch = false;
            var p = RD2D.eventPos(e);
            self.pointer.x = p.x; self.pointer.y = p.y;
            /* El clic corto se dispara al soltar; el largo a los 350ms */
            var up = function () {
                if (!self.pointer.longFired) {
                    self.fireInteract(C.CLICK.SHORT);
                }
                self.pointer.down = false;
                RD2D.offEvent(d, 'mouseup', up);
            };
            RD2D.onEvent(d, 'mouseup', up);
        });
        RD2D.onEvent(cv, 'mousemove', function (e) {
            var p = RD2D.eventPos(e);
            self.pointer.x = p.x; self.pointer.y = p.y;
        });

        /* --- Touch: interacción sobre el canvas (los botones HUD usan sus propios eventos) --- */
        RD2D.onEvent(cv, 'touchstart', function (e) {
            if (e.touches && e.touches.length > 0) {
                var t = e.touches[0];
                self.pointer.down = true;
                self.pointer.downSince = Date.now();
                self.pointer.longFired = false;
                self.pointer.wasTouch = true;
                self.pointer.x = t.clientX; self.pointer.y = t.clientY;
            }
            U.preventDefault(e);
        });
        RD2D.onEvent(cv, 'touchend', function (e) {
            if (self.pointer.down && !self.pointer.longFired) {
                self.fireInteract(C.CLICK.SHORT);
            }
            self.pointer.down = false;
            U.preventDefault(e);
        });

        /* --- Gamepad conectado --- */
        RD2D.onEvent(window, 'gamepadconnected', function (e) {
            if (e.gamepad) { self.gamepadIndex = e.gamepad.index; self.deviceType = 'gamepad'; }
        });
        RD2D.onEvent(window, 'gamepaddisconnected', function () {
            self.gamepadIndex = -1;
        });

        /* --- Detección inicial de tipo de dispositivo --- */
        self.detectDevice();
    };

    InputSystem.prototype.detectDevice = function () {
        var touch = U.isTouchDevice();
        var hasGamepad = typeof navigator !== 'undefined' && navigator.getGamepads &&
                         (function () {
                             try {
                                 var pads = navigator.getGamepads();
                                 return pads && pads.length > 0 && !!pads[0];
                             } catch (ex) { return false; }
                         })();
        if (hasGamepad) { this.deviceType = 'gamepad'; }
        else if (touch) { this.deviceType = 'mobile'; }
        else { this.deviceType = 'pc'; }
        return this.deviceType;
    };

    /* --- Botones táctiles del HUD (registrados por el módulo HUD) --- */
    InputSystem.prototype.registerTouchButton = function (name, el) {
        var self = this;
        self.buttons[name] = el;
        function down(e) {
            if (name === 'left') { self.touch.left = true; }
            if (name === 'right') { self.touch.right = true; }
            if (name === 'jump') { self.touch.jump = true; }
            U.preventDefault(e);
        }
        function up(e) {
            if (name === 'left') { self.touch.left = false; }
            if (name === 'right') { self.touch.right = false; }
            if (name === 'jump') { self.touch.jump = false; }
            U.preventDefault(e);
        }
        RD2D.onEvent(el, 'touchstart', down);
        RD2D.onEvent(el, 'touchend', up);
        RD2D.onEvent(el, 'touchcancel', up);
        RD2D.onEvent(el, 'mousedown', down);
        RD2D.onEvent(el, 'mouseup', up);
        RD2D.onEvent(el, 'mouseout', up);
    };

    /* --- Interacción: clic corto (0x01) / prolongado (0x02) --- */
    InputSystem.prototype.fireInteract = function (clickType) {
        if (this._onInteractCb) { this._onInteractCb(clickType); }
    };

    InputSystem.prototype.onInteract = function (cb) { this._onInteractCb = cb; };

    /* Dispara interacción por posición de pantalla (usado por touch/mouse) */
    InputSystem.prototype.pointerWorld = function () {
        /* Convierte la posición del puntero a coordenadas de mundo */
        return this.engine.screenToWorld(this.pointer.x, this.pointer.y);
    };

    /* --- Poll por tick --- */
    InputSystem.prototype.poll = function () {
        var s = this.state, k = this.keys;
        /* Teclado */
        s.left  = !!(k[65] || k[37]);
        s.right = !!(k[68] || k[39]);
        s.jump  = !!(k[87] || k[38]);
        s.down  = !!(k[83] || k[40]);
        /* Touch */
        if (this.touch.left) { s.left = true; }
        if (this.touch.right) { s.right = true; }
        if (this.touch.jump) { s.jump = true; }
        /* Gamepad */
        this.pollGamepad(s);
        return s;
    };

    InputSystem.prototype.pollGamepad = function (s) {
        if (this.gamepadIndex < 0 || typeof navigator === 'undefined' || !navigator.getGamepads) { return; }
        var pad = null;
        try {
            var pads = navigator.getGamepads();
            pad = pads[this.gamepadIndex] || null;
        } catch (ex) { return; }
        if (!pad) { return; }
        this.deviceType = 'gamepad';

        var axes = pad.axes || [];
        var btns = pad.buttons || [];
        function pressed(i) {
            var b = btns[i];
            if (!b) { return false; }
            if (typeof b === 'object') { return b.pressed || b.value > 0.5; }
            return b > 0.5;
        }
        /* Stick izquierdo + D-pad */
        var ax = axes.length > 0 ? axes[0] : 0;
        if (ax < -0.35 || pressed(GB.LEFT)) { s.left = true; this.engine.player.facing = -1; }
        if (ax > 0.35 || pressed(GB.RIGHT)) { s.right = true; this.engine.player.facing = 1; }
        if (pressed(GB.UP)) { s.jump = true; }
        if (pressed(GB.DOWN)) { s.down = true; }
        /* Botones A/B: interacción (detección de flanco) */
        if (pressed(GB.A) && !this._padA) { this.fireInteract(C.CLICK.SHORT); }
        this._padA = pressed(GB.A);
        if (pressed(GB.B) && !this._padB) { this.fireInteract(C.CLICK.LONG); }
        this._padB = pressed(GB.B);
        /* X: inventario, Y: chat, Start: pausa (flanco) */
        if (pressed(GB.X) && !this._padX) { this.engine.toggleInventory(); }
        this._padX = pressed(GB.X);
        if (pressed(GB.Y) && !this._padY) { this.engine.toggleChat(); }
        this._padY = pressed(GB.Y);
        if (pressed(GB.START) && !this._padStart) { this.engine.togglePause(); }
        this._padStart = pressed(GB.START);
    };

    /* Mantenimiento por frame: long-press de mouse/touch */
    InputSystem.prototype.frame = function (now) {
        if (this.pointer.down && !this.pointer.longFired &&
            now - this.pointer.downSince >= this._longPressMs) {
            this.pointer.longFired = true;
            this.fireInteract(C.CLICK.LONG);
        }
    };

    RD2D.InputSystem = InputSystem;

})(RD2D);
/* ============================================================
 * 13-renderer.js — Renderer canvas 2D con triple render wrap-X
 * Fondo (color/asset/ambiente día-noche+nubes+sol+luna),
 * bloques (textura o color primario), entidades (atlas 64x64),
 * lluvia/nieve, nombres y HUD-in-canvas ligero.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function Renderer(engine) {
        this.engine = engine;
        this.canvas = engine.canvas;
        this.ctx = engine.ctx;
        this.blockPx = C.ENGINE.BLOCK_PX;  /* px por bloque (auto-escala) */
        this.clouds = [];                  /* nubes decorativas */
        this._cloudSeed = 0;
        /* Pixel-art: sin suavizado (con todos los prefijos vendor) */
        RD2D.setImageSmoothing(this.ctx, false);
        this.initClouds();
    }

    Renderer.prototype.initClouds = function () {
        var i;
        this.clouds = [];
        for (i = 0; i < 6; i++) {
            this.clouds.push({
                x: Math.random() * 100,
                y: 2 + Math.random() * 10,
                speed: 0.01 + Math.random() * 0.02,
                scale: 0.8 + Math.random() * 0.6
            });
        }
    };

    /* Ajusta blockPx para que se vean ~30 bloques de ancho (mínimo 8px) */
    Renderer.prototype.autoScale = function () {
        var w = this.canvas.width;
        var target = Math.max(8, Math.min(48, Math.round(w / 30)));
        this.blockPx = target;
        this.engine.camera.resize(w, this.canvas.height, this.blockPx);
    };

    /* ---------- Fondo ---------- */
    Renderer.prototype.drawBackground = function () {
        var eng = this.engine, wld = eng.world, ctx = this.ctx;
        var W = this.canvas.width, H = this.canvas.height;
        var amb = wld.ambient;

        if (!amb) {
            /* Fondo estático: asset o color */
            var bgTex = wld.backgroundAssetId ? eng.textures.get(C.ASSET_TYPE.BACKGROUND + ':' + wld.backgroundAssetId) : null;
            if (bgTex && bgTex.ready && bgTex.img) {
                drawTiledOrStretched(ctx, bgTex.img, W, H);
            } else if (wld.backgroundAssetId) {
                var pt = bgTex ? bgTex.primary : null;
                ctx.fillStyle = pt ? cssColor(pt) : cssColor(wld.backgroundColor);
                ctx.fillRect(0, 0, W, H);
                if (bgTex && !bgTex.ready) { eng.textures.request(C.ASSET_TYPE.BACKGROUND, wld.backgroundAssetId); }
            } else {
                ctx.fillStyle = cssColor(wld.backgroundColor);
                ctx.fillRect(0, 0, W, H);
            }
            return;
        }

        /* Ambiente: cielo según hora del día */
        var sky = skyColor(wld.time);
        var grad = ctx.createLinearGradient ? ctx.createLinearGradient(0, 0, 0, H) : null;
        if (grad) {
            grad.addColorStop(0, sky.top);
            grad.addColorStop(1, sky.bottom);
            ctx.fillStyle = grad;
        } else {
            ctx.fillStyle = sky.top;
        }
        ctx.fillRect(0, 0, W, H);

        /* Sol / luna según ticks (0=amanecer... convención Minecraft-like) */
        var dayT = (wld.time % C.WORLD.TICKS_PER_DAY) / C.WORLD.TICKS_PER_DAY;
        var isDay = wld.time >= 0 && wld.time < 12000;
        var celestial = isDay ? eng.getSun() : eng.getMoon();
        var angle = dayT * Math.PI * 2 - Math.PI / 2;
        var cx = W / 2 + Math.cos(angle) * W * 0.42;
        var cy = H * 0.55 + Math.sin(angle) * H * 0.45;
        drawAsset(ctx, celestial, eng, isDay ? C.ASSET_TYPE.SUN : C.ASSET_TYPE.MOON, 0,
                  cx, cy, this.blockPx * 2, this.blockPx * 2);

        /* Nubes */
        var cloudType = isDay ? C.ASSET_TYPE.DAY_CLOUD : C.ASSET_TYPE.NIGHT_CLOUD;
        if (wld.weather === C.WEATHER.RAIN) { cloudType = C.ASSET_TYPE.RAIN_CLOUD; }
        var i, cl, px, py;
        for (i = 0; i < this.clouds.length; i++) {
            cl = this.clouds[i];
            cl.x += cl.speed;
            px = (cl.x % 40) * (W / 40);
            py = cl.y * (H / 26);
            drawAsset(ctx, null, eng, cloudType, 0, px, py,
                      this.blockPx * 2 * cl.scale, this.blockPx * 2 * cl.scale);
        }
    };

    /* ---------- Mundo (bloques) con triple render wrap-X ---------- */
    Renderer.prototype.drawWorld = function () {
        var eng = this.engine, wld = eng.world, ctx = this.ctx;
        var cam = eng.camera;
        var bp = this.blockPx;
        var range = cam.visibleRange();
        var x0 = range.x0, span = range.span, y0 = range.y0, y1 = range.y1;
        var x, y, wx, i, id, tex, drawX, sx, sy, copy;
        /* Offset de cámara normalizado para alinear con el rango x0 */
        var camX = U.mod(cam.x, wld.maxX);

        /* La ventana visible puede cruzar el borde: dibujamos hasta 3 copias */
        for (x = 0; x < span; x++) {
            wx = U.mod(x0 + x, wld.maxX);
            sx = (x0 + x) * bp - camX * bp; /* posición de pantalla con cam aplicada */
            /* Copias del mundo en ±maxX para continuidad visual */
            for (copy = -1; copy <= 1; copy++) {
                drawX = sx + copy * wld.maxX * bp;
                if (drawX > this.canvas.width || drawX + bp < 0) { continue; }
                for (y = y0; y <= y1; y++) {
                    id = wld.getBlock(wx, y);
                    if (id === 0) { continue; }
                    tex = eng.textures.get(C.ASSET_TYPE.BLOCK + ':' + id);
                    sy = y * bp - cam.y * bp;
                    if (!tex || !tex.ready) {
                        /* Aún sin textura: color primario si se conoce, gris si no */
                        if (tex && tex.primary) {
                            ctx.fillStyle = cssColor(tex.primary);
                            ctx.fillRect(drawX, sy, bp, bp);
                        } else {
                            ctx.fillStyle = '#9E9E9E';
                            ctx.fillRect(drawX, sy, bp, bp);
                        }
                        if (tex) { eng.textures.request(C.ASSET_TYPE.BLOCK, id); }
                    } else if (tex.failed || !tex.img) {
                        ctx.fillStyle = (tex.primary ? cssColor(tex.primary) : '#9E9E9E');
                        ctx.fillRect(drawX, sy, bp, bp);
                    } else {
                        ctx.drawImage(tex.img, 0, 0, tex.img.width, tex.img.height, drawX, sy, bp, bp);
                    }
                }
            }
        }
    };

    /* ---------- Entidades ---------- */
    Renderer.prototype.drawEntities = function () {
        var eng = this.engine, wld = eng.world, ctx = this.ctx;
        var now = eng._now || Date.now();
        var bp = this.blockPx;
        var cam = eng.camera;
        var eq = C.ENGINE.ENTITY_QUAD_PX;
        var ents = eng.entities, i, e, tex, quad, sx, sy, syBase, size, copy, drawX, yOff;
        var list = [];
        /* Jugador local primero en la lista */
        list.push(eng.player);
        for (i = 0; i < ents.length; i++) { list.push(ents[i]); }

        for (i = 0; i < list.length; i++) {
            e = list[i];
            if (!e.assetId) { continue; }
            tex = eng.textures.get(C.ASSET_TYPE.ENTITY + ':' + e.assetId);
            if (!tex || !tex.ready || !tex.img) {
                if (tex) { eng.textures.request(C.ASSET_TYPE.ENTITY, e.assetId); }
                continue;
            }
            quad = e.quad(now);
            size = bp * 2; /* cuadrante 32px = 2 bloques */
            /* Respiración en reposo: baja muy poco y vuelve (px del cuadrante) */
            yOff = e.breatheOffset(now) * (size / eq);
            var camX2 = U.mod(cam.x, wld.maxX);
            sx = (e.x - camX2) * bp;
            syBase = (e.y - cam.y) * bp;
            sy = syBase + yOff;
            for (copy = -1; copy <= 1; copy++) {
                drawX = sx + copy * wld.maxX * bp;
                if (drawX > this.canvas.width || drawX + size < 0) { continue; }
                /* Cuadrante del atlas con espejo horizontal si mira a la izquierda */
                var qy = Math.floor(quad / 2) * eq;          /* 0 o 32 */
                var qx = (quad % 2) * eq;                   /* 0 o 32 */
                if (e.facing === 1) {
                    ctx.drawImage(tex.img, qx, qy, eq, eq, drawX, sy, size, size);
                } else {
                    /* Espejo horizontal: trasladar + scale(-1,1) */
                    ctx.save();
                    ctx.translate(drawX + size, sy);
                    ctx.scale(-1, 1);
                    ctx.drawImage(tex.img, qx, qy, eq, eq, 0, 0, size, size);
                    ctx.restore();
                }
                /* Ítem en mano dibujado en la coordenada de mano del frame */
                this.drawHandItem(e, tex, quad, drawX, sy, size, now);
                /* Nombre de la entidad (sin offset de respiración) */
                if (e.name && e.name.length > 0) {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.font = '10px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.fillText(e.name, drawX + size / 2, syBase - 4);
                    ctx.textAlign = 'left';
                }
            }
        }
    };

    /* Dibuja el ítem de la hotbar en la mano del cuadrante activo.
     * Mientras se interactúa, el ítem ROTA alrededor de la mano. */
    Renderer.prototype.drawHandItem = function (e, tex, quad, drawX, sy, size, now) {
        var eng = this.engine;
        var itemId = (e === eng.player) ? eng.player.itemInHand() : 0;
        if (!itemId) { return; }
        var handPt = quad === 0 ? RD2D.HAND_POINTS.REST :
                     quad === 1 ? RD2D.HAND_POINTS.WALK :
                     quad === 2 ? RD2D.HAND_POINTS.JUMP : RD2D.HAND_POINTS.JUMP_WALK;
        var hx = handPt.x / 32, hy = handPt.y / 32;
        if (e.facing === -1) { hx = 1 - hx; }
        var itex = eng.textures.get(C.ASSET_TYPE.ITEM + ':' + itemId);
        if (!itex || !itex.ready || !itex.img) {
            if (itex) { eng.textures.request(C.ASSET_TYPE.ITEM, itemId); }
            return;
        }
        var s = size / 2;
        var cx = drawX + hx * size, cy = sy + hy * size;
        var angle = e.itemAngle(now);
        if (angle) {
            /* Ítem rotando durante el uso (espejo del giro al mirar izq.) */
            this.ctx.save();
            this.ctx.translate(cx, cy);
            this.ctx.rotate(e.facing === 1 ? angle : -angle);
            this.ctx.drawImage(itex.img, -s / 2, -s / 2, s, s);
            this.ctx.restore();
        } else {
            this.ctx.drawImage(itex.img, cx - s / 2, cy - s / 2, s, s);
        }
    };

    /* ---------- Clima ---------- */
    Renderer.prototype.drawWeather = function () {
        var wld = this.engine.world, ctx = this.ctx;
        var W = this.canvas.width, H = this.canvas.height;
        if (wld.weather === C.WEATHER.RAIN) {
            ctx.strokeStyle = 'rgba(160,190,255,0.5)';
            ctx.lineWidth = 1;
            var i, x, y;
            ctx.beginPath();
            for (i = 0; i < 60; i++) {
                x = (i * 97 + (Date.now() / 5)) % W;
                y = (i * 131 + (Date.now() / 3)) % H;
                ctx.moveTo(x, y);
                ctx.lineTo(x - 2, y + 8);
            }
            ctx.stroke();
        } else if (wld.weather === C.WEATHER.SNOW) {
            ctx.fillStyle = 'rgba(255,255,255,0.8)';
            var j, sx, sy2;
            for (j = 0; j < 50; j++) {
                sx = (j * 113 + Math.sin(Date.now() / 900 + j) * 18) % W;
                sy2 = (j * 79 + (Date.now() / 8)) % H;
                if (sx < 0) { sx += W; }
                if (sy2 < 0) { sy2 += H; }
                ctx.fillRect(sx, sy2, 2, 2);
            }
        }
    };

    /* ---------- Frame completo ---------- */
    Renderer.prototype.render = function () {
        var ctx = this.ctx;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.drawBackground();
        this.drawWorld();
        this.drawEntities();
        this.drawWeather();
    };

    /* ---------- Helpers ---------- */
    function cssColor(c) {
        function h2(n) { var s = (n & 255).toString(16); return s.length < 2 ? '0' + s : s; }
        return '#' + h2(c.r) + h2(c.g) + h2(c.b);
    }

    function drawTiledOrStretched(ctx, img, W, H) {
        if (img.width >= W) {
            ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, W, H);
        } else {
            var x;
            for (x = 0; x < W; x += img.width) {
                ctx.drawImage(img, x, 0);
            }
        }
    }

    function drawAsset(ctx, tex, eng, type, id, x, y, w, h) {
        if (tex && tex.ready && tex.img) {
            ctx.drawImage(tex.img, x - w / 2, y - h / 2, w, h);
            return;
        }
        if (!tex && eng) {
            /* Registrar on-demand y pedir carga (no disponible en setup inicial) */
        }
    }

    function skyColor(time) {
        /* Transiciones: 0-1000 amanecer, 1000-11000 día, 11000-13000 atardecer, 13000+ noche */
        var t = ((time % 24000) + 24000) % 24000;
        var day = { top: '#4A90E2', bottom: '#87CEEB' };
        var night = { top: '#0A0E2A', bottom: '#1C2B5A' };
        var dawn = { top: '#E8865A', bottom: '#F7C873' };
        var mixTo, k;
        function mix(a, b, kk) {
            function pa(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }
            var ca = pa(a), cb = pa(b), i, out = [];
            for (i = 0; i < 3; i++) { out[i] = Math.round(ca[i] + (cb[i] - ca[i]) * kk); }
            function h2(n) { var s = out[i].toString(16); return ''; }
            function hx(n) { var s = (n & 255).toString(16); return s.length < 2 ? '0' + s : s; }
            return '#' + hx(out[0]) + hx(out[1]) + hx(out[2]);
        }
        if (t < 1000) { return { top: mix(night.top, dawn.top, t / 1000), bottom: mix(night.bottom, dawn.bottom, t / 1000) }; }
        if (t < 2000) { return { top: mix(dawn.top, day.top, (t - 1000) / 1000), bottom: mix(dawn.bottom, day.bottom, (t - 1000) / 1000) }; }
        if (t < 11000) { return day; }
        if (t < 13000) { return { top: mix(day.top, night.top, (t - 11000) / 2000), bottom: mix(day.bottom, night.bottom, (t - 11000) / 2000) }; }
        return night;
    }

    RD2D.Renderer = Renderer;
    RD2D.skyColor = skyColor;

})(RD2D);
/* ============================================================
 * 14-hud.js — HUD DOM sobre el canvas
 * - Arriba izquierda: vida (corazones), rubíes, XP
 * - Arriba centro: botones Chat y Pausa
 * - Abajo centro: hotbar minimalista de 1 slot + botón inventario
 * - Panel de inventario de 25 slots
 * - Chat, pausa y controles táctiles según dispositivo
 * Todo el HUD es DOM (fuera del canvas), el juego va en canvas.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function Hud(engine) {
        this.engine = engine;
        this.el = null;           /* contenedor raíz del HUD */
        this.btns = {};           /* referencias DOM */
        this.invOpen = false;
        this.chatOpen = false;
        this.pauseOpen = false;
        this.chatLines = [];
        this.maxChatLines = 8;
        this._shownHealth = -2;
        this._shownRubies = -1;
    }

    /* Estilos básicos inline (CSS text) inyectados una sola vez */
    var STYLE_ID = 'rd2d-hud-style';
    function injectStyles() {
        if (document.getElementById(STYLE_ID)) { return; }
        var st = document.createElement('style');
        st.type = 'text/css';
        st.id = STYLE_ID;
        var css = '' +
        '#rd2d-root .rd2d-hud{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;font-family:sans-serif;user-select:none;-webkit-user-select:none;}' +
        '#rd2d-root .rd2d-stats{position:absolute;left:6px;top:6px;color:#fff;text-shadow:1px 1px 0 #000;font-size:14px;line-height:1.5;pointer-events:none;}' +
        '#rd2d-root .rd2d-hearts{letter-spacing:1px;}' +
        '#rd2d-root .rd2d-topbtns{position:absolute;left:50%;top:6px;transform:translateX(-50%);-webkit-transform:translateX(-50%);pointer-events:auto;}' +
        '#rd2d-root .rd2d-btn{display:inline-block;pointer-events:auto;cursor:pointer;background:rgba(30,30,30,0.75);color:#fff;border:2px solid #888;border-radius:6px;padding:4px 12px;margin:0 3px;font-size:13px;}' +
        '#rd2d-root .rd2d-hotbar{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);-webkit-transform:translateX(-50%);pointer-events:auto;text-align:center;}' +
        '#rd2d-root .rd2d-slot{display:inline-block;vertical-align:middle;width:44px;height:44px;background:rgba(0,0,0,0.55);border:2px solid #ccc;border-radius:4px;position:relative;}' +
        '#rd2d-root .rd2d-slot img{width:100%;height:100%;image-rendering:pixelated;}' +
        '#rd2d-root .rd2d-inv-btn{display:inline-block;vertical-align:middle;margin-left:8px;cursor:pointer;background:rgba(30,30,30,0.75);color:#fff;border:2px solid #888;border-radius:6px;padding:10px 12px;font-size:13px;pointer-events:auto;}' +
        '#rd2d-root .rd2d-touch{position:absolute;bottom:70px;left:0;right:0;pointer-events:none;}' +
        '#rd2d-root .rd2d-tbtn{position:absolute;width:56px;height:56px;border-radius:28px;background:rgba(255,255,255,0.25);border:2px solid rgba(255,255,255,0.6);color:#fff;font-size:20px;text-align:center;line-height:52px;pointer-events:auto;}' +
        '#rd2d-root .rd2d-tbtn-left{left:14px;bottom:14px;}' +
        '#rd2d-root .rd2d-tbtn-right{left:84px;bottom:14px;}' +
        '#rd2d-root .rd2d-tbtn-jump{right:14px;bottom:14px;}' +
        '#rd2d-root .rd2d-panel{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);-webkit-transform:translate(-50%,-50%);background:rgba(20,20,26,0.94);border:2px solid #666;border-radius:10px;color:#fff;padding:14px;pointer-events:auto;max-width:90%;max-height:80%;overflow:auto;}' +
        '#rd2d-root .rd2d-inv-grid{display:block;}' +
        '#rd2d-root .rd2d-inv-slot{display:inline-block;width:44px;height:44px;margin:2px;background:rgba(255,255,255,0.08);border:2px solid #555;border-radius:4px;vertical-align:middle;cursor:pointer;position:relative;}' +
        '#rd2d-root .rd2d-inv-slot.sel{border-color:#FFD700;}' +
        '#rd2d-root .rd2d-inv-slot img{width:100%;height:100%;image-rendering:pixelated;}' +
        '#rd2d-root .rd2d-inv-slot .n{position:absolute;right:2px;bottom:0;color:#fff;font-size:11px;text-shadow:1px 1px 0 #000;}' +
        '#rd2d-root .rd2d-inv-close{margin-top:8px;text-align:center;}' +
        '#rd2d-root .rd2d-chatlog{position:absolute;left:6px;bottom:64px;color:#fff;font-size:12px;text-shadow:1px 1px 0 #000;pointer-events:none;max-width:60%;}' +
        '#rd2d-root .rd2d-chatlog .ln{background:rgba(0,0,0,0.35);padding:1px 6px;margin-top:1px;border-radius:3px;}' +
        '#rd2d-root .rd2d-chatbox{position:absolute;left:6px;bottom:64px;right:120px;pointer-events:auto;}' +
        '#rd2d-root .rd2d-chatbox input{width:100%;box-sizing:border-box;padding:6px 8px;border-radius:6px;border:2px solid #888;background:rgba(0,0,0,0.7);color:#fff;font-size:14px;}' +
        '#rd2d-root .rd2d-pausebox{text-align:center;min-width:220px;}' +
        '#rd2d-root .rd2d-pausebox .tt{font-size:18px;margin-bottom:12px;}' +
        '#rd2d-root .rd2d-hidden{display:none !important;visibility:hidden !important;}' +
        '@media (max-width:640px){#rd2d-root .rd2d-stats{font-size:12px;}}';
        if (st.styleSheet) { st.styleSheet.cssText = css; }  /* IE */
        else { st.appendChild(document.createTextNode(css)); }
        document.getElementsByTagName('head')[0].appendChild(st);
    }

    /* ---------- Construcción del HUD ---------- */
    Hud.prototype.build = function () {
        var self = this;
        injectStyles();
        var root = self.engine.container;
        self.el = document.createElement('div');
        self.el.className = 'rd2d-hud';
        root.appendChild(self.el);

        /* --- Stats (vida, rubíes, xp) --- */
        var stats = document.createElement('div');
        stats.className = 'rd2d-stats';
        stats.innerHTML =
            '<div class="rd2d-hearts" id="rd2d-hearts"></div>' +
            '<div id="rd2d-rubies"></div>' +
            '<div id="rd2d-xp" style="font-size:12px;color:#7FFF7F"></div>';
        self.el.appendChild(stats);
        self.btns.hearts = stats.getElementsByTagName('div')[0];
        self.btns.rubies = stats.getElementsByTagName('div')[1];
        self.btns.xp = stats.getElementsByTagName('div')[2];

        /* --- Botones superiores: chat y pausa --- */
        var top = document.createElement('div');
        top.className = 'rd2d-topbtns';
        top.innerHTML = '<span class="rd2d-btn" id="rd2d-chat-btn">Chat</span>' +
                        '<span class="rd2d-btn" id="rd2d-pause-btn">Pausa</span>';
        self.el.appendChild(top);
        self.btns.chat = document.getElementById('rd2d-chat-btn');
        self.btns.pause = document.getElementById('rd2d-pause-btn');
        RD2D.onEvent(self.btns.chat, 'click', function () { self.engine.toggleChat(); });
        RD2D.onEvent(self.btns.pause, 'click', function () { self.engine.togglePause(); });

        /* --- Hotbar minimalista: 1 slot + botón inventario --- */
        var hot = document.createElement('div');
        hot.className = 'rd2d-hotbar';
        hot.innerHTML = '<span class="rd2d-slot" id="rd2d-hand-slot"><img alt=""></span>' +
                        '<span class="rd2d-inv-btn" id="rd2d-inv-btn">Inventario</span>';
        self.el.appendChild(hot);
        self.btns.handSlot = document.getElementById('rd2d-hand-slot');
        self.btns.invBtn = document.getElementById('rd2d-inv-btn');
        self.btns.handImg = self.btns.handSlot.getElementsByTagName('img')[0];
        RD2D.onEvent(self.btns.invBtn, 'click', function () { self.engine.toggleInventory(); });
        RD2D.onEvent(self.btns.handSlot, 'click', function () { self.engine.toggleInventory(); });

        /* --- Chat log + input --- */
        var log = document.createElement('div');
        log.className = 'rd2d-chatlog';
        self.el.appendChild(log);
        self.btns.chatLog = log;

        var chatbox = document.createElement('div');
        chatbox.className = 'rd2d-chatbox rd2d-hidden';
        chatbox.innerHTML = '<input type="text" maxlength="120" placeholder="Escribe un mensaje...">';
        self.el.appendChild(chatbox);
        self.btns.chatInput = chatbox.getElementsByTagName('input')[0];
        RD2D.onEvent(self.btns.chatInput, 'keydown', function (e) {
            var k = e.keyCode || e.which;
            if (k === 13) {
                var v = self.btns.chatInput.value;
                if (U.trim(v).length > 0) { self.engine.sendChat(v); }
                self.btns.chatInput.value = '';
                self.engine.toggleChat();
                U.preventDefault(e);
            }
            if (k === 27) { self.engine.toggleChat(); }
            e.stopPropagation ? e.stopPropagation() : (e.cancelBubble = true);
        });

        /* --- Panel de inventario (25 slots) --- */
        self.buildInventoryPanel();

        /* --- Panel de pausa --- */
        self.buildPausePanel();

        /* --- Botones táctiles si el dispositivo es móvil --- */
        if (self.engine.input.deviceType === 'mobile') { self.buildTouchControls(); }

        self.updateStats(true);
        self.updateHotbar(true);
        return self;
    };

    Hud.prototype.buildInventoryPanel = function () {
        var self = this;
        var panel = document.createElement('div');
        panel.className = 'rd2d-panel rd2d-hidden';
        var html = '<div style="text-align:center;margin-bottom:8px">Inventario</div><div class="rd2d-inv-grid">';
        var i;
        for (i = 0; i < C.WORLD.INVENTORY_SIZE; i++) {
            html += '<span class="rd2d-inv-slot" data-idx="' + i + '"><img alt=""><span class="n"></span></span>';
        }
        html += '</div><div class="rd2d-inv-close"><span class="rd2d-btn" id="rd2d-inv-close-btn">Cerrar</span></div>';
        panel.innerHTML = html;
        self.el.appendChild(panel);
        self.btns.invPanel = panel;
        self.btns.invSlots = panel.getElementsByTagName('span');
        var slots = panel.getElementsByTagName('span'), j;
        function clickSlot(e) {
            var t = RD2D.eventTarget(e);
            var idx = parseInt(t.getAttribute('data-idx'), 10);
            if (!isNaN(idx)) { self.engine.selectHandItem(idx); }
            U.preventDefault(e);
        }
        for (j = 0; j < slots.length; j++) {
            if (slots[j].className === 'rd2d-inv-slot') {
                RD2D.onEvent(slots[j], 'click', clickSlot);
            }
        }
        RD2D.onEvent(document.getElementById('rd2d-inv-close-btn'), 'click', function () {
            self.engine.toggleInventory();
        });
    };

    Hud.prototype.buildPausePanel = function () {
        var self = this;
        var panel = document.createElement('div');
        panel.className = 'rd2d-panel rd2d-hidden rd2d-pausebox';
        panel.innerHTML = '<div class="tt">Pausa</div>' +
            '<div><span class="rd2d-btn" id="rd2d-resume-btn">Reanudar</span></div>';
        self.el.appendChild(panel);
        self.btns.pausePanel = panel;
        RD2D.onEvent(document.getElementById('rd2d-resume-btn'), 'click', function () {
            self.engine.togglePause();
        });
    };

    Hud.prototype.buildTouchControls = function () {
        var self = this;
        var t = document.createElement('div');
        t.className = 'rd2d-touch';
        t.innerHTML = '<span class="rd2d-tbtn rd2d-tbtn-left">&#9664;</span>' +
                      '<span class="rd2d-tbtn rd2d-tbtn-right">&#9654;</span>' +
                      '<span class="rd2d-tbtn rd2d-tbtn-jump">&#8679;</span>';
        self.el.appendChild(t);
        var btns = t.getElementsByTagName('span');
        self.engine.input.registerTouchButton('left', btns[0]);
        self.engine.input.registerTouchButton('right', btns[1]);
        self.engine.input.registerTouchButton('jump', btns[2]);
    };

    /* ---------- Actualizaciones ---------- */
    Hud.prototype.updateStats = function (force) {
        var p = this.engine.player;
        var h = p.health, r = p.rubies;
        if (force || h !== this._shownHealth) {
            this._shownHealth = h;
            var html = '';
            if (h < 0) {
                html = '<span title="Inmortal">&#8734;</span>';
            } else {
                var hearts = Math.ceil(h / 10), i;
                if (hearts > 10) { hearts = 10; }
                for (i = 0; i < hearts; i++) { html += '&#9829;'; }
                var empty = 10 - hearts;
                for (i = 0; i < empty; i++) { html += '<span style="opacity:.35">&#9829;</span>'; }
            }
            this.btns.hearts.innerHTML = html;
        }
        if (force || r !== this._shownRubies) {
            this._shownRubies = r;
            var rubyTex = this.engine.getRuby();
            var rubyImg = (rubyTex && rubyTex.ready && rubyTex.img) ? rubyTex.img.src : '';
            this.btns.rubies.innerHTML = (rubyImg ? '<img src="' + rubyImg + '" style="width:14px;height:14px;vertical-align:-2px" alt="R"> ' : 'R: ') +
                r + ' <span style="font-size:12px;opacity:.85">rubíes</span>';
        }
        this.btns.xp.innerHTML = (p.xpLevel > 0 || p.xpPercent > 0) ? ('Nivel ' + p.xpLevel + ' · ' + p.xpPercent + '%') : '';
    };

    Hud.prototype.updateHotbar = function (force) {
        var self = this, eng = self.engine;
        var itemId = eng.player.itemInHand();
        var tex = eng.textures.get(C.ASSET_TYPE.ITEM + ':' + itemId);
        if (tex && tex.ready && tex.img) {
            if (self.btns.handImg.src !== tex.img.src) { self.btns.handImg.src = tex.img.src; }
        } else {
            self.btns.handImg.src = '';
            self.btns.handImg.removeAttribute ? self.btns.handImg.removeAttribute('src') : (self.btns.handImg.src = '');
            if (tex) { eng.textures.request(C.ASSET_TYPE.ITEM, itemId); }
        }
        /* Refrescar panel de inventario si está abierto */
        if (self.invOpen) { self.refreshInventoryPanel(); }
    };

    Hud.prototype.refreshInventoryPanel = function () {
        var self = this, eng = self.engine;
        var slots = self.btns.invPanel.getElementsByTagName('span'), i, el, itemId, tex, img, cnt;
        for (i = 0; i < slots.length; i++) {
            el = slots[i];
            if (el.className.indexOf('rd2d-inv-slot') < 0) { continue; }
            var idx = parseInt(el.getAttribute('data-idx'), 10);
            if (isNaN(idx)) { continue; }
            itemId = eng.player.inventory[idx] || 0;
            img = el.getElementsByTagName('img')[0];
            cnt = el.getElementsByTagName('span')[0];
            tex = itemId ? eng.textures.get(C.ASSET_TYPE.ITEM + ':' + itemId) : null;
            if (tex && tex.ready && tex.img) {
                if (img.src !== tex.img.src) { img.src = tex.img.src; }
                img.style.display = '';
            } else {
                img.src = '';
                img.style.display = 'none';
                if (tex) { eng.textures.request(C.ASSET_TYPE.ITEM, itemId); }
            }
            if (cnt) { cnt.innerHTML = idx === eng.player.handIndex ? '&#9998;' : ''; }
            el.className = 'rd2d-inv-slot' + (idx === eng.player.handIndex ? ' sel' : '');
        }
    };

    /* ---------- Paneles: abrir / cerrar ---------- */
    Hud.prototype.showInventory = function (open) {
        this.invOpen = open;
        if (open) { this.refreshInventoryPanel(); }
        this.btns.invPanel.className = 'rd2d-panel' + (open ? '' : ' rd2d-hidden');
    };

    Hud.prototype.showChat = function (open) {
        this.chatOpen = open;
        this.btns.chatInput.parentNode.className = 'rd2d-chatbox' + (open ? '' : ' rd2d-hidden');
        if (open) {
            try { this.btns.chatInput.focus(); } catch (ex) {}
        }
    };

    Hud.prototype.showPause = function (open) {
        this.pauseOpen = open;
        this.btns.pausePanel.className = 'rd2d-panel rd2d-pausebox' + (open ? '' : ' rd2d-hidden');
    };

    /* ---------- Chat log ---------- */
    Hud.prototype.addChatLine = function (text) {
        var line = document.createElement('div');
        line.className = 'ln';
        line.innerHTML = U.escapeHTML(text);
        this.btns.chatLog.appendChild(line);
        this.chatLines.push(text);
        while (this.chatLines.length > this.maxChatLines) {
            this.chatLines.shift();
            if (this.btns.chatLog.firstChild) { this.btns.chatLog.removeChild(this.btns.chatLog.firstChild); }
        }
    };

    RD2D.Hud = Hud;

})(RD2D);
/* ============================================================
 * 15-interact.js — Interacción con línea de visión
 * Rango máximo 4 bloques; raycast DDA de oclusión para bloques
 * y entidades (un bloque sólido interpuesto bloquea ambas).
 * Devuelve el objetivo (bloque o entidad) bajo el puntero o el
 * frente del jugador según dispositivo.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    var RANGE = C.ENGINE.INTERACT_RANGE;

    function InteractSystem(engine) {
        this.engine = engine;
    }

    /* Distancia con wrap del centro del jugador al centro del objetivo */
    InteractSystem.prototype.inRange = function (px, py, tx, ty) {
        var wld = this.engine.world;
        return U.distWrapX(px, py, tx, ty, wld.maxX) <= RANGE + 0.001;
    };

    /* ¿El objetivo (bloque o entidad) está ocluido por bloques sólidos? */
    InteractSystem.prototype.isOccluded = function (px, py, tx, ty) {
        var wld = this.engine.world;
        return !wld.lineOfSight(px, py, tx, ty);
    };

    /* Valida un objetivo completo: rango + oclusión */
    InteractSystem.prototype.validate = function (px, py, tx, ty) {
        return {
            inRange: this.inRange(px, py, tx, ty),
            occluded: this.isOccluded(px, py, tx, ty)
        };
    };

    /* Objetivo bajo coordenadas de mundo (puntero). Devuelve:
     * { type: 'block'|'entity'|null, x, y, entity, inRange, occluded } */
    InteractSystem.prototype.targetAt = function (wx, wy) {
        var eng = this.engine, wld = eng.world;
        var p = eng.player;
        var pcx = p.x + 0.36, pcy = p.y + 0.84; /* centro aproximado del jugador */

        /* 1) Entidad bajo el punto (excluyendo al jugador local).
         *    La distancia se mide al PUNTO MÁS CERCANO del rect de la
         *    entidad (no al centro), como en Minecraft. */
        var best = null, bestDist = Infinity, i, e, hr, nx, ny, cx, cy, d;
        for (i = 0; i < eng.entities.length; i++) {
            e = eng.entities[i];
            hr = e.hitRect();
            if (wx >= hr.x && wx <= hr.x + hr.w && wy >= hr.y && wy <= hr.y + hr.h) {
                nx = U.clamp(pcx, hr.x, hr.x + hr.w);
                ny = U.clamp(pcy, hr.y, hr.y + hr.h);
                d = U.distWrapX(pcx, pcy, nx, ny, wld.maxX);
                if (d < bestDist) { bestDist = d; best = e; }
            }
        }
        if (best) {
            hr = best.hitRect();
            /* Oclusión: raycast del jugador al centro del rect */
            var okE = this.validate(pcx, pcy, hr.x + hr.w / 2, hr.y + hr.h / 2);
            /* Rango: distancia al PUNTO MÁS CERCANO del rect (bestDist) */
            return { type: 'entity', entity: best, x: best.x, y: best.y,
                     inRange: bestDist <= RD2D.INTERACT_RANGE + 0.001,
                     occluded: okE.occluded };
        }

        /* 2) Bloque bajo el punto */
        var bx = Math.floor(wx), by = Math.floor(wy);
        var id = wld.getBlock(bx, by);
        if (id !== 0) {
            var vB = this.validate(pcx, pcy, bx + 0.5, by + 0.5);
            return { type: 'block', id: id, x: bx, y: by, inRange: vB.inRange, occluded: vB.occluded };
        }
        return { type: null, x: wx, y: wy, inRange: this.inRange(pcx, pcy, wx, wy), occluded: false };
    };

    /* Ejecuta la interacción desde el input (clic/touch/botón).
     * clickType: 0x01 corto | 0x02 prolongado (protocolo) */
    InteractSystem.prototype.execute = function (clickType) {
        var eng = this.engine;
        var wp = eng.input.pointerWorld();
        var t = this.targetAt(wp.x, wp.y);
        var p = eng.player;
        var allowed = t.type !== null && t.inRange && !t.occluded;
        if (allowed) {
            p.playUse(Date.now(), 350);
        }
        /* Siempre emitimos el evento para que la capa de red decida */
        eng.emit('interact', {
            clickType: clickType,
            targetType: t.type,
            x: t.type === 'block' ? t.x : Math.floor(t.x),
            y: t.type === 'block' ? t.y : Math.floor(t.y),
            entityWorldId: t.type === 'entity' ? t.entity.worldId : 0,
            inRange: t.inRange,
            occluded: t.occluded,
            allowed: allowed
        });
        return allowed;
    };

    /* Interacción por gamepad sin puntero: objetivo delante del jugador */
    InteractSystem.prototype.frontTarget = function () {
        var eng = this.engine, wld = eng.world, p = eng.player;
        var fx = p.x + (p.facing === 1 ? 1 : -1);
        fx = U.mod(fx, wld.maxX);
        var fy = Math.floor(p.y + 0.8);
        return this.targetAt(fx + 0.5, fy + 0.5);
    };

    RD2D.InteractSystem = InteractSystem;
    RD2D.INTERACT_RANGE = RANGE;

})(RD2D);
/* ============================================================
 * 16-uiframe.js — UI modulares del protocolo (UIDatapacket)
 * ModalUI (confirmación), SimpleUI (botones), CustomUI
 * (texto/imagen/checks/inputs/botones). Render 100% DOM ES3.
 * Respuestas serializables con BinaryWriter para la red.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function UIFrame(engine) {
        this.engine = engine;
        this.el = null;
        this.current = null;   /* { type, data } */
        this._cb = null;
    }

    UIFrame.prototype.isOpen = function () { return !!this.current; };

    /* Muestra una UI del protocolo. ui = {type, data}; cb(respuesta) */
    UIFrame.prototype.show = function (ui, cb) {
        /* Cerrar la UI anterior SIN tocar current (recién asignado) */
        if (this.el && this.el.parentNode) { this.el.parentNode.removeChild(this.el); }
        this.el = null;
        this.current = ui;
        this._cb = cb || null;
        this._render();
        return this;
    };

    UIFrame.prototype.close = function (sendClose) {
        if (!this.current) { return; }
        this.current = null;
        if (this.el && this.el.parentNode) { this.el.parentNode.removeChild(this.el); }
        this.el = null;
        if (sendClose && this._cb) { this._cb(null); }
        this._cb = null;
    };

    UIFrame.prototype._render = function () {
        var self = this;
        var ui = self.current;
        if (!ui) { return; }

        var panel = document.createElement('div');
        panel.className = 'rd2d-panel';
        panel.style.width = '280px';
        var html = '', i;

        if (ui.type === C.UI_TYPE.MODAL) {
            var d = ui.data;
            html = '<div style="font-size:16px;margin-bottom:8px">' + U.escapeHTML(d.title) + '</div>' +
                   '<div style="margin-bottom:12px">' + U.escapeHTML(d.content) + '</div>' +
                   '<div style="text-align:center">' +
                   '<span class="rd2d-btn rd2d-modal-no">' + U.escapeHTML(d.negative) + '</span> ' +
                   '<span class="rd2d-btn rd2d-modal-yes">' + U.escapeHTML(d.positive) + '</span></div>';
        } else if (ui.type === C.UI_TYPE.SIMPLE) {
            var s = ui.data;
            html = '<div style="font-size:16px;margin-bottom:8px">' + U.escapeHTML(s.title) + '</div>' +
                   '<div style="margin-bottom:12px">' + U.escapeHTML(s.content) + '</div>';
            for (i = 0; i < s.buttons.length; i++) {
                html += '<div style="margin:4px 0"><span class="rd2d-btn rd2d-simple-btn" data-i="' + i + '">' +
                        U.escapeHTML(s.buttons[i]) + '</span></div>';
            }
        } else if (ui.type === C.UI_TYPE.CUSTOM) {
            var cu = ui.data;
            html = '<div style="font-size:16px;margin-bottom:8px">' + U.escapeHTML(cu.title) + '</div>';
            var el, k;
            self._inputs = {};
            self._checks = {};
            for (i = 0; i < cu.elements.length; i++) {
                el = cu.elements[i];
                if (el.type === C.UI_ELEMENT.TEXT) {
                    html += '<div style="margin:6px 0">' + U.escapeHTML(el.text) + '</div>';
                } else if (el.type === C.UI_ELEMENT.IMAGE) {
                    html += '<div style="margin:6px 0"><img class="rd2d-ui-img" data-asset="' + el.assetId + '" alt=""></div>';
                } else if (el.type === C.UI_ELEMENT.BUTTON) {
                    html += '<div style="margin:4px 0"><span class="rd2d-btn rd2d-custom-btn" data-i="' + i + '">' +
                            U.escapeHTML(el.text) + '</span></div>';
                } else if (el.type === C.UI_ELEMENT.CHECK) {
                    html += '<div style="margin:6px 0">';
                    for (k = 0; k < el.options.length; k++) {
                        html += '<label style="display:block"><input type="' + (el.single ? 'radio' : 'checkbox') +
                                '" class="rd2d-check" data-el="' + i + '" data-k="' + k + '"> ' +
                                U.escapeHTML(el.options[k]) + '</label>';
                    }
                    html += '</div>';
                } else if (el.type === C.UI_ELEMENT.INPUT) {
                    html += '<div style="margin:6px 0"><div>' + U.escapeHTML(el.text) + '</div>' +
                            '<input type="text" class="rd2d-ui-input" data-el="' + i + '" placeholder="' +
                            U.escapeHTML(el.placeholder) + '" value="' + U.escapeHTML(el.def) + '"></div>';
                }
            }
            html += '<div style="margin-top:10px;text-align:center"><span class="rd2d-btn rd2d-custom-send">Enviar</span></div>';
        }

        panel.innerHTML = html;
        self.engine.container.appendChild(panel);
        self.el = panel;

        /* --- Bindings --- */
        function q(cls) {
            var all = panel.getElementsByTagName('span'), out = [], i;
            for (i = 0; i < all.length; i++) {
                if (all[i].className.indexOf(cls) >= 0) { out.push(all[i]); }
            }
            return out;
        }

        if (ui.type === C.UI_TYPE.MODAL) {
            RD2D.onEvent(q('rd2d-modal-yes')[0], 'click', function () {
                self._respond({ type: C.UI_RESPONSE.MODAL, positive: true });
            });
            RD2D.onEvent(q('rd2d-modal-no')[0], 'click', function () {
                self._respond({ type: C.UI_RESPONSE.MODAL, positive: false });
            });
        } else if (ui.type === C.UI_TYPE.SIMPLE) {
            var btns = q('rd2d-simple-btn'), j;
            for (j = 0; j < btns.length; j++) {
                (function (b) {
                    RD2D.onEvent(b, 'click', function () {
                        self._respond({ type: C.UI_RESPONSE.SIMPLE, button: b.innerHTML });
                    });
                })(btns[j]);
            }
        } else if (ui.type === C.UI_TYPE.CUSTOM) {
            var cbs = q('rd2d-custom-btn'), m;
            for (m = 0; m < cbs.length; m++) {
                (function (b) {
                    RD2D.onEvent(b, 'click', function () {
                        self._collectAndRespond(b.innerHTML);
                    });
                })(cbs[m]);
            }
            RD2D.onEvent(q('rd2d-custom-send')[0], 'click', function () {
                self._collectAndRespond('Enviar');
            });
            /* Imágenes de assets tipo bloque */
            var imgs = panel.getElementsByTagName('img'), n;
            for (n = 0; n < imgs.length; n++) {
                if (imgs[n].className.indexOf('rd2d-ui-img') >= 0) {
                    (function (img) {
                        var assetId = parseInt(img.getAttribute('data-asset'), 10);
                        var tex = self.engine.textures.get(C.ASSET_TYPE.BLOCK + ':' + assetId);
                        if (tex && tex.ready && tex.img) { img.src = tex.img.src; img.style.width = '32px'; img.style.height = '32px'; }
                        else if (tex) { self.engine.textures.request(C.ASSET_TYPE.BLOCK, assetId); }
                    })(imgs[n]);
                }
            }
        }
    };

    UIFrame.prototype._respond = function (resp) {
        var cb = this._cb;
        this.close();
        if (cb) { cb(resp); }
        this.engine.emit('uiResponse', resp);
    };

    UIFrame.prototype._collectAndRespond = function (pressed) {
        var ui = this.current, C2 = C;
        var checks = [], inputs = [], i;
        if (ui && ui.type === C2.UI_TYPE.CUSTOM) {
            var el;
            for (i = 0; i < ui.data.elements.length; i++) {
                el = ui.data.elements[i];
                if (el.type === C2.UI_ELEMENT.INPUT) {
                    var inp = this.el.getElementsByTagName('input'), j, found = null;
                    for (j = 0; j < inp.length; j++) {
                        if (inp[j].className.indexOf('rd2d-ui-input') >= 0 &&
                            parseInt(inp[j].getAttribute('data-el'), 10) === i) { found = inp[j]; break; }
                    }
                    if (found) { inputs.push({ text: el.text, value: found.value }); }
                } else if (el.type === C2.UI_ELEMENT.CHECK) {
                    var boxes = this.el.getElementsByTagName('input'), k, sel = [];
                    for (k = 0; k < boxes.length; k++) {
                        if (boxes[k].className.indexOf('rd2d-check') >= 0 &&
                            parseInt(boxes[k].getAttribute('data-el'), 10) === i && boxes[k].checked) {
                            sel.push(el.options[parseInt(boxes[k].getAttribute('data-k'), 10)]);
                        }
                    }
                    if (sel.length > 0) { checks.push({ options: sel }); }
                }
            }
        }
        this._respond({
            type: C.UI_RESPONSE.CUSTOM,
            checks: checks,
            inputs: inputs,
            button: pressed || 'Enviar'
        });
    };

    RD2D.UIFrame = UIFrame;

})(RD2D);
/* ============================================================
 * 17-engine.js — Núcleo RetroDual2DEngine + API pública
 *
 * new RetroDual2DEngine(containerId)
 *   - monta <canvas> al 100% del <div> contenedor
 *   - bucle de tick (20 tps) + render (rAF con fallback)
 *
 * API pública (métodos "protocol-*"):
 *   Mundo:    setLevel(maxX, blocks[]), setLiquidBlocks(ids),
 *             setVoidBlocks(ids), updateBlock(index,id),
 *             bulkBlockUpdate(indices[], ids[]), getBlock(x,y)
 *   Assets:   setAssetsBaseUrl(url), registerAsset(id,version,type),
 *             preloadAround(player)  [caché ±1 pantalla]
 *   Jugador:  setPlayerEntity(id), setSpawn(x,y), setHealth(v),
 *             setRubies(n), setXP(level,pct), setInventory(items),
 *             setItemByIndex(idx,id), setItemHand(idx),
 *             setSpeed(v), setGravity(on), moveSelf(x,y)
 *   Entidades: spawnEntity(assetId,worldId,x,y,name),
 *             moveEntity(worldId,x,y), removeEntity(worldId)
 *   Ambiente: setAmbient(on), setBackgroundColor(r,g,b),
 *             setBackgroundAsset(id), setTime(ticks), setWeather(id)
 *   Audio:    playSound(id), stopSound(id), playSoundAt(id,x,y)
 *   UI/HUD:   showUI(ui,cb), toggleInventory(), toggleChat(),
 *             togglePause(), setPaused(on), addChatMessage(text),
 *             selectHandItem(idx)
 *   Red:      encodePacket helpers + parseServerPacket(bytes)
 *             -> mapea 1:1 a los DataPackets del protocolo
 * ============================================================ */
(function (RD2D, window) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* ============ Constructor ============ */
    function RetroDual2DEngine(containerId) {
        if (!(this instanceof RetroDual2DEngine)) { return new RetroDual2DEngine(containerId); }
        RD2D.EventEmitter.call(this);

        var self = this;
        self.containerId = containerId;
        self.container = document.getElementById(containerId);
        if (!self.container) { throw new Error('RetroDual2D: contenedor no encontrado: ' + containerId); }

        /* --- Canvas al 100% del contenedor --- */
        self.canvas = document.createElement('canvas');
        self.canvas.style.position = 'absolute';
        self.canvas.style.left = '0';
        self.canvas.style.top = '0';
        self.canvas.style.width = '100%';
        self.canvas.style.height = '100%';
        self.canvas.style.touchAction = 'none';
        if (self.container.style.position === '' || self.container.style.position === 'static') {
            self.container.style.position = 'relative';
        }
        self.container.appendChild(self.canvas);
        self.ctx = RD2D.get2D(self.canvas);
        self.container.className = (self.container.className || '') + ' rd2d-root';
        if (!self.ctx) {
            /* Navegador sin canvas 2D: degradación a texto */
            self.canvas.innerHTML = 'Tu navegador no soporta canvas.';
        }

        /* --- Subsistemas --- */
        self.world = new RD2D.World();
        self.textures = new RD2D.TextureStore();
        self.audio = new RD2D.AudioSystem();
        self.collision = new RD2D.CollisionSystem(self.world);
        self.physics = new RD2D.Physics(self.collision);
        self.camera = new RD2D.Camera(self.world);
        self.player = new RD2D.Player();
        self.entities = [];
        self._entitiesById = {};
        self.input = new RD2D.InputSystem(self);
        self.interact = new RD2D.InteractSystem(self);
        self.ui = new RD2D.UIFrame(self);

        /* --- Estado --- */
        self.paused = false;
        self.running = false;
        self._rafId = 0;
        self._lastTick = 0;
        self._lastFrame = 0;
        self._tickCount = 0;
        self._now = Date.now();
        self._precacheDone = false;

        /* --- Resize observer manual (ES3: window.resize + sondeo) --- */
        self._lastW = 0; self._lastH = 0;

        /* --- Assets por defecto: sol/luna/nubes/rubí se registran al
               establecer la URL base (registerAsset o setAssetsBaseUrl) --- */
        self._assetsDeclared = false;

        /* --- HUD (después del input para detectDevice) --- */
        self.input.bind();
        self.hud = new RD2D.Hud(self);
        self.hud.build();

        /* --- Input -> interacción --- */
        var interactSys = self.interact;
        self.input.onInteract(function (clickType) {
            if (self.paused) { return; }
            interactSys.execute(clickType);
        });

        /* --- Audio unlock en primer gesto --- */
        function unlockOnce() {
            self.audio.unlock();
            RD2D.offEvent(document, 'mousedown', unlockOnce);
            RD2D.offEvent(document, 'touchstart', unlockOnce);
            RD2D.offEvent(document, 'keydown', unlockOnce);
        }
        RD2D.onEvent(document, 'mousedown', unlockOnce);
        RD2D.onEvent(document, 'touchstart', unlockOnce);
        RD2D.onEvent(document, 'keydown', unlockOnce);

        /* --- Resize --- */
        function onResize() { self._resize(); }
        RD2D.onEvent(window, 'resize', onResize);
        self._resize();

        /* --- Textura cargada -> refrescar HUD/hitbox --- */
        self.textures.onLoaded = function (key, tex) {
            if (tex.type === C.ASSET_TYPE.ENTITY) {
                self._refreshEntityHitboxes(tex.id);
            }
            if (tex.type === C.ASSET_TYPE.ITEM) {
                self.hud.updateHotbar(true);
            }
            self.emit('textureLoaded', key, tex);
        };
    }

    RD2D.inherit(RetroDual2DEngine, RD2D.EventEmitter);

    /* ============ Bucle principal ============ */
    RetroDual2DEngine.prototype.start = function () {
        var self = this;
        if (self.running) { return self; }
        self.running = true;
        /* Reloj único: Date.now() SIEMPRE (el timestamp de rAF usa otro
         * origen en navegadores modernos y rompería el acumulador). */
        self._lastTick = Date.now();
        self._lastFrame = self._lastTick;

        function frameLoop() {
            if (!self.running) { return; }
            self._now = Date.now();
            self._sondeoResize();
            if (!self.paused) {
                /* Ticks a 20/s con acumulador */
                var acc = self._now - self._lastTick;
                var steps = 0;
                while (acc >= C.ENGINE.TICK_MS && steps < 5) {
                    self._tick();
                    self._lastTick += C.ENGINE.TICK_MS;
                    acc -= C.ENGINE.TICK_MS;
                    steps++;
                }
                if (steps === 5) { self._lastTick = self._now; }
                self.input.frame(self._now);
                if (self.renderer) { self.renderer.render(); }
            }
            self._rafId = RD2D.rAF(frameLoop);
        }
        self._rafId = RD2D.rAF(frameLoop);
        return self;
    };

    RetroDual2DEngine.prototype.stop = function () {
        this.running = false;
        RD2D.cAF(this._rafId);
        return this;
    };

    /* Tick de simulación (20/s) */
    RetroDual2DEngine.prototype._tick = function () {
        var self = this;
        self._tickCount++;

        var st = self.input.poll();
        var p = self.player;

        /* Dirección de mirada según movimiento */
        if (st.left) { p.facing = -1; }
        if (st.right) { p.facing = 1; }

        /* Salto: solo con estado de suelo */
        p.jumping = !p.onGround && self.physics.gravityOn;

        /* Avance horizontal (activa el ciclo de caminar del atlas) */
        p.moving = !!(st.left || st.right);

        /* Física del jugador local */
        var prevX = p.x;
        var moved = self.physics.step(p, st);
        p.jumping = !p.onGround && self.physics.gravityOn;
        p.tick(self._now);

        /* Tick de entidades remotas (animación de uso) */
        var i;
        for (i = 0; i < self.entities.length; i++) {
            self.entities[i].tick(self._now);
            /* Gravedad ligera para entidades remotas no confirmada por el
               servidor: solo visual si no hubo Move reciente */
        }

        /* Cámara sigue al jugador */
        self.camera.follow(p.x, p.y, self.physics.entityW, self.physics.entityH);

        /* Caché por proximidad (ventana deslizante + TTL) cada 10 ticks */
        if (self._tickCount % 10 === 0) { self.preloadAround(); }

        /* Movimiento -> evento para la capa de red (MoveDatapacket) */
        if (moved && self._tickCount % 2 === 0) {
            self.emit('selfMove', p.x, p.y);
        }

        /* Ambiente: avance del tiempo local (1 tick = 1 game tick) */
        if (self.world.ambient) {
            self.world.time = (self.world.time + 1) % C.WORLD.TICKS_PER_DAY;
        }
        self.emit('tick', self._tickCount);
    };

    /* ============ Canvas / resize ============ */
    RetroDual2DEngine.prototype._resize = function () {
        var self = this;
        var w = self.container.clientWidth || self.container.offsetWidth || 300;
        var h = self.container.clientHeight || self.container.offsetHeight || 200;
        self._lastW = w; self._lastH = h;
        /* devicePixelRatio solo si es entero-amigable; en retro usar 1 */
        var dpr = 1;
        self.canvas.width = Math.max(1, Math.floor(w * dpr));
        self.canvas.height = Math.max(1, Math.floor(h * dpr));
        if (!self.renderer && self.ctx) {
            self.renderer = new RD2D.Renderer(self);
        }
        if (self.renderer) { self.renderer.autoScale(); }
        self.camera.resize(self.canvas.width, self.canvas.height,
                           self.renderer ? self.renderer.blockPx : C.ENGINE.BLOCK_PX);
        self.emit('resize', w, h);
    };

    RetroDual2DEngine.prototype._sondeoResize = function () {
        var w = this.container.clientWidth || 0, h = this.container.clientHeight || 0;
        if (w !== this._lastW || h !== this._lastH) { this._resize(); }
    };

    /* Conversión pantalla -> mundo (para interacción por puntero) */
    RetroDual2DEngine.prototype.screenToWorld = function (sx, sy) {
        var self = this;
        var rect = { left: 0, top: 0 };
        if (self.canvas.getBoundingClientRect) { rect = self.canvas.getBoundingClientRect(); }
        var bp = self.renderer ? self.renderer.blockPx : C.ENGINE.BLOCK_PX;
        var camX = U.mod(self.camera.x, self.world.maxX || 1);
        var wx = camX + (sx - rect.left) / bp;
        var wy = self.camera.y + (sy - rect.top) / bp;
        /* Normalizar con wrap */
        wx = U.mod(wx, self.world.maxX || 1);
        return { x: wx, y: wy };
    };

    /* ============ Mundo (protocolo) ============ */
    RetroDual2DEngine.prototype.setLevel = function (maxX, blocks) {
        var self = this;
        self.world.setDimensions(maxX, C.WORLD.MAX_Y);
        var i, n = Math.min(blocks.length, self.world.blocks.length);
        for (i = 0; i < n; i++) { self.world.blocks[i] = blocks[i]; }
        self._precacheDone = false;
        self.emit('levelLoaded', maxX);
        return self;
    };

    RetroDual2DEngine.prototype.setLiquidBlocks = function (ids) { this.world.setLiquidIds(ids); return this; };
    RetroDual2DEngine.prototype.setVoidBlocks = function (ids) { this.world.setVoidIds(ids); return this; };

    RetroDual2DEngine.prototype.updateBlock = function (index, id) {
        var ok = this.world.setBlockByIndex(index, id);
        this.emit('blockUpdated', index, id);
        /* Si el bloque nuevo necesita textura y está cerca, pedirla */
        this.preloadAround();
        return ok;
    };

    RetroDual2DEngine.prototype.bulkBlockUpdate = function (indices, ids) {
        var i, n = Math.min(indices.length, ids.length);
        for (i = 0; i < n; i++) { this.world.setBlockByIndex(indices[i], ids[i]); }
        this.emit('bulkBlockUpdated', indices, ids);
        this.preloadAround();
        return this;
    };

    RetroDual2DEngine.prototype.getBlock = function (x, y) { return this.world.getBlock(x, y); };

    /* ============ Assets (protocolo) ============ */
    RetroDual2DEngine.prototype.setAssetsBaseUrl = function (url) {
        this.textures.setBaseUrl(url);
        return this;
    };

    RetroDual2DEngine.prototype.registerAsset = function (id, version, type) {
        this.textures.register(id, version, type);
        if (type === C.ASSET_TYPE.AUDIO || type === C.ASSET_TYPE.CLICK_SOUND) {
            this.audio.registerSound(id, C.assetUrl(this.textures.baseUrl, type, id));
        }
        return this;
    };

    /* Registra el manifiesto completo del AssetsDatapacket */
    RetroDual2DEngine.prototype.setAssetsManifest = function (baseUrl, assets) {
        var self = this;
        self.setAssetsBaseUrl(baseUrl);
        var i;
        for (i = 0; i < assets.length; i++) {
            self.registerAsset(assets[i].id, assets[i].version, assets[i].type);
        }
        self._assetsDeclared = true;
        return self;
    };

    /* ============ Caché por proximidad (±1 pantalla) ============ */
    RetroDual2DEngine.prototype.preloadAround = function () {
        var self = this;
        var wld = self.world;
        if (!wld.maxX) { return self; }
        var cam = self.camera;
        var screenW = cam.viewW;
        var px = self.player.x;

        /* Ventana: desde 1 pantalla atrás hasta 1 pantalla adelante */
        var fromX = U.mod(Math.floor(px - screenW * 1), wld.maxX);
        var toSpan = Math.ceil(screenW * 2) + wld.maxY; /* + margen */
        var hotKeys = [], seen = {}, x, y, id, key, i, count;

        count = Math.ceil(screenW * 3) + 2;
        for (i = 0; i < count; i++) {
            x = U.mod(fromX + i, wld.maxX);
            for (y = 0; y < wld.maxY; y++) {
                id = wld.getBlock(x, y);
                if (id === 0) { continue; }
                key = C.ASSET_TYPE.BLOCK + ':' + id;
                if (!seen[key]) {
                    seen[key] = true;
                    hotKeys.push(key);
                    self.textures.request(C.ASSET_TYPE.BLOCK, id);
                }
            }
        }
        /* Entidades visibles + jugador + ítems del inventario */
        var ents = self.entities, j;
        for (j = 0; j < ents.length; j++) {
            if (ents[j].assetId) { self.textures.request(C.ASSET_TYPE.ENTITY, ents[j].assetId); }
        }
        if (self.player.assetId) { self.textures.request(C.ASSET_TYPE.ENTITY, self.player.assetId); }
        var inv = self.player.inventory, k;
        for (k = 0; k < inv.length; k++) {
            if (inv[k]) { self.textures.request(C.ASSET_TYPE.ITEM, inv[k]); }
        }
        /* Ambientales */
        var ambientIds = [C.ASSET_TYPE.SUN, C.ASSET_TYPE.MOON, C.ASSET_TYPE.RUBY];
        if (wld.ambient) {
            ambientIds.push(C.ASSET_TYPE.DAY_CLOUD, C.ASSET_TYPE.NIGHT_CLOUD);
            if (wld.weather === C.WEATHER.RAIN) { ambientIds.push(C.ASSET_TYPE.RAIN_CLOUD); }
        }
        var ambientId, m;
        for (m = 0; m < ambientIds.length; m++) {
            ambientId = ambientIds[m];
            var t = self.textures.get(ambientId + ':0');
            if (t) { hotKeys.push(ambientId + ':0'); self.textures.request(ambientId, 0); }
        }
        if (wld.backgroundAssetId) {
            var bgKey = C.ASSET_TYPE.BACKGROUND + ':' + wld.backgroundAssetId;
            var bgT = self.textures.get(bgKey);
            if (bgT) { hotKeys.push(bgKey); self.textures.request(C.ASSET_TYPE.BACKGROUND, wld.backgroundAssetId); }
        }

        /* Purga HOT->COOLING->EXPIRED con TTL 60s */
        self.textures.updateCache(hotKeys, Date.now());
        return self;
    };

    /* ============ Jugador (protocolo) ============ */
    RetroDual2DEngine.prototype.setPlayerEntity = function (assetId) {
        this.player.assetId = assetId;
        this._refreshEntityHitboxes(assetId);
        this.textures.request(C.ASSET_TYPE.ENTITY, assetId);
        return this;
    };

    RetroDual2DEngine.prototype.setSpawn = function (x, y) {
        this.player.spawnX = x; this.player.spawnY = y;
        this.player.x = x; this.player.y = y;
        this.camera.follow(x, y, this.physics.entityW, this.physics.entityH);
        this.preloadAround();
        this.emit('spawned', x, y);
        return this;
    };

    RetroDual2DEngine.prototype.setHealth = function (v) {
        this.player.health = v;
        this.hud.updateStats(true);
        this.emit('healthChanged', v);
        return this;
    };

    RetroDual2DEngine.prototype.setRubies = function (n) {
        this.player.rubies = n;
        this.hud.updateStats(true);
        this.emit('rubiesChanged', n);
        return this;
    };

    RetroDual2DEngine.prototype.setXP = function (level, pct) {
        this.player.xpLevel = level;
        this.player.xpPercent = U.clamp(pct, 0, 100);
        this.hud.updateStats(true);
        return this;
    };

    RetroDual2DEngine.prototype.setInventory = function (items) {
        this.player.setInventory(items);
        this.hud.updateHotbar(true);
        return this;
    };

    RetroDual2DEngine.prototype.setItemByIndex = function (idx, id) {
        if (idx >= 0 && idx < C.WORLD.INVENTORY_SIZE) {
            this.player.inventory[idx] = id;
            this.hud.updateHotbar(true);
        }
        return this;
    };

    RetroDual2DEngine.prototype.setItemHand = function (idx) {
        this.player.setItemInHand(idx);
        this.hud.updateHotbar(true);
        this.emit('itemHandChanged', idx);
        return this;
    };

    RetroDual2DEngine.prototype.selectHandItem = function (idx) {
        this.setItemHand(idx);
        /* Aquí la capa de red debe enviar SetItemHandDatapacket (0x16) */
        this.emit('requestSetItemHand', idx);
        return this;
    };

    RetroDual2DEngine.prototype.setSpeed = function (v) { this.physics.speed = v; return this; };
    RetroDual2DEngine.prototype.setGravity = function (on) { this.physics.gravityOn = !!on; this.player.gravityOn = !!on; return this; };

    RetroDual2DEngine.prototype.moveSelf = function (x, y) {
        var p = this.player;
        p.x = x; p.y = y;
        /* Reposicionamiento del servidor (tp/spawn): sin animación de
         * caminar; el salto se recalcula en el próximo tick de física */
        p.moving = false;
        p.jumping = false;
        this.emit('selfMoved', x, y);
        return this;
    };

    /* ============ Entidades (protocolo) ============ */
    RetroDual2DEngine.prototype.spawnEntity = function (assetId, worldId, x, y, name) {
        var e = new RD2D.Entity(worldId, assetId, x, y, name || '');
        this._entitiesById[worldId] = e;
        this.entities.push(e);
        this._refreshEntityHitboxes(assetId);
        this.textures.request(C.ASSET_TYPE.ENTITY, assetId);
        this.emit('entitySpawned', e);
        return e;
    };

    RetroDual2DEngine.prototype.moveEntity = function (worldId, x, y) {
        var e = this._entitiesById[worldId];
        if (e) {
            /* Animación automática desde el Move: caminar / salto (>0.5
             * bloques sobre su suelo) / teleport lejano sin animación.
             * La mirada usa el camino más corto con wrap (correcto al
             * cruzar el borde del mundo). */
            e.autoAnim(x, y, this.world.maxX, Date.now());
            this.emit('entityMoved', e);
        }
        return this;
    };

    RetroDual2DEngine.prototype.removeEntity = function (worldId) {
        var e = this._entitiesById[worldId], i;
        if (!e) { return this; }
        delete this._entitiesById[worldId];
        for (i = this.entities.length - 1; i >= 0; i--) {
            if (this.entities[i] === e) { this.entities.splice(i, 1); break; }
        }
        this.emit('entityRemoved', worldId);
        return this;
    };

    RetroDual2DEngine.prototype._refreshEntityHitboxes = function (assetId) {
        var tex = this.textures.get(C.ASSET_TYPE.ENTITY + ':' + assetId);
        if (!tex || !tex.ready || !tex.img) { return; }
        var hb = new RD2D.EntityHitbox(tex.img);
        var i, list = [this.player], j;
        for (j = 0; j < this.entities.length; j++) { list.push(this.entities[j]); }
        for (i = 0; i < list.length; i++) {
            if (list[i].assetId === assetId && !list[i].hitbox) {
                list[i].hitbox = hb;
            }
        }
    };

    /* ============ Ambiente (protocolo) ============ */
    RetroDual2DEngine.prototype.setAmbient = function (on) {
        this.world.ambient = !!on;
        return this;
    };
    RetroDual2DEngine.prototype.setBackgroundColor = function (r, g, b) {
        this.world.backgroundColor = { r: r, g: g, b: b };
        return this;
    };
    RetroDual2DEngine.prototype.setBackgroundAsset = function (id) {
        this.world.backgroundAssetId = id;
        this.textures.request(C.ASSET_TYPE.BACKGROUND, id);
        return this;
    };
    RetroDual2DEngine.prototype.setTime = function (ticks) {
        this.world.time = U.mod(ticks, C.WORLD.TICKS_PER_DAY);
        return this;
    };
    RetroDual2DEngine.prototype.setWeather = function (weatherId) {
        this.world.weather = weatherId;
        return this;
    };

    /* ============ Audio (protocolo) ============ */
    RetroDual2DEngine.prototype.playSound = function (id) {
        var key = (id === 0) ? 'click' : ('snd:' + id);
        return this.audio.playAt(id, this.player.x, this.player.y,
                                 { x: this.player.x, y: this.player.y },
                                 this.world.maxX || 1, false, key);
    };
    RetroDual2DEngine.prototype.stopSound = function (id) {
        this.audio.stop((id === 0) ? 'click' : ('snd:' + id));
        return this;
    };
    RetroDual2DEngine.prototype.playSoundAt = function (id, x, y, loop) {
        return this.audio.playAt(id, x, y, { x: this.player.x, y: this.player.y },
                                 this.world.maxX || 1, !!loop, 'snd:' + id);
    };

    /* ============ Chat / pausa / UI (protocolo) ============ */
    RetroDual2DEngine.prototype.addChatMessage = function (text) {
        this.hud.addChatLine(text);
        return this;
    };
    RetroDual2DEngine.prototype.sendChat = function (text) {
        this.emit('chatSend', text);   /* la red envía ChatDatapacket 0x1D */
        this.addChatMessage(text);
        return this;
    };
    RetroDual2DEngine.prototype.setPaused = function (on) {
        var self = this;
        if (self.paused === !!on) { return self; }
        self.paused = !!on;
        self.hud.showPause(self.paused);
        self.emit('pauseChanged', self.paused); /* red: SetPauseDatapacket 0x1C */
        return self;
    };
    RetroDual2DEngine.prototype.togglePause = function () { return this.setPaused(!this.paused); };

    RetroDual2DEngine.prototype.toggleInventory = function () {
        this.hud.showInventory(!this.hud.invOpen);
        return this;
    };
    RetroDual2DEngine.prototype.toggleChat = function () {
        if (this.ui.isOpen()) { return this; }
        this.hud.showChat(!this.hud.chatOpen);
        return this;
    };

    RetroDual2DEngine.prototype.showUI = function (ui, cb) {
        this.ui.show(ui, cb);
        return this;
    };

    /* ============ Helpers de assets ambientales ============ */
    RetroDual2DEngine.prototype.getSun = function () { return this.textures.get(C.ASSET_TYPE.SUN + ':0'); };
    RetroDual2DEngine.prototype.getMoon = function () { return this.textures.get(C.ASSET_TYPE.MOON + ':0'); };
    RetroDual2DEngine.prototype.getRuby = function () { return this.textures.get(C.ASSET_TYPE.RUBY + ':0'); };

    /* ============ Serialización de paquetes cliente (red) ============ */
    /* Cada encode devuelve un BinaryWriter listo para .toArrayBuffer() */

    RetroDual2DEngine.prototype.encodeLogin = function (ticket) {
        var w = new RD2D.BinaryWriter();
        w.ubyte(C.OP.LOGIN)
         .ubyte(C.PLATFORM.WEB)
         .short(C.langToShort(U.browserLang()))
         .ubyte(C.PROTOCOL_VERSION)
         .byteArray(ticket || [0, 0, 0, 0, 0, 0]);
        return w;
    };
    RetroDual2DEngine.prototype.encodePing = function () {
        return new RD2D.BinaryWriter().ubyte(C.OP.PING);
    };
    RetroDual2DEngine.prototype.encodeDone = function () {
        return new RD2D.BinaryWriter().ubyte(C.OP.DONE);
    };
    RetroDual2DEngine.prototype.encodeChat = function (text) {
        return new RD2D.BinaryWriter().ubyte(C.OP.CHAT).string(text);
    };
    RetroDual2DEngine.prototype.encodeMove = function (worldId, x, y) {
        return new RD2D.BinaryWriter().ubyte(C.OP.MOVE)
            .ushort(worldId).coord(x).coord(y);
    };
    RetroDual2DEngine.prototype.encodeInteract = function (clickType, x, y, entityWorldId) {
        return new RD2D.BinaryWriter().ubyte(C.OP.INTERACT)
            .ubyte(clickType).coord(x).coord(y).ushort(entityWorldId || 0);
    };
    RetroDual2DEngine.prototype.encodeSetItemHand = function (index) {
        return new RD2D.BinaryWriter().ubyte(C.OP.SET_ITEM_HAND).ubyte(index);
    };
    RetroDual2DEngine.prototype.encodeSetPause = function (on) {
        return new RD2D.BinaryWriter().ubyte(C.OP.SET_PAUSE).boolean(on);
    };
    /* UI responses */
    RetroDual2DEngine.prototype.encodeUIResponse = function (resp) {
        var w = new RD2D.BinaryWriter();
        w.ubyte(C.OP.UI);
        if (resp.type === C.UI_RESPONSE.MODAL) {
            w.ubyte(0x01).boolean(resp.positive);
        } else if (resp.type === C.UI_RESPONSE.SIMPLE) {
            w.ubyte(0x02).string(resp.button);
        } else if (resp.type === C.UI_RESPONSE.CUSTOM) {
            w.ubyte(0x03);
            w.ubyte(resp.checks.length);
            var i, j;
            for (i = 0; i < resp.checks.length; i++) {
                w.ubyte(resp.checks[i].options.length);
                for (j = 0; j < resp.checks[i].options.length; j++) {
                    w.string(resp.checks[i].options[j]);
                }
            }
            w.ubyte(resp.inputs.length);
            for (i = 0; i < resp.inputs.length; i++) {
                w.string(resp.inputs[i].text).string(resp.inputs[i].value);
            }
            w.string(resp.button);
        }
        return w;
    };

    /* ============ Parseo de paquetes del servidor ============ */
    /* bytes: array de bytes / ArrayBuffer / Uint8Array. Devuelve
     * { op, name, ...campos } y aplica el paquete al motor. */
    RetroDual2DEngine.prototype.parseServerPacket = function (bytes) {
        var r = new RD2D.BinaryReader(bytes);
        var op = r.ubyte();
        var C2 = C, out = { op: op };

        switch (op) {
        case C2.OP.PING: out.name = 'Ping'; break;
        case C2.OP.DISCONNECT:
            out.name = 'Disconnect'; out.reason = r.string();
            this.emit('disconnected', out.reason);
            break;
        case C2.OP.ASSETS: {
            out.name = 'Assets';
            var baseUrl = r.string();
            var count = r.ushort();
            out.baseUrl = baseUrl;
            out.assets = [];
            var i, id, ver, type;
            for (i = 0; i < count; i++) {
                id = r.ushort(); ver = r.ubyte(); type = r.ubyte();
                out.assets.push({ id: id, version: ver, type: type });
            }
            this.setAssetsManifest(baseUrl, out.assets);
            break;
        }
        case C2.OP.LEVEL: {
            out.name = 'Level';
            var maxX = r.ushort();
            var maxY = 100; /* fijo por protocolo; el array viene implícito por maxX*maxY */
            var blocks = [];
            var n = maxX * maxY, j;
            for (j = 0; j < n; j++) { blocks.push(r.ushort()); }
            out.maxX = maxX; out.blocks = blocks;
            this.setLevel(maxX, blocks);
            break;
        }
        case C2.OP.SET_AMBIENT:
            out.name = 'SetAmbient'; out.on = r.boolean();
            this.setAmbient(out.on);
            break;
        case C2.OP.SET_BG_COLOR:
            out.name = 'SetBackgroundColor';
            out.r = r.ubyte(); out.g = r.ubyte(); out.b = r.ubyte();
            this.setBackgroundColor(out.r, out.g, out.b);
            break;
        case C2.OP.SET_BG_ASSET:
            out.name = 'SetBackgroundAsset'; out.id = r.ushort();
            this.setBackgroundAsset(out.id);
            break;
        case C2.OP.SET_TIME:
            out.name = 'SetTime'; out.ticks = r.ushort();
            this.setTime(out.ticks);
            break;
        case C2.OP.SET_WEATHER:
            out.name = 'SetWeather'; out.weather = r.ubyte();
            this.setWeather(out.weather);
            break;
        case C2.OP.SET_LIQUID_BLOCKS:
            out.name = 'SetLiquidBlocks'; out.ids = r.ushortArray();
            this.setLiquidBlocks(out.ids);
            break;
        case C2.OP.SET_VOID_BLOCKS:
            out.name = 'SetVoidBlocks'; out.ids = r.ushortArray();
            this.setVoidBlocks(out.ids);
            break;
        case C2.OP.SET_INVENTORY:
            out.name = 'SetInventory'; out.items = [];
            var k;
            for (k = 0; k < 25; k++) { out.items.push(r.ushort()); }
            this.setInventory(out.items);
            break;
        case C2.OP.SET_PLAYER_ENTITY:
            out.name = 'SetPlayerEntity'; out.assetId = r.ushort();
            this.setPlayerEntity(out.assetId);
            break;
        case C2.OP.SPAWN_ENTITY: {
            out.name = 'SpawnEntity';
            var assetId = r.ushort(), worldId = r.ushort();
            var x = r.coord(), y = r.coord(), name = r.string();
            out.assetId = assetId; out.worldId = worldId; out.x = x; out.y = y; out.name = name;
            this.spawnEntity(assetId, worldId, x, y, name);
            break;
        }
        case C2.OP.SET_SPAWN:
            out.name = 'SetSpawn'; out.x = r.coord(); out.y = r.coord();
            this.setSpawn(out.x, out.y);
            break;
        case C2.OP.SET_RUBIES:
            out.name = 'SetRubies'; out.rubies = r.ushort();
            this.setRubies(out.rubies);
            break;
        case C2.OP.SET_XP:
            out.name = 'SetXP'; out.level = r.ushort(); out.pct = r.ubyte();
            this.setXP(out.level, out.pct);
            break;
        case C2.OP.REMOVE_ENTITY:
            out.name = 'RemoveEntity'; out.worldId = r.ushort();
            this.removeEntity(out.worldId);
            break;
        case C2.OP.BULK_BLOCK_UPDATE: {
            out.name = 'BulkBlockUpdate';
            var cnt = r.ushort();
            var idxs = [], ids2 = [], m;
            for (m = 0; m < cnt; m++) { idxs.push(r.ushort()); }
            for (m = 0; m < cnt; m++) { ids2.push(r.ushort()); }
            out.indices = idxs; out.ids = ids2;
            this.bulkBlockUpdate(idxs, ids2);
            break;
        }
        case C2.OP.BLOCK_UPDATE:
            out.name = 'BlockUpdate'; out.index = r.ushort(); out.id = r.ushort();
            this.updateBlock(out.index, out.id);
            break;
        case C2.OP.SET_ITEM_HAND:
            out.name = 'SetItemHand'; out.index = r.ubyte();
            this.setItemHand(out.index);
            break;
        case C2.OP.SET_ITEM_BY_INDEX:
            out.name = 'SetItemByIndex'; out.index = r.ubyte(); out.id = r.ushort();
            this.setItemByIndex(out.index, out.id);
            break;
        case C2.OP.SET_SPEED:
            out.name = 'SetSpeed'; out.speed = r.ushort() / 100;
            this.setSpeed(out.speed);
            break;
        case C2.OP.SET_HEALTH:
            out.name = 'SetHealth'; out.health = r.byte();
            this.setHealth(out.health);
            break;
        case C2.OP.SET_GRAVITY:
            out.name = 'SetGravity'; out.on = r.boolean();
            this.setGravity(out.on);
            break;
        case C2.OP.CHAT:
            out.name = 'Chat'; out.text = r.string();
            this.addChatMessage(out.text);
            break;
        case C2.OP.MOVE: {
            out.name = 'Move';
            var wid = r.ushort(), mx = r.coord(), my = r.coord();
            out.worldId = wid; out.x = mx; out.y = my;
            if (wid === 0) { this.moveSelf(mx, my); }
            else { this.moveEntity(wid, mx, my); }
            break;
        }
        case C2.OP.UI:
            out.name = 'UI'; out.ui = this._parseUI(r);
            if (out.ui) {
                var selfEngine = this;
                this.showUI(out.ui, function (resp) {
                    selfEngine.emit('uiResponseReady', selfEngine.encodeUIResponse(resp));
                });
            }
            break;
        case C2.OP.PLAY_SOUND:
            out.name = 'PlaySound'; out.id = r.ushort();
            this.playSound(out.id);
            break;
        case C2.OP.STOP_SOUND:
            out.name = 'StopSound'; out.id = r.ushort();
            this.stopSound(out.id);
            break;
        default:
            out.name = 'Unknown';
            break;
        }
        this.emit('packet', out);
        return out;
    };

    /* Parseo de UI Datapacket anidado */
    RetroDual2DEngine.prototype._parseUI = function (r) {
        var C2 = C;
        var type = r.ubyte();
        if (type === C2.UI_TYPE.MODAL) {
            return { type: type, data: { title: r.string(), content: r.string(), negative: r.string(), positive: r.string() } };
        }
        if (type === C2.UI_TYPE.SIMPLE) {
            var title = r.string(), content = r.string(), n = r.ubyte(), buttons = [], i;
            for (i = 0; i < n; i++) {
                r.ubyte(); /* element id ignorado en SimpleUI */
                var assetId = r.ushort();
                buttons.push(r.string());
            }
            return { type: type, data: { title: title, content: content, buttons: buttons } };
        }
        if (type === C2.UI_TYPE.CUSTOM) {
            var title2 = r.string(), nEl = r.ubyte(), elements = [], j;
            for (j = 0; j < nEl; j++) {
                var elId = r.ubyte(), el;
                if (elId === C2.UI_ELEMENT.BUTTON) {
                    el = { type: elId, assetId: r.ushort(), text: r.string() };
                } else if (elId === C2.UI_ELEMENT.TEXT) {
                    el = { type: elId, text: r.string() };
                } else if (elId === C2.UI_ELEMENT.IMAGE) {
                    el = { type: elId, assetId: r.ushort() };
                } else if (elId === C2.UI_ELEMENT.CHECK) {
                    var single = r.boolean(), nOpts = r.ubyte(), opts = [], k;
                    for (k = 0; k < nOpts; k++) { opts.push(r.string()); }
                    el = { type: elId, single: single, options: opts };
                    if (single) { el.def = r.ubyte(); }
                } else if (elId === C2.UI_ELEMENT.INPUT) {
                    el = { type: elId, text: r.string(), placeholder: r.string(), def: r.string() };
                } else { el = { type: elId }; }
                elements.push(el);
            }
            return { type: type, data: { title: title2, elements: elements } };
        }
        return null;
    };

    /* ============ Exposición global ============ */
    RD2D.RetroDual2DEngine = RetroDual2DEngine;
    window.RetroDual2DEngine = RetroDual2DEngine;
    window.RD2D = RD2D;

})(RD2D, typeof window !== 'undefined' ? window : this);
