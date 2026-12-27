/* ============================================================
 * 14-hud.js — HUD DOM sobre el canvas
 * - Arriba izquierda: vida (corazones), rubíes, XP
 * - Arriba centro: botones Chat y Pausa
 * - Abajo centro: hotbar minimalista de 1 slot + botón inventario
 * - Panel de inventario de 25 slots
 * - Chat, pausa y controles táctiles según dispositivo
 * Todo el HUD es DOM (fuera del canvas), el juego va en canvas.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function Hud(engine) {
        this.engine = engine;
        this.el = null;           /* contenedor raíz del HUD */
        this.btns = {};           /* referencias DOM */
        this.invOpen = false;
        this.chatOpen = false;
        this.pauseOpen = false;
        this.chatLines = [];
        this.maxChatLines = 8;
        this._shownHealth = -2;
        this._shownRubies = -1;
    }

    /* Estilos básicos inline (CSS text) inyectados una sola vez */
    var STYLE_ID = 'rd2d-hud-style';
    function injectStyles() {
        if (document.getElementById(STYLE_ID)) { return; }
        var st = document.createElement('style');
        st.type = 'text/css';
        st.id = STYLE_ID;
        var css = '' +
        '#rd2d-root .rd2d-hud{position:absolute;left:0;top:0;right:0;bottom:0;pointer-events:none;font-family:sans-serif;user-select:none;-webkit-user-select:none;}' +
        '#rd2d-root .rd2d-stats{position:absolute;left:6px;top:6px;color:#fff;text-shadow:1px 1px 0 #000;font-size:14px;line-height:1.5;pointer-events:none;}' +
        '#rd2d-root .rd2d-hearts{letter-spacing:1px;}' +
        '#rd2d-root .rd2d-topbtns{position:absolute;left:50%;top:6px;transform:translateX(-50%);-webkit-transform:translateX(-50%);pointer-events:auto;}' +
        '#rd2d-root .rd2d-btn{display:inline-block;pointer-events:auto;cursor:pointer;background:rgba(30,30,30,0.75);color:#fff;border:2px solid #888;border-radius:6px;padding:4px 12px;margin:0 3px;font-size:13px;}' +
        '#rd2d-root .rd2d-hotbar{position:absolute;left:50%;bottom:8px;transform:translateX(-50%);-webkit-transform:translateX(-50%);pointer-events:auto;text-align:center;}' +
        '#rd2d-root .rd2d-slot{display:inline-block;vertical-align:middle;width:44px;height:44px;background:rgba(0,0,0,0.55);border:2px solid #ccc;border-radius:4px;position:relative;}' +
        '#rd2d-root .rd2d-slot img{width:100%;height:100%;image-rendering:pixelated;}' +
        '#rd2d-root .rd2d-inv-btn{display:inline-block;vertical-align:middle;margin-left:8px;cursor:pointer;background:rgba(30,30,30,0.75);color:#fff;border:2px solid #888;border-radius:6px;padding:10px 12px;font-size:13px;pointer-events:auto;}' +
        '#rd2d-root .rd2d-touch{position:absolute;bottom:70px;left:0;right:0;pointer-events:none;}' +
        '#rd2d-root .rd2d-tbtn{position:absolute;width:56px;height:56px;border-radius:28px;background:rgba(255,255,255,0.25);border:2px solid rgba(255,255,255,0.6);color:#fff;font-size:20px;text-align:center;line-height:52px;pointer-events:auto;}' +
        '#rd2d-root .rd2d-tbtn-left{left:14px;bottom:14px;}' +
        '#rd2d-root .rd2d-tbtn-right{left:84px;bottom:14px;}' +
        '#rd2d-root .rd2d-tbtn-jump{right:14px;bottom:14px;}' +
        '#rd2d-root .rd2d-panel{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);-webkit-transform:translate(-50%,-50%);background:rgba(20,20,26,0.94);border:2px solid #666;border-radius:10px;color:#fff;padding:14px;pointer-events:auto;max-width:90%;max-height:80%;overflow:auto;}' +
        '#rd2d-root .rd2d-inv-grid{display:block;}' +
        '#rd2d-root .rd2d-inv-slot{display:inline-block;width:44px;height:44px;margin:2px;background:rgba(255,255,255,0.08);border:2px solid #555;border-radius:4px;vertical-align:middle;cursor:pointer;position:relative;}' +
        '#rd2d-root .rd2d-inv-slot.sel{border-color:#FFD700;}' +
        '#rd2d-root .rd2d-inv-slot img{width:100%;height:100%;image-rendering:pixelated;}' +
        '#rd2d-root .rd2d-inv-slot .n{position:absolute;right:2px;bottom:0;color:#fff;font-size:11px;text-shadow:1px 1px 0 #000;}' +
        '#rd2d-root .rd2d-inv-close{margin-top:8px;text-align:center;}' +
        '#rd2d-root .rd2d-chatlog{position:absolute;left:6px;bottom:64px;color:#fff;font-size:12px;text-shadow:1px 1px 0 #000;pointer-events:none;max-width:60%;}' +
        '#rd2d-root .rd2d-chatlog .ln{background:rgba(0,0,0,0.35);padding:1px 6px;margin-top:1px;border-radius:3px;}' +
        '#rd2d-root .rd2d-chatbox{position:absolute;left:6px;bottom:64px;right:120px;pointer-events:auto;}' +
        '#rd2d-root .rd2d-chatbox input{width:100%;box-sizing:border-box;padding:6px 8px;border-radius:6px;border:2px solid #888;background:rgba(0,0,0,0.7);color:#fff;font-size:14px;}' +
        '#rd2d-root .rd2d-pausebox{text-align:center;min-width:220px;}' +
        '#rd2d-root .rd2d-pausebox .tt{font-size:18px;margin-bottom:12px;}' +
        '#rd2d-root .rd2d-hidden{display:none !important;visibility:hidden !important;}' +
        '@media (max-width:640px){#rd2d-root .rd2d-stats{font-size:12px;}}';
        if (st.styleSheet) { st.styleSheet.cssText = css; }  /* IE */
        else { st.appendChild(document.createTextNode(css)); }
        document.getElementsByTagName('head')[0].appendChild(st);
    }

    /* ---------- Construcción del HUD ---------- */
    Hud.prototype.build = function () {
        var self = this;
        injectStyles();
        var root = self.engine.container;
        self.el = document.createElement('div');
        self.el.className = 'rd2d-hud';
        root.appendChild(self.el);

        /* --- Stats (vida, rubíes, xp) --- */
        var stats = document.createElement('div');
        stats.className = 'rd2d-stats';
        stats.innerHTML =
            '<div class="rd2d-hearts" id="rd2d-hearts"></div>' +
            '<div id="rd2d-rubies"></div>' +
            '<div id="rd2d-xp" style="font-size:12px;color:#7FFF7F"></div>';
        self.el.appendChild(stats);
        self.btns.hearts = stats.getElementsByTagName('div')[0];
        self.btns.rubies = stats.getElementsByTagName('div')[1];
        self.btns.xp = stats.getElementsByTagName('div')[2];

        /* --- Botones superiores: chat y pausa --- */
        var top = document.createElement('div');
        top.className = 'rd2d-topbtns';
        top.innerHTML = '<span class="rd2d-btn" id="rd2d-chat-btn">Chat</span>' +
                        '<span class="rd2d-btn" id="rd2d-pause-btn">Pausa</span>';
        self.el.appendChild(top);
        self.btns.chat = document.getElementById('rd2d-chat-btn');
        self.btns.pause = document.getElementById('rd2d-pause-btn');
        RD2D.onEvent(self.btns.chat, 'click', function () { self.engine.toggleChat(); });
        RD2D.onEvent(self.btns.pause, 'click', function () { self.engine.togglePause(); });

        /* --- Hotbar minimalista: 1 slot + botón inventario --- */
        var hot = document.createElement('div');
        hot.className = 'rd2d-hotbar';
        hot.innerHTML = '<span class="rd2d-slot" id="rd2d-hand-slot"><img alt=""></span>' +
                        '<span class="rd2d-inv-btn" id="rd2d-inv-btn">Inventario</span>';
        self.el.appendChild(hot);
        self.btns.handSlot = document.getElementById('rd2d-hand-slot');
        self.btns.invBtn = document.getElementById('rd2d-inv-btn');
        self.btns.handImg = self.btns.handSlot.getElementsByTagName('img')[0];
        RD2D.onEvent(self.btns.invBtn, 'click', function () { self.engine.toggleInventory(); });
        RD2D.onEvent(self.btns.handSlot, 'click', function () { self.engine.toggleInventory(); });

        /* --- Chat log + input --- */
        var log = document.createElement('div');
        log.className = 'rd2d-chatlog';
        self.el.appendChild(log);
        self.btns.chatLog = log;

        var chatbox = document.createElement('div');
        chatbox.className = 'rd2d-chatbox rd2d-hidden';
        chatbox.innerHTML = '<input type="text" maxlength="120" placeholder="Escribe un mensaje...">';
        self.el.appendChild(chatbox);
        self.btns.chatInput = chatbox.getElementsByTagName('input')[0];
        RD2D.onEvent(self.btns.chatInput, 'keydown', function (e) {
            var k = e.keyCode || e.which;
            if (k === 13) {
                var v = self.btns.chatInput.value;
                if (U.trim(v).length > 0) { self.engine.sendChat(v); }
                self.btns.chatInput.value = '';
                self.engine.toggleChat();
                U.preventDefault(e);
            }
            if (k === 27) { self.engine.toggleChat(); }
            e.stopPropagation ? e.stopPropagation() : (e.cancelBubble = true);
        });

        /* --- Panel de inventario (25 slots) --- */
        self.buildInventoryPanel();

        /* --- Panel de pausa --- */
        self.buildPausePanel();

        /* --- Botones táctiles si el dispositivo es móvil --- */
        if (self.engine.input.deviceType === 'mobile') { self.buildTouchControls(); }

        self.updateStats(true);
        self.updateHotbar(true);
        return self;
    };

    Hud.prototype.buildInventoryPanel = function () {
        var self = this;
        var panel = document.createElement('div');
        panel.className = 'rd2d-panel rd2d-hidden';
        var html = '<div style="text-align:center;margin-bottom:8px">Inventario</div><div class="rd2d-inv-grid">';
        var i;
        for (i = 0; i < C.WORLD.INVENTORY_SIZE; i++) {
            html += '<span class="rd2d-inv-slot" data-idx="' + i + '"><img alt=""><span class="n"></span></span>';
        }
        html += '</div><div class="rd2d-inv-close"><span class="rd2d-btn" id="rd2d-inv-close-btn">Cerrar</span></div>';
        panel.innerHTML = html;
        self.el.appendChild(panel);
        self.btns.invPanel = panel;
        self.btns.invSlots = panel.getElementsByTagName('span');
        var slots = panel.getElementsByTagName('span'), j;
        function clickSlot(e) {
            var t = RD2D.eventTarget(e);
            var idx = parseInt(t.getAttribute('data-idx'), 10);
            if (!isNaN(idx)) { self.engine.selectHandItem(idx); }
            U.preventDefault(e);
        }
        for (j = 0; j < slots.length; j++) {
            if (slots[j].className === 'rd2d-inv-slot') {
                RD2D.onEvent(slots[j], 'click', clickSlot);
            }
        }
        RD2D.onEvent(document.getElementById('rd2d-inv-close-btn'), 'click', function () {
            self.engine.toggleInventory();
        });
    };

    Hud.prototype.buildPausePanel = function () {
        var self = this;
        var panel = document.createElement('div');
        panel.className = 'rd2d-panel rd2d-hidden rd2d-pausebox';
        panel.innerHTML = '<div class="tt">Pausa</div>' +
            '<div><span class="rd2d-btn" id="rd2d-resume-btn">Reanudar</span></div>';
        self.el.appendChild(panel);
        self.btns.pausePanel = panel;
        RD2D.onEvent(document.getElementById('rd2d-resume-btn'), 'click', function () {
            self.engine.togglePause();
        });
    };

    Hud.prototype.buildTouchControls = function () {
        var self = this;
        var t = document.createElement('div');
        t.className = 'rd2d-touch';
        t.innerHTML = '<span class="rd2d-tbtn rd2d-tbtn-left">&#9664;</span>' +
                      '<span class="rd2d-tbtn rd2d-tbtn-right">&#9654;</span>' +
                      '<span class="rd2d-tbtn rd2d-tbtn-jump">&#8679;</span>';
        self.el.appendChild(t);
        var btns = t.getElementsByTagName('span');
        self.engine.input.registerTouchButton('left', btns[0]);
        self.engine.input.registerTouchButton('right', btns[1]);
        self.engine.input.registerTouchButton('jump', btns[2]);
    };

    /* ---------- Actualizaciones ---------- */
    Hud.prototype.updateStats = function (force) {
        var p = this.engine.player;
        var h = p.health, r = p.rubies;
        if (force || h !== this._shownHealth) {
            this._shownHealth = h;
            var html = '';
            if (h < 0) {
                html = '<span title="Inmortal">&#8734;</span>';
            } else {
                var hearts = Math.ceil(h / 10), i;
                if (hearts > 10) { hearts = 10; }
                for (i = 0; i < hearts; i++) { html += '&#9829;'; }
                var empty = 10 - hearts;
                for (i = 0; i < empty; i++) { html += '<span style="opacity:.35">&#9829;</span>'; }
            }
            this.btns.hearts.innerHTML = html;
        }
        if (force || r !== this._shownRubies) {
            this._shownRubies = r;
            var rubyTex = this.engine.getRuby();
            var rubyImg = (rubyTex && rubyTex.ready && rubyTex.img) ? rubyTex.img.src : '';
            this.btns.rubies.innerHTML = (rubyImg ? '<img src="' + rubyImg + '" style="width:14px;height:14px;vertical-align:-2px" alt="R"> ' : 'R: ') +
                r + ' <span style="font-size:12px;opacity:.85">rubíes</span>';
        }
        this.btns.xp.innerHTML = (p.xpLevel > 0 || p.xpPercent > 0) ? ('Nivel ' + p.xpLevel + ' · ' + p.xpPercent + '%') : '';
    };

    Hud.prototype.updateHotbar = function (force) {
        var self = this, eng = self.engine;
        var itemId = eng.player.itemInHand();
        var tex = eng.textures.get(C.ASSET_TYPE.ITEM + ':' + itemId);
        if (tex && tex.ready && tex.img) {
            if (self.btns.handImg.src !== tex.img.src) { self.btns.handImg.src = tex.img.src; }
        } else {
            self.btns.handImg.src = '';
            self.btns.handImg.removeAttribute ? self.btns.handImg.removeAttribute('src') : (self.btns.handImg.src = '');
            if (tex) { eng.textures.request(C.ASSET_TYPE.ITEM, itemId); }
        }
        /* Refrescar panel de inventario si está abierto */
        if (self.invOpen) { self.refreshInventoryPanel(); }
    };

    Hud.prototype.refreshInventoryPanel = function () {
        var self = this, eng = self.engine;
        var slots = self.btns.invPanel.getElementsByTagName('span'), i, el, itemId, tex, img, cnt;
        for (i = 0; i < slots.length; i++) {
            el = slots[i];
            if (el.className.indexOf('rd2d-inv-slot') < 0) { continue; }
            var idx = parseInt(el.getAttribute('data-idx'), 10);
            if (isNaN(idx)) { continue; }
            itemId = eng.player.inventory[idx] || 0;
            img = el.getElementsByTagName('img')[0];
            cnt = el.getElementsByTagName('span')[0];
            tex = itemId ? eng.textures.get(C.ASSET_TYPE.ITEM + ':' + itemId) : null;
            if (tex && tex.ready && tex.img) {
                if (img.src !== tex.img.src) { img.src = tex.img.src; }
                img.style.display = '';
            } else {
                img.src = '';
                img.style.display = 'none';
                if (tex) { eng.textures.request(C.ASSET_TYPE.ITEM, itemId); }
            }
            if (cnt) { cnt.innerHTML = idx === eng.player.handIndex ? '&#9998;' : ''; }
            el.className = 'rd2d-inv-slot' + (idx === eng.player.handIndex ? ' sel' : '');
        }
    };

    /* ---------- Paneles: abrir / cerrar ---------- */
    Hud.prototype.showInventory = function (open) {
        this.invOpen = open;
        if (open) { this.refreshInventoryPanel(); }
        this.btns.invPanel.className = 'rd2d-panel' + (open ? '' : ' rd2d-hidden');
    };

    Hud.prototype.showChat = function (open) {
        this.chatOpen = open;
        this.btns.chatInput.parentNode.className = 'rd2d-chatbox' + (open ? '' : ' rd2d-hidden');
        if (open) {
            try { this.btns.chatInput.focus(); } catch (ex) {}
        }
    };

    Hud.prototype.showPause = function (open) {
        this.pauseOpen = open;
        this.btns.pausePanel.className = 'rd2d-panel rd2d-pausebox' + (open ? '' : ' rd2d-hidden');
    };

    /* ---------- Chat log ---------- */
    Hud.prototype.addChatLine = function (text) {
        var line = document.createElement('div');
        line.className = 'ln';
        line.innerHTML = U.escapeHTML(text);
        this.btns.chatLog.appendChild(line);
        this.chatLines.push(text);
        while (this.chatLines.length > this.maxChatLines) {
            this.chatLines.shift();
            if (this.btns.chatLog.firstChild) { this.btns.chatLog.removeChild(this.btns.chatLog.firstChild); }
        }
    };

    RD2D.Hud = Hud;

})(RD2D);
