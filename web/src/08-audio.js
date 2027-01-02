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
