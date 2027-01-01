/* 08-audio.js — Audio del cliente:
 *
 *  - Clic de UI (assets/audio/click.ogg): SOLO en controles de interfaz
 *    (inicio, configuración, cuenta, servidores, pausa, chat y UIs abiertas
 *    por el servidor). NUNCA en acciones de juego como mover al personaje.
 *  - Música del menú (assets/audio/menu.ogg): instrumental medieval épica
 *    con fade-in de bajo a alto. Ambos .ogg son Vorbis (decodificable
 *    desde Android 2.3, a diferencia de Opus que llega en Android 5).
 *  - Compatibilidad con WebViews antiguos (Android 4):
 *      * El <audio> se crea con la URL REAL en el constructor: con
 *        `new Audio('')` el src vacio se resuelve contra la pagina y
 *        el WebKit antiguo dispara 'error' al instante, marcando el
 *        elemento como muerto (silencio total, tambien el clic).
 *      * Se anade OCULTO al DOM (.ccaw-audio): el WebView de Android 4
 *        no reproduce medios que no estan en el documento.
 *      * Se llama load() tras fijar el src (preload no basta alli).
 *      * 'ended' reinicia la musica (el .loop no siempre se respeta)
 *        y rearma el clic con load() (un <audio> terminado no siempre
 *        acepta currentTime=0 + play en WebKit antiguo).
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
    }

    CCAAudio.prototype._makeAudio = function (src, loop) {
        var a;
        try {
            if (typeof window.Audio === 'function') {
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

    /** Silencio total (ajuste muteAll): apaga música y clics. */
    CCAAudio.prototype._muted = function () {
        var st = CCAW.theme && CCAW.theme.settings;
        return !!(st && st.muteAll);
    };

    /** Aplica el volumen de la música ya reproducida (cambio en vivo). */
    CCAAudio.prototype.applyVolumes = function () {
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
        if (!this._clickAudio) {
            var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
            this._clickAudio = this._makeAudio(base + '/audio/click.ogg', false);
            this._silence(this._clickAudio);
            var ca = this._clickAudio;
            on(ca, 'ended', function () { ca._ccawEnded = true; });
        }
        var a = this._clickAudio;
        if (!a || a._ccaw_dead) { return; }
        if (this._muted()) { return; }
        try { a.volume = this._vol('clickVol'); } catch (e) { }
        if (a._ccawEnded) {
            /* WebKit antiguo: un <audio> ya terminado no siempre acepta
             * currentTime=0 + play; load() lo rearma (desde cache). */
            a._ccawEnded = false;
            try { if (typeof a.load === 'function') { a.load(); } } catch (e) { }
        }
        try { a.currentTime = 0; } catch (e) { }
        try {
            var p = a.play();
            if (p && typeof p['catch'] === 'function') { p['catch'](function () { }); }
        } catch (e) { /* sin audio disponible: silencio seguro */ }
        this._duckMenuMusic();
    };

    /** Efecto reproductor: la música baja durante el clic. */
    CCAAudio.prototype._duckMenuMusic = function () {
        var m = this.menuAudio, self = this;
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
        if (this.menuFading) { return; }
        if (!this.menuAudio) {
            var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
            this.menuAudio = this._makeAudio(base + '/audio/menu.ogg', true);
            this._silence(this.menuAudio);
            this._loopFallback(this.menuAudio);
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
