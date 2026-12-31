/* 13-cinematics.js — Cinemáticas de fondo de los menús.
 *
 * Assets: assets/cinematics/{dawn,noon,dusk,night,storm}.png
 * (960x540, generadas a partir de los sprites del juego: personaje,
 * sol, luna, nubes y bloques).
 *
 * Reglas de esta capa:
 *   - Capa COMPARTIDA: #cinematics es hijo directo de #app (antes de
 *     las pantallas) y sigue de fondo en TODOS los menús (principal,
 *     Jugar, Configuración, Cuenta y Servidores de comunidad). Va
 *     SIEMPRE detrás del título (title.png) y de los botones, sin
 *     z-index; las pantallas posteriores se pintan encima
 *     (apilamiento CSS 2.1) y los paneles opacos tapan con su propio
 *     fondo. Nunca opaca el contenido: solo fundidos y movimiento
 *     sutil (zoom lento + desplazamiento suave por transformaciones).
 *   - Rotación cada 2 minutos exactos (120000 ms); sigue rotando
 *     mientras el usuario navega entre los menús (start es idempotente).
 *   - NUNCA se muestra una escena a medias: la siguiente se
 *     precarga en un Image oculto y el cambio solo se ejecuta cuando
 *     está completamente cargada (complete && naturalWidth > 0).
 *   - Si falla la carga de una escena se reintenta con un respaldo
 *     seguro (la siguiente no fallada) SIN romper la escena actual.
 *   - Al salir de los menús (stop: carga de servidor / juego) se
 *     oculta la capa, se limpian TODOS los intervalos y timers y se
 *     invalidan los callbacks en vuelo.
 *
 * Compatibilidad ES3/2009: sin let/const, arrow, class ni Promise;
 * transformaciones con prefijos de proveedor; opacity con filtro IE.
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var on = CCAW.compat.on;
    var off = CCAW.compat.off;

    var ROTATE_MS = 120000;   /* rotación de escena: 2 minutos exactos */
    var RETRY_MS = 15000;     /* reintento cuando nada carga */
    var FADE_MS = 900;        /* fundido cruzado entre escenas completas */
    var FADE_STEP_MS = 60;
    var DRIFT_STEP_MS = 100;  /* paso del zoom/pan sutil */
    var SCENE_W = 960;        /* dimensiones nativas de las escenas */
    var SCENE_H = 540;
    var SCENES = ['dawn', 'noon', 'dusk', 'night', 'storm'];

    function CCACinematics() {
        this.active = false;
        this._started = false;   /* ya eligió el índice inicial */
        this._ready = false;     /* primera escena mostrada completa */
        this._gen = 0;           /* invalida callbacks huérfanos */
        this._idx = 0;
        this._failed = {};       /* escenas cuyo PNG no cargó */
        this._rotTimer = null;
        this._driftTimer = null;
        this._fadeTimer = null;
        this._preload = null;    /* Image oculto en precarga */
        this._container = null;
        this._imgA = null;
        this._imgB = null;
        this._front = null;
        this._t0 = 0;
        this._resizeFn = null;
    }

    /* ================= Utilidades ES3 ================= */

    CCACinematics.prototype._url = function (i) {
        var base = (CCAW.config && CCAW.config.assetsBase) || 'assets';
        return base + '/cinematics/' + SCENES[i] + '.png';
    };

    /** ¿Imagen COMPLETAMENTE cargada? (naturalWidth con guarda IE8) */
    CCACinematics.prototype._imgOk = function (img) {
        return !!(img && img.complete &&
            (typeof img.naturalWidth === 'undefined' || img.naturalWidth > 0));
    };

    /** Tamaño de la ventana con cadena de respaldo (patrón de 10-ui.js). */
    CCACinematics.prototype._viewport = function () {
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

    CCACinematics.prototype._setOpacity = function (el, v) {
        try {
            el.style.opacity = String(v);
            if (typeof el.style.filter === 'string' || el.filters) {
                try { el.style.filter = 'alpha(opacity=' + Math.round(v * 100) + ')'; } catch (e) { }
            }
        } catch (e) { }
    };

    /** Transformación con prefijos de proveedor (patrón de 10-ui.js). */
    CCACinematics.prototype._setTransform = function (el, value) {
        try {
            var s = el.style;
            if (typeof s.webkitTransform === 'string') { s.webkitTransform = value; }
            if (typeof s.MozTransform === 'string') { s.MozTransform = value; }
            if (typeof s.OTransform === 'string') { s.OTransform = value; }
            if (typeof s.msTransform === 'string') { s.msTransform = value; }
            if (typeof s.transform === 'string') { s.transform = value; }
        } catch (e) { }
    };

    CCACinematics.prototype._mkImg = function () {
        var el = window.document.createElement('img');
        el.className = 'cine-img';
        el.alt = '';
        if (typeof el.setAttribute === 'function') {
            el.setAttribute('alt', ''); /* lectores de pantalla: decorativa */
        }
        this._setOpacity(el, 0);
        this.container.appendChild(el);
        return el;
    };

    /* ================= Precarga ================= */

    /** Precarga una escena en un Image OCULTO (nunca en el DOM visible).
     *  ok/err solo se ejecutan si la generación sigue vigente. */
    CCACinematics.prototype._load = function (i, gen, ok, err) {
        var self = this;
        var img = new Image();
        this._preload = img;
        img.onload = function () {
            if (gen !== self._gen) { return; }   /* huérfano: ignorado */
            if (self._imgOk(img)) { ok(img, i); }
            else { err(i); }
        };
        img.onerror = function () {
            if (gen !== self._gen) { return; }
            err(i);
        };
        img.src = this._url(i);
    };

    /** Siguiente índice no fallado desde el actual (respaldo seguro);
     *  -1 si fallaron todas. */
    CCACinematics.prototype._nextIdx = function () {
        var n = SCENES.length, k, j;
        for (k = 1; k <= n; k++) {
            j = (this._idx + k) % n;
            if (!this._failed[SCENES[j]]) { return j; }
        }
        return -1;
    };

    /* ================= Presentación ================= */

    /** Escala de cobertura + 10% de margen para el zoom/pan sutil. */
    CCACinematics.prototype._layoutImg = function (img) {
        var vp = this._viewport();
        var nw = (img && img.naturalWidth > 0) ? img.naturalWidth : SCENE_W;
        var nh = (img && img.naturalHeight > 0) ? img.naturalHeight : SCENE_H;
        var s = Math.max(vp.w / nw, vp.h / nh) * 1.10;
        var w = Math.round(nw * s);
        var h = Math.round(nh * s);
        try {
            img.style.width = w + 'px';
            img.style.height = h + 'px';
            img.style.left = Math.round((vp.w - w) / 2) + 'px';
            img.style.top = Math.round((vp.h - h) / 2) + 'px';
        } catch (e) { }
    };

    CCACinematics.prototype._layout = function () {
        if (this._imgA) { this._layoutImg(this._imgA); }
        if (this._imgB) { this._layoutImg(this._imgB); }
    };

    /** Zoom lento y desplazamiento suave (períodos coprimos:
     *  la deriva nunca se repite en bucle). Máx.: +5.5% zoom, 12px/7px. */
    CCACinematics.prototype._applyDrift = function () {
        if (!this._imgA || !this._imgB) { return; }
        var t = Date.now() - this._t0;
        var z = 1.03 + 0.025 * Math.sin(2 * Math.PI * t / 47000);
        var tx = Math.round(12 * Math.sin(2 * Math.PI * t / 61000));
        var ty = Math.round(7 * Math.cos(2 * Math.PI * t / 79000));
        var v = 'scale(' + z + ') translate(' + tx + 'px, ' + ty + 'px)';
        this._setTransform(this._imgA, v);
        this._setTransform(this._imgB, v);
    };

    /** Fundido cruzado ENTRE escenas ya completas. incomingTop=true:
     *  el entrante está encima y hace fadeIn; false: el saliente está
     *  encima y hace fadeOut revelando al entrante. */
    CCACinematics.prototype._fadeSwap = function (topEl, incomingTop) {
        var self = this;
        if (this._fadeTimer) { window.clearInterval(this._fadeTimer); }
        var under = (topEl === this._imgA) ? this._imgB : this._imgA;
        this._setOpacity(under, 1);
        if (incomingTop) { this._setOpacity(topEl, 0); }
        this._front = incomingTop ? topEl : under;
        var steps = Math.max(6, Math.round(FADE_MS / FADE_STEP_MS));
        var step = 0;
        this._fadeTimer = window.setInterval(function () {
            step++;
            var t = step / steps;
            if (t > 1) { t = 1; }
            if (incomingTop) { self._setOpacity(topEl, t); }
            else { self._setOpacity(topEl, 1 - t); }
            if (t >= 1) {
                window.clearInterval(self._fadeTimer);
                self._fadeTimer = null;
                /* el saliente queda oculto, listo para ser el próximo back */
                self._setOpacity(incomingTop ? under : topEl, 0);
            }
        }, FADE_STEP_MS);
    };

    /** Cambio de escena: SOLO con la imagen ya precargada por completo
     *  (back.src pinta al instante desde la caché del navegador). */
    CCACinematics.prototype._swap = function (preloaded) {
        var front = this._front;
        var back = (front === this._imgA) ? this._imgB : this._imgA;
        back.src = preloaded.src;
        this._layoutImg(back);
        if (!this._ready) {
            /* Primera escena: aparece COMPLETA, sin fundido previo. */
            this._ready = true;
            this._setOpacity(back, 1);
            if (this.container.className.indexOf('cine-ready') < 0) {
                this.container.className += ' cine-ready';
            }
            this._front = back;
            return;
        }
        if (back === this._imgB) {
            this._fadeSwap(this._imgB, true);   /* entrante encima */
        } else {
            this._fadeSwap(this._imgB, false);  /* saliente encima */
        }
    };

    /* ================= Rotación (120000 ms) ================= */

    CCACinematics.prototype._tick = function () {
        var self = this;
        this._rotTimer = null;
        if (!this.active) { return; }
        var gen = this._gen;
        var target = this._nextIdx();
        if (target === -1) {
            /* Todas falladas: reintento limpio más tarde. */
            this._failed = {};
            this._rotTimer = window.setTimeout(function () { self._tick(); }, RETRY_MS);
            return;
        }
        this._load(target, gen, function (img, i) {
            if (!self.active || gen !== self._gen) { return; }
            self._idx = i;
            self._swap(img);
            self._rotTimer = window.setTimeout(function () { self._tick(); }, ROTATE_MS);
        }, function (i) {
            /* Fallo: respaldo seguro (siguiente escena) SIN romper la
             * escena actual, que sigue visible tal cual. */
            if (!self.active || gen !== self._gen) { return; }
            self._failed[SCENES[i]] = true;
            if (self._nextIdx() === -1) {
                self._failed = {};
                self._rotTimer = window.setTimeout(function () { self._tick(); }, RETRY_MS);
            } else {
                self._tick();
            }
        });
    };

    /** Primera escena del menú: se muestra solo cuando está COMPLETA;
     *  si falla, respaldo con la siguiente (todas -> reintento luego). */
    CCACinematics.prototype._loadFirst = function (i, gen) {
        var self = this;
        this._load(i, gen, function (img, idx) {
            if (!self.active || gen !== self._gen) { return; }
            self._idx = idx;
            self._swap(img);
            self._rotTimer = window.setTimeout(function () { self._tick(); }, ROTATE_MS);
        }, function (bad) {
            if (!self.active || gen !== self._gen) { return; }
            self._failed[SCENES[bad]] = true;
            var nxt = self._nextIdx();
            if (nxt !== -1) {
                self._loadFirst(nxt, gen);
            } else {
                self._failed = {};
                self._rotTimer = window.setTimeout(function () { self._tick(); }, RETRY_MS);
            }
        });
    };

    /* ================= Redimensionado ================= */

    CCACinematics.prototype._bindResize = function (bind) {
        var self = this;
        if (bind && !this._resizeFn) {
            this._resizeFn = function () { if (self.active) { self._layout(); } };
            on(window, 'resize', this._resizeFn);
            on(window, 'orientationchange', this._resizeFn);
        } else if (!bind && this._resizeFn) {
            off(window, 'resize', this._resizeFn);
            off(window, 'orientationchange', this._resizeFn);
            this._resizeFn = null;
        }
    };

    /* ================= Ciclo de vida (hook de 10-ui.js) ================= */

    CCACinematics.prototype.start = function () {
        var self = this;
        if (this.active) { return; }
        /* Ajuste de usuario (Configuración > Pantalla y controles). */
        var st = CCAW.theme && CCAW.theme.settings;
        if (st && st.cinematics === false) { return; }
        var c = window.document.getElementById('cinematics');
        if (!c) { return; }   /* plantilla sin cinemáticas: no-op seguro */
        this.container = c;
        this.active = true;
        /* Restaura la visibilidad de la capa (stop() la ocultó al salir
         * de los menús): al quitar el valor inline vuelven a mandar las
         * reglas de #cinematics/#cinematics.cine-ready del CSS, así que
         * la primera visita sigue oculta hasta cargar la escena completa. */
        try { c.style.visibility = ''; } catch (e) { }
        this._gen++;
        var gen = this._gen;
        if (!this._imgA) {
            this._imgA = this._mkImg();
            this._imgB = this._mkImg();
            this._front = this._imgA;
        }
        if (!this._started) {
            /* Índice inicial pseudo-aleatorio y estable por ventana de
             * 2 min: cada visita empieza en otra escena del día. */
            this._started = true;
            this._idx = Math.floor(Date.now() / ROTATE_MS) % SCENES.length;
        }
        this._bindResize(true);
        this._t0 = Date.now();
        this._applyDrift();
        this._driftTimer = window.setInterval(function () { self._applyDrift(); }, DRIFT_STEP_MS);
        /* Si ya había una escena de una visita anterior sigue a la vista
         * (continuidad); la rotación continúa desde donde estaba. */
        this._loadFirst(this._idx, gen);
    };

    /** Al salir del menú principal: limpia TODOS los timers/intervalos,
     *  desbindea resize y deja el estado normalizado (sin callbacks
     *  huérfanos: la generación en vuelo queda invalidada). */
    CCACinematics.prototype.stop = function () {
        if (!this.active) { return; }
        this.active = false;
        this._gen++;
        if (this._rotTimer) { window.clearTimeout(this._rotTimer); this._rotTimer = null; }
        if (this._driftTimer) { window.clearInterval(this._driftTimer); this._driftTimer = null; }
        if (this._fadeTimer) { window.clearInterval(this._fadeTimer); this._fadeTimer = null; }
        this._bindResize(false);
        if (this._preload) {
            this._preload.onload = null;
            this._preload.onerror = null;
            this._preload = null;
        }
        /* Oculta la capa: las pantallas fuera de los menús (carga de
         * servidor, juego) muestran su propio fondo, no la cinemática. */
        if (this.container) {
            try { this.container.style.visibility = 'hidden'; } catch (e) { }
        }
        /* Normaliza el fundido interrumpido (invisible: capa oculta). */
        if (this._front) {
            this._setOpacity(this._front, 1);
            this._setOpacity(this._front === this._imgA ? this._imgB : this._imgA, 0);
        }
    };

    CCAW.cinematics = new CCACinematics();
})(this);
