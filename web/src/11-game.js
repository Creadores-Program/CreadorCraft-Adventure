/* 11-game.js — Sesión de juego del cliente.
 *
 * Flujo completo al entrar a un servidor:
 *   1. WakeUp a la API (POST 0x00; resultado ignorado).
 *   2. MasterToken guardado -> POST /get-ticket (ticket de 6 bytes, ~10s).
 *   3. Conexión WebSocket (wss:// preferente) -> LoginDatapacket.
 *   4. Etapas de carga: Conectando -> Generando terreno (LevelPacket)
 *      -> Cargando recursos (AssetsPacket) -> ¡Entrando! (DonePacket).
 *   5. Glue con el motor RetroDual2D, cargado BAJO DEMANDA y desacoplado:
 *      si el motor falla, la UI local sigue siendo navegable.
 *
 * Keepalive: Ping cada 15s + watchdog de 120s sin datos (timeout).
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var on = CCAW.compat.on;
    var off = CCAW.compat.off;
    var preventDefault = CCAW.compat.preventDefault;

    function $(id) { return window.document.getElementById(id); }

    function CCAGame() {
        this.engine = null;        /* instancia RetroDual2DEngine (o null) */
        this.engineLoading = false;
        this.engineFailed = false;
        this.inGame = false;
        this.session = null;       /* { addr, name, ws, stage, gotLevel, gotAssets, doneSent } */
        this._pingTimer = null;
        this._stageTimers = [];
        this._engineHandlers = [];
        this._disconnectShown = false;
    }

    CCAGame.prototype.str = function (key) {
        var s = (CCAW.config && CCAW.config.strings) || {};
        return s[key] !== undefined ? s[key] : key;
    };

    /* ================= Etapas de carga ================= */

    CCAGame.prototype._setStage = function (n) {
        if (!this.session) { return; }
        this.session.stage = n;
        var i, el;
        for (i = 1; i <= 4; i++) {
            el = $('load-stage-' + i);
            if (!el) { continue; }
            el.className = 'load-stage' + (i < n ? ' done' : (i === n ? ' active' : ''));
        }
    };

    /* ================= Motor (desacoplado) ================= */

    /** Carga perezosa del motor via <script>. cb(ok:boolean). */
    CCAGame.prototype._ensureEngine = function (cb) {
        var self = this;
        if (this.engineFailed) { if (cb) { cb(false); } return; }
        if (window.RD2D && window.RetroDual2DEngine) {
            if (cb) { cb(true); }
            return;
        }
        if (this.engineLoading) { return; }
        this.engineLoading = true;
        var head = window.document.getElementsByTagName('head')[0] || window.document.body;
        if (!head) { this.engineFailed = true; if (cb) { cb(false); } return; }
        var done = false;
        function finish(ok) {
            if (done) { return; }
            done = true;
            self.engineLoading = false;
            self.engineFailed = !ok;
            if (cb) { cb(ok); }
        }
        var script = window.document.createElement('script');
        script.type = 'text/javascript';
        script.src = (CCAW.config && CCAW.config.engineScript) || 'js/retrodual2d.min.js';
        on(script, 'load', function () {
            finish(!!(window.RD2D && window.RetroDual2DEngine));
        });
        on(script, 'error', function () { finish(false); });
        /* Red de seguridad para navegadores sin evento load/error. */
        window.setTimeout(function () {
            if (done) { return; }
            finish(!!(window.RD2D && window.RetroDual2DEngine));
        }, 8000);
        head.appendChild(script);
    };

    /** Crea el motor y conecta los eventos de red (una sola vez por sesión). */
    CCAGame.prototype._startEngine = function () {
        var self = this;
        var container = $('game-container');
        if (!container) { return false; }
        /* El contenedor debe estar limpio para la instancia actual. */
        while (container.firstChild) { container.removeChild(container.firstChild); }
        try {
            this.engine = new window.RetroDual2DEngine('game-container');
        } catch (e) {
            this.engineFailed = true;
            this.engine = null;
            return false;
        }
        this._bindEngineEvents();
        /* El bucle de ticks + render arranca con start(). */
        this.engine.start();
        return true;
    };

    CCAGame.prototype._bindEngineEvents = function () {
        var self = this;
        var eng = this.engine;
        if (!eng) { return; }
        var proto = CCAW.proto;

        function send(bytes) {
            if (self.session) {
                CCAW.ws.send(bytes);
            }
        }

        /* Movimiento propio: MoveDatapacket con id mundial 0 (jugador). */
        this._engineHandlers.push(eng.on('selfMove', function (x, y) {
            send(proto.encodeMove(0, x, y));
        }));
        /* Interacción (bloque o entidad, con oclusión aplicada por el motor). */
        this._engineHandlers.push(eng.on('interact', function (t) {
            send(proto.encodeInteract(t.clickType, t.x, t.y, t.entityWorldId));
        }));
        /* Chat. */
        this._engineHandlers.push(eng.on('chatSend', function (text) {
            send(proto.encodeChat(text));
        }));
        /* Pausa: enviar y sonido de clic (UI). */
        this._engineHandlers.push(eng.on('pauseChanged', function (paused) {
            send(proto.encodeSetPause(paused));
            CCAW.audio.playClick();
        }));
        /* Respuestas de UI del servidor: clic de UI. */
        this._engineHandlers.push(eng.on('uiResponse', function (resp) {
            send(proto.encodeUIResponse(resp));
        }));
        /* Slot activo de la mano (ushort según ProtocolLib). */
        this._engineHandlers.push(eng.on('requestSetItemHand', function (idx) {
            send(proto.encodeSetItemHand(idx));
        }));
        /* Chat abierto con teclado: clic de UI (wrap desacoplado). */
        var origToggle = eng.toggleChat;
        if (typeof origToggle === 'function') {
            eng.toggleChat = function () {
                CCAW.audio.playClick();
                return origToggle.apply(eng, arguments);
            };
        }
        var origToggleInv = eng.toggleInventory;
        if (typeof origToggleInv === 'function') {
            eng.toggleInventory = function () {
                CCAW.audio.playClick();
                return origToggleInv.apply(eng, arguments);
            };
        }
    };

    /** Entrega un frame del servidor al motor (si existe). */
    CCAGame.prototype._applyToEngine = function (bytes) {
        if (this.engine && typeof this.engine.parseServerPacket === 'function') {
            try {
                this.engine.parseServerPacket(bytes);
            } catch (e) {
                if (CCAW.config && CCAW.config.debug && window.console) {
                    window.console.log('CCA parse error: ' + e);
                }
            }
        }
    };

    /* ================= Sesión ================= */

    CCAGame.prototype.enter = function (addr, name) {
        var self = this;
        if (this.session) { this.abort('busy'); }

        CCAW.audio.stopMenuMusic();
        this.session = {
            addr: addr,
            name: name || addr,
            ws: null,
            stage: 1,
            gotLevel: false,
            gotAssets: false,
            doneSent: false,
            ticket: null,
            /* Rich Presence: ¿es el servidor oficial? (configura el
             * estado 2 frente al 3 en 14-discord.js). */
            isOfficial: !!(CCAW.config && CCAW.config.officialServerUrl &&
                           addr === CCAW.config.officialServerUrl)
        };
        CCAW.ui.show('screen-gameload');
        this._setStage(1);

        /* 1) WakeUp: despertar la API gratuita (ignora resultado). */
        CCAW.auth.wakeup();

        /* 2) ¿Tenemos cuenta? */
        var account = CCAW.ui.account;
        if (!account.token || account.token.length !== 32) {
            this._failWith(this.str('game.loginRequired'), function () {
                CCAW.ui.show('screen-account');
            });
            return;
        }

        /* 3) Ticket de 6 bytes (válido ~10s: conectar justo después). */
        var host = CCAW.auth.hostFromUrl(addr);
        CCAW.auth.getTicket(account.token, host, function (res) {
            if (!self.session) { return; } /* cancelado */
            if (!res.ok || !res.ticket) {
                self._failWith(self.str('game.ticketFail'), function () {
                    CCAW.ui.show('screen-play');
                });
                return;
            }
            self.session.ticket = res.ticket;
            self._connect();
        });
    };

    CCAGame.prototype._connect = function () {
        var self = this;
        var session = this.session;
        if (!session) { return; }

        if (!CCAW.ws.isSupported()) {
            this._failWith(this.str('game.wsUnsupported'), function () {
                CCAW.ui.show('screen-play');
            });
            return;
        }
        if (!CCAW.ws.isBinarySupported()) {
            this._failWith(this.str('game.binUnsupported'), function () {
                CCAW.ui.show('screen-play');
            });
            return;
        }

        var started = CCAW.ws.connect(session.addr, {
            onOpen: function () {
                if (!self.session) { return; }
                /* LoginDatapacket: plataforma DETECTADA (byte oficial de
                 * Protocol-Doc; respaldo 0x12 Web si no se puede
                 * determinar) + idioma estático del build. */
                var lang = (CCAW.config && CCAW.config.lang) || 'en';
                var platform = CCAW.proto.detectPlatform();
                if (CCAW.config && CCAW.config.debug) {
                    var info = CCAW.proto.platformInfo();
                    try {
                        if (window.console && typeof window.console.log === 'function') {
                            window.console.log('[CCA] Login plataforma: ' +
                                info.hex + ' (' + info.name + ')');
                        }
                    } catch (e) { /* consola ausente: ignorado */ }
                }
                CCAW.ws.send(CCAW.proto.encodeLogin(platform, lang, self.session.ticket));
                CCAW.ws.startWatchdog(120000, function () {
                    self._onDisconnected(self.str('game.timeout'), true);
                });
                self._startPingLoop();
            },
            onMessage: function (bytes) {
                self._onServerFrame(bytes);
            },
            onClose: function (reason) {
                self._onDisconnected(reason, false);
            },
            onError: function (msg) {
                if (CCAW.config && CCAW.config.debug && window.console) {
                    window.console.log('CCA ws error: ' + msg);
                }
            }
        });
        if (!started) {
            this._failWith(this.str('game.wsUnsupported'), function () {
                CCAW.ui.show('screen-play');
            });
        }
    };

    CCAGame.prototype._onServerFrame = function (bytes) {
        var session = this.session;
        if (!session) { return; }
        CCAW.ws.notifyActivity();

        var sniff = CCAW.proto.sniffServerPacket(bytes);
        var op = sniff.op;

        /* Ping entrante: se responde inmediatamente (heartbeat bidireccional). */
        if (op === CCAW.proto.OP.PING) {
            CCAW.ws.send(CCAW.proto.encodePing());
            return;
        }

        /* Desconexión con motivo: mensaje limpio y vuelta al submenú. */
        if (op === CCAW.proto.OP.DISCONNECT) {
            var reason = sniff.reason || '';
            this._onDisconnected(reason, false);
            return;
        }

        /* UI abierta por el servidor: clic de UI. */
        if (op === CCAW.proto.OP.UI) {
            CCAW.audio.playClick();
        }

        /* Etapas de carga guiadas por el protocolo real. */
        if (!session.gotLevel && op === CCAW.proto.OP.LEVEL) {
            session.gotLevel = true;
            if (!session.doneSent) { this._setStage(2); }
        }
        if (!session.gotAssets && op === CCAW.proto.OP.ASSETS) {
            session.gotAssets = true;
            if (!session.doneSent) { this._setStage(3); }
        }

        /* Entrega al motor (si ya está listo). */
        if (this.inGame) {
            this._applyToEngine(bytes);
            return;
        }

        /* Buffers previos al arranque del motor (assets/level llegan rápido). */
        if (!session.preBuffer) { session.preBuffer = []; }
        session.preBuffer.push(bytes);

        if (session.gotLevel && session.gotAssets && !session.doneSent) {
            session.doneSent = true;
            this._setStage(4);
            var self = this;
            /* Pequeña tregua para que el motor prepare texturas. */
            this._stageTimers.push(window.setTimeout(function () {
                CCAW.ws.send(CCAW.proto.encodeDone());
                self._revealGame();
            }, 700));
        }
    };

    CCAGame.prototype._revealGame = function () {
        var self = this;
        var session = this.session;
        if (!session) { return; }
        this._ensureEngine(function (ok) {
            if (!session) { return; } /* cancelado mientras cargaba */
            if (!ok) {
                self._failWith(self.str('game.engineMissing'), function () {
                    CCAW.ui.show('screen-play');
                });
                return;
            }
            if (!self._startEngine()) {
                self._failWith(self.str('game.engineMissing'), function () {
                    CCAW.ui.show('screen-play');
                });
                return;
            }
            self.inGame = true;
            CCAW.ui.show('screen-game');
            /* Rich Presence: estado 2 (oficial) o 3 (comunidad) con
             * nombre/direccion; no-op seguro sin puente. */
            if (CCAW.discord) {
                CCAW.discord.setServer(session.isOfficial,
                                        session.name, session.addr);
            }
            /* Reproduce todo lo que llegó antes del arranque. */
            if (session.preBuffer) {
                var i;
                for (i = 0; i < session.preBuffer.length; i++) {
                    self._applyToEngine(session.preBuffer[i]);
                }
                session.preBuffer = null;
            }
        });
    };

    CCAGame.prototype._startPingLoop = function () {
        var self = this;
        this._stopPingLoop();
        this._pingTimer = window.setInterval(function () {
            if (!self.session || !CCAW.ws.isConnected()) {
                self._stopPingLoop();
                return;
            }
            CCAW.ws.send(CCAW.proto.encodePing());
        }, 15000);
    };
    CCAGame.prototype._stopPingLoop = function () {
        if (this._pingTimer) {
            window.clearInterval(this._pingTimer);
            this._pingTimer = null;
        }
    };

    CCAGame.prototype._onDisconnected = function (reason, wasTimeout) {
        if (!this.session) { return; }
        this._cleanupSession();
        var text = this.str('game.disconnected');
        if (reason) { text += '\n' + reason; }
        if (wasTimeout) { text = this.str('game.timeout'); }
        var self = this;
        this._failWith(text, function () {
            CCAW.ui.show('screen-play');
            self._maybeEngineMenu();
        });
    };

    /** Tras salir del juego el menú sigue vivo aunque el motor haya fallado. */
    CCAGame.prototype._maybeEngineMenu = function () { /* reservado para uso futuro */ };

    CCAGame.prototype._cleanupSession = function () {
        this._stopPingLoop();
        var i;
        for (i = 0; i < this._stageTimers.length; i++) {
            window.clearTimeout(this._stageTimers[i]);
        }
        this._stageTimers = [];
        if (this.session) {
            this.session = null;
        }
        this.inGame = false;
    };

    /** Sale con desconexión limpia (aviso al servidor + cierre). */
    CCAGame.prototype.abort = function (why) {
        if (!this.session) { return; }
        try {
            if (CCAW.ws.isConnected()) {
                CCAW.ws.send(CCAW.proto.encodeDisconnect('client-exit'));
            }
        } catch (e) { /* ignorado */ }
        CCAW.ws.close('closed-by-user');
        this._cleanupSession();
        CCAW.audio.startMenuMusic();
        CCAW.ui.show(why === 'exit' ? 'screen-menu' : 'screen-play');
    };

    /** Error de sesión con modal + callback de vuelta. */
    CCAGame.prototype._failWith = function (text, after) {
        var self = this;
        CCAW.ws.close('error');
        this._cleanupSession();
        CCAW.ui.modal(this.str('modal.error'), text, [
            { label: this.str('common.accept'), primary: true, fn: function () {
                if (typeof after === 'function') { after(); }
                CCAW.audio.startMenuMusic();
            } }
        ]);
    };

    CCAW.game = new CCAGame();
})(this);
