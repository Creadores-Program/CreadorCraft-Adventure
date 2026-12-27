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
