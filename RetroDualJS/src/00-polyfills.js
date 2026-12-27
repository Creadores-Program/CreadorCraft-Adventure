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
