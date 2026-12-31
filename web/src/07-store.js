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
