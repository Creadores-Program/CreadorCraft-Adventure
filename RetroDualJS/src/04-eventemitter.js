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
