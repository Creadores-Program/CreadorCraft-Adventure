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
