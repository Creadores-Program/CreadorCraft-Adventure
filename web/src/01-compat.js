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
