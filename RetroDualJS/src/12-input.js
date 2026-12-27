/* ============================================================
 * 12-input.js — Input multi-dispositivo
 * Teclado (A/W/D + flechas), touch (botones en pantalla),
 * mouse (clic corto/prolongado) y gamepad (stick/D-pad +
 * A/B interacción, X inventario, Y chat, Start pausa).
 * Detecta el dispositivo y expone el estado por tick.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* Códigos de botón estándar de Gamepad API */
    var GB = { A: 0, B: 1, X: 2, Y: 3, START: 9, UP: 12, DOWN: 13, LEFT: 14, RIGHT: 15 };

    function InputSystem(engine) {
        this.engine = engine;
        this.keys = {};          /* keycode -> true */
        this.state = { left: false, right: false, jump: false, down: false };
        this.touch = { left: false, right: false, jump: false };
        this.pointer = { x: 0, y: 0, down: false, downSince: 0, longFired: false, wasTouch: false };
        this.gamepadIndex = -1;
        this.buttons = {};       /* botones táctiles DOM (creados por HUD) */
        this.deviceType = 'pc';  /* pc | mobile | gamepad */
        this._bound = false;
        this._longPressMs = 350;
        this._onInteractCb = null;
        this._onUiCb = { inventory: null, chat: null, pause: null };
    }

    InputSystem.prototype.bind = function () {
        var self = this;
        if (self._bound) { return; }
        self._bound = true;

        var d = document;

        /* --- Teclado --- */
        function onKey(e, down) {
            var k = e.keyCode || e.which;
            self.keys[k] = down;
            /* 87=W 38=Up 65=A 37=Left 68=D 39=Right 83=S 40=Down */
            if (k === 69 && down) { self.engine.toggleInventory(); }        /* E: inventario */
            if (k === 84 && down) { self.engine.toggleChat(); }             /* T: chat */
            if (k === 27 && down) { self.engine.togglePause(); }            /* Esc: pausa */
            if (k === 9) { U.preventDefault(e); }                           /* Tab */
        }
        RD2D.onEvent(d, 'keydown', function (e) { onKey(e, true); });
        RD2D.onEvent(d, 'keyup', function (e) { onKey(e, false); });

        /* --- Mouse sobre el canvas --- */
        var cv = self.engine.canvas;
        RD2D.onEvent(cv, 'mousedown', function (e) {
            self.pointer.down = true;
            self.pointer.downSince = Date.now();
            self.pointer.longFired = false;
            self.pointer.wasTouch = false;
            var p = RD2D.eventPos(e);
            self.pointer.x = p.x; self.pointer.y = p.y;
            /* El clic corto se dispara al soltar; el largo a los 350ms */
            var up = function () {
                if (!self.pointer.longFired) {
                    self.fireInteract(C.CLICK.SHORT);
                }
                self.pointer.down = false;
                RD2D.offEvent(d, 'mouseup', up);
            };
            RD2D.onEvent(d, 'mouseup', up);
        });
        RD2D.onEvent(cv, 'mousemove', function (e) {
            var p = RD2D.eventPos(e);
            self.pointer.x = p.x; self.pointer.y = p.y;
        });

        /* --- Touch: interacción sobre el canvas (los botones HUD usan sus propios eventos) --- */
        RD2D.onEvent(cv, 'touchstart', function (e) {
            if (e.touches && e.touches.length > 0) {
                var t = e.touches[0];
                self.pointer.down = true;
                self.pointer.downSince = Date.now();
                self.pointer.longFired = false;
                self.pointer.wasTouch = true;
                self.pointer.x = t.clientX; self.pointer.y = t.clientY;
            }
            U.preventDefault(e);
        });
        RD2D.onEvent(cv, 'touchend', function (e) {
            if (self.pointer.down && !self.pointer.longFired) {
                self.fireInteract(C.CLICK.SHORT);
            }
            self.pointer.down = false;
            U.preventDefault(e);
        });

        /* --- Gamepad conectado --- */
        RD2D.onEvent(window, 'gamepadconnected', function (e) {
            if (e.gamepad) { self.gamepadIndex = e.gamepad.index; self.deviceType = 'gamepad'; }
        });
        RD2D.onEvent(window, 'gamepaddisconnected', function () {
            self.gamepadIndex = -1;
        });

        /* --- Detección inicial de tipo de dispositivo --- */
        self.detectDevice();
    };

    InputSystem.prototype.detectDevice = function () {
        var touch = U.isTouchDevice();
        var hasGamepad = typeof navigator !== 'undefined' && navigator.getGamepads &&
                         (function () {
                             try {
                                 var pads = navigator.getGamepads();
                                 return pads && pads.length > 0 && !!pads[0];
                             } catch (ex) { return false; }
                         })();
        if (hasGamepad) { this.deviceType = 'gamepad'; }
        else if (touch) { this.deviceType = 'mobile'; }
        else { this.deviceType = 'pc'; }
        return this.deviceType;
    };

    /* --- Botones táctiles del HUD (registrados por el módulo HUD) --- */
    InputSystem.prototype.registerTouchButton = function (name, el) {
        var self = this;
        self.buttons[name] = el;
        function down(e) {
            if (name === 'left') { self.touch.left = true; }
            if (name === 'right') { self.touch.right = true; }
            if (name === 'jump') { self.touch.jump = true; }
            U.preventDefault(e);
        }
        function up(e) {
            if (name === 'left') { self.touch.left = false; }
            if (name === 'right') { self.touch.right = false; }
            if (name === 'jump') { self.touch.jump = false; }
            U.preventDefault(e);
        }
        RD2D.onEvent(el, 'touchstart', down);
        RD2D.onEvent(el, 'touchend', up);
        RD2D.onEvent(el, 'touchcancel', up);
        RD2D.onEvent(el, 'mousedown', down);
        RD2D.onEvent(el, 'mouseup', up);
        RD2D.onEvent(el, 'mouseout', up);
    };

    /* --- Interacción: clic corto (0x01) / prolongado (0x02) --- */
    InputSystem.prototype.fireInteract = function (clickType) {
        if (this._onInteractCb) { this._onInteractCb(clickType); }
    };

    InputSystem.prototype.onInteract = function (cb) { this._onInteractCb = cb; };

    /* Dispara interacción por posición de pantalla (usado por touch/mouse) */
    InputSystem.prototype.pointerWorld = function () {
        /* Convierte la posición del puntero a coordenadas de mundo */
        return this.engine.screenToWorld(this.pointer.x, this.pointer.y);
    };

    /* --- Poll por tick --- */
    InputSystem.prototype.poll = function () {
        var s = this.state, k = this.keys;
        /* Teclado */
        s.left  = !!(k[65] || k[37]);
        s.right = !!(k[68] || k[39]);
        s.jump  = !!(k[87] || k[38]);
        s.down  = !!(k[83] || k[40]);
        /* Touch */
        if (this.touch.left) { s.left = true; }
        if (this.touch.right) { s.right = true; }
        if (this.touch.jump) { s.jump = true; }
        /* Gamepad */
        this.pollGamepad(s);
        return s;
    };

    InputSystem.prototype.pollGamepad = function (s) {
        if (this.gamepadIndex < 0 || typeof navigator === 'undefined' || !navigator.getGamepads) { return; }
        var pad = null;
        try {
            var pads = navigator.getGamepads();
            pad = pads[this.gamepadIndex] || null;
        } catch (ex) { return; }
        if (!pad) { return; }
        this.deviceType = 'gamepad';

        var axes = pad.axes || [];
        var btns = pad.buttons || [];
        function pressed(i) {
            var b = btns[i];
            if (!b) { return false; }
            if (typeof b === 'object') { return b.pressed || b.value > 0.5; }
            return b > 0.5;
        }
        /* Stick izquierdo + D-pad */
        var ax = axes.length > 0 ? axes[0] : 0;
        if (ax < -0.35 || pressed(GB.LEFT)) { s.left = true; this.engine.player.facing = -1; }
        if (ax > 0.35 || pressed(GB.RIGHT)) { s.right = true; this.engine.player.facing = 1; }
        if (pressed(GB.UP)) { s.jump = true; }
        if (pressed(GB.DOWN)) { s.down = true; }
        /* Botones A/B: interacción (detección de flanco) */
        if (pressed(GB.A) && !this._padA) { this.fireInteract(C.CLICK.SHORT); }
        this._padA = pressed(GB.A);
        if (pressed(GB.B) && !this._padB) { this.fireInteract(C.CLICK.LONG); }
        this._padB = pressed(GB.B);
        /* X: inventario, Y: chat, Start: pausa (flanco) */
        if (pressed(GB.X) && !this._padX) { this.engine.toggleInventory(); }
        this._padX = pressed(GB.X);
        if (pressed(GB.Y) && !this._padY) { this.engine.toggleChat(); }
        this._padY = pressed(GB.Y);
        if (pressed(GB.START) && !this._padStart) { this.engine.togglePause(); }
        this._padStart = pressed(GB.START);
    };

    /* Mantenimiento por frame: long-press de mouse/touch */
    InputSystem.prototype.frame = function (now) {
        if (this.pointer.down && !this.pointer.longFired &&
            now - this.pointer.downSince >= this._longPressMs) {
            this.pointer.longFired = true;
            this.fireInteract(C.CLICK.LONG);
        }
    };

    RD2D.InputSystem = InputSystem;

})(RD2D);
