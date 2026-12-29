/* 08-audio.js — Audio del cliente web:
 *
 *  - Clic de UI (assets/audio/click.ogg): SOLO en controles de interfaz
 *    (inicio, configuración, cuenta, servidores, pausa, chat y UIs abiertas
 *    por el servidor). NUNCA en acciones de juego como mover al personaje.
 *  - Música del menú (assets/audio/menu.ogg): instrumental medieval épica
 *    con fade-in de bajo a alto.
 *  - Los .ogg aún no existen en el repositorio: el respaldo es SILENCIOSO
 *    y seguro (nunca rompe la UI).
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
    }

    CCAAudio.prototype._makeAudio = function (src, loop) {
        var a;
        try {
            if (typeof window.Audio === 'function') {
                a = new window.Audio('');
            } else {
                a = window.document.createElement('audio');
            }
            if (!a) { return null; }
            a.src = src;
            a.loop = !!loop;
            a.preload = 'auto';
        } catch (e) {
            return null;
        }
        return a;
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
    CCAAudio.prototype.playClick = function () {
        if (!this._clickAudio) {
            var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
            this._clickAudio = this._makeAudio(base + '/audio/click.ogg', false);
            this._silence(this._clickAudio);
            /* volumen moderado */
            try { this._clickAudio.volume = 0.5; } catch (e) { }
        }
        var a = this._clickAudio;
        if (!a || a._ccaw_dead) { return; }
        try {
            if (a.readyState >= 2 || a._ccaw_loaded) {
                a.currentTime = 0;
                var p = a.play();
                if (p && typeof p['catch'] === 'function') { p['catch'](function () { }); }
            } else {
                var once = function () {
                    a._ccaw_loaded = true;
                    try {
                        var p2 = a.play();
                        if (p2 && typeof p2['catch'] === 'function') { p2['catch'](function () { }); }
                    } catch (e) { /* ignorado */ }
                    if (typeof a.removeEventListener === 'function') {
                        a.removeEventListener('canplay', once, false);
                    }
                };
                if (typeof a.addEventListener === 'function') {
                    a.addEventListener('canplay', once, false);
                } else if (typeof a.attachEvent === 'function') {
                    a.attachEvent('oncanplay', once);
                }
                var p3 = a.play();
                if (p3 && typeof p3['catch'] === 'function') { p3['catch'](function () { }); }
            }
        } catch (e) { /* sin audio disponible: silencio seguro */ }
    };

    /* ---------- Música del menú ---------- */
    CCAAudio.prototype.startMenuMusic = function () {
        var self = this;
        this._musicWanted = true;
        if (!this.enabled) { return; }
        if (this.menuFading) { return; }
        if (!this.menuAudio) {
            var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
            this.menuAudio = this._makeAudio(base + '/audio/menu.ogg', true);
            this._silence(this.menuAudio);
        }
        var a = this.menuAudio;
        if (!a || a._ccaw_dead) { return; }
        try {
            a.volume = 0.0;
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

    /** Fade-in de bajo a alto (~5s, pasos de 120ms). */
    CCAAudio.prototype._fadeIn = function () {
        var self = this, a = this.menuAudio;
        if (!a || this._fadeTimer) { return; }
        var vol = 0.0, target = 0.65;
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
        if (this._fadeTimer) {
            window.clearInterval(this._fadeTimer);
            this._fadeTimer = null;
        }
        if (!a || this.menuFading) { return; }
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
