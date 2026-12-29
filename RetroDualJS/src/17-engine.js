/* ============================================================
 * 17-engine.js — Núcleo RetroDual2DEngine + API pública
 *
 * new RetroDual2DEngine(containerId)
 *   - monta <canvas> al 100% del <div> contenedor
 *   - bucle de tick (20 tps) + render (rAF con fallback)
 *
 * API pública (métodos "protocol-*"):
 *   Mundo:    setLevel(maxX, blocks[]), setLiquidBlocks(ids),
 *             setVoidBlocks(ids), updateBlock(index,id),
 *             bulkBlockUpdate(indices[], ids[]), getBlock(x,y)
 *   Assets:   setAssetsBaseUrl(url), registerAsset(id,version,type),
 *             preloadAround(player)  [caché ±1 pantalla]
 *   Jugador:  setPlayerEntity(id), setSpawn(x,y), setHealth(v),
 *             setRubies(n), setXP(level,pct), setInventory(items),
 *             setItemByIndex(idx,id), setItemHand(idx),
 *             setSpeed(v), setGravity(on), moveSelf(x,y)
 *   Entidades: spawnEntity(assetId,worldId,x,y,name),
 *             moveEntity(worldId,x,y), removeEntity(worldId)
 *   Ambiente: setAmbient(on), setBackgroundColor(r,g,b),
 *             setBackgroundAsset(id), setTime(ticks), setWeather(id)
 *   Audio:    playSound(id), stopSound(id), playSoundAt(id,x,y)
 *   UI/HUD:   showUI(ui,cb), toggleInventory(), toggleChat(),
 *             togglePause(), setPaused(on), addChatMessage(text),
 *             selectHandItem(idx)
 *   Red:      encodePacket helpers + parseServerPacket(bytes)
 *             -> mapea 1:1 a los DataPackets del protocolo
 * ============================================================ */
(function (RD2D, window) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* ============ Constructor ============ */
    function RetroDual2DEngine(containerId) {
        if (!(this instanceof RetroDual2DEngine)) { return new RetroDual2DEngine(containerId); }
        RD2D.EventEmitter.call(this);

        var self = this;
        self.containerId = containerId;
        self.container = document.getElementById(containerId);
        if (!self.container) { throw new Error('RetroDual2D: contenedor no encontrado: ' + containerId); }

        /* --- Canvas al 100% del contenedor --- */
        self.canvas = document.createElement('canvas');
        self.canvas.style.position = 'absolute';
        self.canvas.style.left = '0';
        self.canvas.style.top = '0';
        self.canvas.style.width = '100%';
        self.canvas.style.height = '100%';
        self.canvas.style.touchAction = 'none';
        if (self.container.style.position === '' || self.container.style.position === 'static') {
            self.container.style.position = 'relative';
        }
        self.container.appendChild(self.canvas);
        self.ctx = RD2D.get2D(self.canvas);
        self.container.className = (self.container.className || '') + ' rd2d-root';
        if (!self.ctx) {
            /* Navegador sin canvas 2D: degradación a texto */
            self.canvas.innerHTML = 'Tu navegador no soporta canvas.';
        }

        /* --- Subsistemas --- */
        self.world = new RD2D.World();
        self.textures = new RD2D.TextureStore();
        self.audio = new RD2D.AudioSystem();
        self.collision = new RD2D.CollisionSystem(self.world);
        self.physics = new RD2D.Physics(self.collision);
        self.camera = new RD2D.Camera(self.world);
        self.player = new RD2D.Player();
        self.entities = [];
        self._entitiesById = {};
        self.input = new RD2D.InputSystem(self);
        self.interact = new RD2D.InteractSystem(self);
        self.ui = new RD2D.UIFrame(self);

        /* --- Estado --- */
        self.paused = false;
        self.running = false;
        self._rafId = 0;
        self._lastTick = 0;
        self._lastFrame = 0;
        self._tickCount = 0;
        self._now = Date.now();
        self._precacheDone = false;

        /* --- Resize observer manual (ES3: window.resize + sondeo) --- */
        self._lastW = 0; self._lastH = 0;

        /* --- Assets por defecto: sol/luna/nubes/rubí se registran al
               establecer la URL base (registerAsset o setAssetsBaseUrl) --- */
        self._assetsDeclared = false;

        /* --- HUD (después del input para detectDevice) --- */
        self.input.bind();
        self.hud = new RD2D.Hud(self);
        self.hud.build();

        /* --- Input -> interacción --- */
        var interactSys = self.interact;
        self.input.onInteract(function (clickType) {
            if (self.paused) { return; }
            interactSys.execute(clickType);
        });

        /* --- Audio unlock en primer gesto --- */
        function unlockOnce() {
            self.audio.unlock();
            RD2D.offEvent(document, 'mousedown', unlockOnce);
            RD2D.offEvent(document, 'touchstart', unlockOnce);
            RD2D.offEvent(document, 'keydown', unlockOnce);
        }
        RD2D.onEvent(document, 'mousedown', unlockOnce);
        RD2D.onEvent(document, 'touchstart', unlockOnce);
        RD2D.onEvent(document, 'keydown', unlockOnce);

        /* --- Resize --- */
        function onResize() { self._resize(); }
        RD2D.onEvent(window, 'resize', onResize);
        self._resize();

        /* --- Textura cargada -> refrescar HUD/hitbox --- */
        self.textures.onLoaded = function (key, tex) {
            if (tex.type === C.ASSET_TYPE.ENTITY) {
                self._refreshEntityHitboxes(tex.id);
            }
            if (tex.type === C.ASSET_TYPE.ITEM) {
                self.hud.updateHotbar(true);
            }
            self.emit('textureLoaded', key, tex);
        };
    }

    RD2D.inherit(RetroDual2DEngine, RD2D.EventEmitter);

    /* ============ Bucle principal ============ */
    RetroDual2DEngine.prototype.start = function () {
        var self = this;
        if (self.running) { return self; }
        self.running = true;
        /* Reloj único: Date.now() SIEMPRE (el timestamp de rAF usa otro
         * origen en navegadores modernos y rompería el acumulador). */
        self._lastTick = Date.now();
        self._lastFrame = self._lastTick;

        function frameLoop() {
            if (!self.running) { return; }
            self._now = Date.now();
            self._sondeoResize();
            if (!self.paused) {
                /* Ticks a 20/s con acumulador */
                var acc = self._now - self._lastTick;
                var steps = 0;
                while (acc >= C.ENGINE.TICK_MS && steps < 5) {
                    self._tick();
                    self._lastTick += C.ENGINE.TICK_MS;
                    acc -= C.ENGINE.TICK_MS;
                    steps++;
                }
                if (steps === 5) { self._lastTick = self._now; }
                self.input.frame(self._now);
                if (self.renderer) { self.renderer.render(); }
            }
            self._rafId = RD2D.rAF(frameLoop);
        }
        self._rafId = RD2D.rAF(frameLoop);
        return self;
    };

    RetroDual2DEngine.prototype.stop = function () {
        this.running = false;
        RD2D.cAF(this._rafId);
        return this;
    };

    /* Tick de simulación (20/s) */
    RetroDual2DEngine.prototype._tick = function () {
        var self = this;
        self._tickCount++;

        var st = self.input.poll();
        var p = self.player;

        /* Dirección de mirada según movimiento */
        if (st.left) { p.facing = -1; }
        if (st.right) { p.facing = 1; }

        /* Salto: solo con estado de suelo */
        p.jumping = !p.onGround && self.physics.gravityOn;

        /* Avance horizontal (activa el ciclo de caminar del atlas) */
        p.moving = !!(st.left || st.right);

        /* Física del jugador local */
        var prevX = p.x;
        var moved = self.physics.step(p, st);
        p.jumping = !p.onGround && self.physics.gravityOn;
        p.tick(self._now);

        /* Tick de entidades remotas (animación de uso) */
        var i;
        for (i = 0; i < self.entities.length; i++) {
            self.entities[i].tick(self._now);
            /* Gravedad ligera para entidades remotas no confirmada por el
               servidor: solo visual si no hubo Move reciente */
        }

        /* Cámara sigue al jugador */
        self.camera.follow(p.x, p.y, self.physics.entityW, self.physics.entityH);

        /* Caché por proximidad (ventana deslizante + TTL) cada 10 ticks */
        if (self._tickCount % 10 === 0) { self.preloadAround(); }

        /* Movimiento -> evento para la capa de red (MoveDatapacket) */
        if (moved && self._tickCount % 2 === 0) {
            self.emit('selfMove', p.x, p.y);
        }

        /* Ambiente: avance del tiempo local (1 tick = 1 game tick) */
        if (self.world.ambient) {
            self.world.time = (self.world.time + 1) % C.WORLD.TICKS_PER_DAY;
        }
        self.emit('tick', self._tickCount);
    };

    /* ============ Canvas / resize ============ */
    RetroDual2DEngine.prototype._resize = function () {
        var self = this;
        var w = self.container.clientWidth || self.container.offsetWidth || 300;
        var h = self.container.clientHeight || self.container.offsetHeight || 200;
        self._lastW = w; self._lastH = h;
        /* devicePixelRatio solo si es entero-amigable; en retro usar 1 */
        var dpr = 1;
        self.canvas.width = Math.max(1, Math.floor(w * dpr));
        self.canvas.height = Math.max(1, Math.floor(h * dpr));
        if (!self.renderer && self.ctx) {
            self.renderer = new RD2D.Renderer(self);
        }
        if (self.renderer) { self.renderer.autoScale(); }
        self.camera.resize(self.canvas.width, self.canvas.height,
                           self.renderer ? self.renderer.blockPx : C.ENGINE.BLOCK_PX);
        self.emit('resize', w, h);
    };

    RetroDual2DEngine.prototype._sondeoResize = function () {
        var w = this.container.clientWidth || 0, h = this.container.clientHeight || 0;
        if (w !== this._lastW || h !== this._lastH) { this._resize(); }
    };

    /* Conversión pantalla -> mundo (para interacción por puntero) */
    RetroDual2DEngine.prototype.screenToWorld = function (sx, sy) {
        var self = this;
        var rect = { left: 0, top: 0 };
        if (self.canvas.getBoundingClientRect) { rect = self.canvas.getBoundingClientRect(); }
        var bp = self.renderer ? self.renderer.blockPx : C.ENGINE.BLOCK_PX;
        var camX = U.mod(self.camera.x, self.world.maxX || 1);
        var wx = camX + (sx - rect.left) / bp;
        var wy = self.camera.y + (sy - rect.top) / bp;
        /* Normalizar con wrap */
        wx = U.mod(wx, self.world.maxX || 1);
        return { x: wx, y: wy };
    };

    /* ============ Mundo (protocolo) ============ */
    RetroDual2DEngine.prototype.setLevel = function (maxX, blocks) {
        var self = this;
        self.world.setDimensions(maxX, C.WORLD.MAX_Y);
        var i, n = Math.min(blocks.length, self.world.blocks.length);
        for (i = 0; i < n; i++) { self.world.blocks[i] = blocks[i]; }
        self._precacheDone = false;
        self.emit('levelLoaded', maxX);
        return self;
    };

    RetroDual2DEngine.prototype.setLiquidBlocks = function (ids) { this.world.setLiquidIds(ids); return this; };
    RetroDual2DEngine.prototype.setVoidBlocks = function (ids) { this.world.setVoidIds(ids); return this; };

    RetroDual2DEngine.prototype.updateBlock = function (index, id) {
        var ok = this.world.setBlockByIndex(index, id);
        this.emit('blockUpdated', index, id);
        /* Si el bloque nuevo necesita textura y está cerca, pedirla */
        this.preloadAround();
        return ok;
    };

    RetroDual2DEngine.prototype.bulkBlockUpdate = function (indices, ids) {
        var i, n = Math.min(indices.length, ids.length);
        for (i = 0; i < n; i++) { this.world.setBlockByIndex(indices[i], ids[i]); }
        this.emit('bulkBlockUpdated', indices, ids);
        this.preloadAround();
        return this;
    };

    RetroDual2DEngine.prototype.getBlock = function (x, y) { return this.world.getBlock(x, y); };

    /* ============ Assets (protocolo) ============ */
    RetroDual2DEngine.prototype.setAssetsBaseUrl = function (url) {
        this.textures.setBaseUrl(url);
        return this;
    };

    RetroDual2DEngine.prototype.registerAsset = function (id, version, type) {
        this.textures.register(id, version, type);
        if (type === C.ASSET_TYPE.AUDIO || type === C.ASSET_TYPE.CLICK_SOUND) {
            this.audio.registerSound(id, C.assetUrl(this.textures.baseUrl, type, id));
        }
        return this;
    };

    /* Registra el manifiesto completo del AssetsDatapacket */
    RetroDual2DEngine.prototype.setAssetsManifest = function (baseUrl, assets) {
        var self = this;
        self.setAssetsBaseUrl(baseUrl);
        var i;
        for (i = 0; i < assets.length; i++) {
            self.registerAsset(assets[i].id, assets[i].version, assets[i].type);
        }
        self._assetsDeclared = true;
        return self;
    };

    /* ============ Caché por proximidad (±1 pantalla) ============ */
    RetroDual2DEngine.prototype.preloadAround = function () {
        var self = this;
        var wld = self.world;
        if (!wld.maxX) { return self; }
        var cam = self.camera;
        var screenW = cam.viewW;
        var px = self.player.x;

        /* Ventana: desde 1 pantalla atrás hasta 1 pantalla adelante */
        var fromX = U.mod(Math.floor(px - screenW * 1), wld.maxX);
        var toSpan = Math.ceil(screenW * 2) + wld.maxY; /* + margen */
        var hotKeys = [], seen = {}, x, y, id, key, i, count;

        count = Math.ceil(screenW * 3) + 2;
        for (i = 0; i < count; i++) {
            x = U.mod(fromX + i, wld.maxX);
            for (y = 0; y < wld.maxY; y++) {
                id = wld.getBlock(x, y);
                if (id === 0) { continue; }
                key = C.ASSET_TYPE.BLOCK + ':' + id;
                if (!seen[key]) {
                    seen[key] = true;
                    hotKeys.push(key);
                    self.textures.request(C.ASSET_TYPE.BLOCK, id);
                }
            }
        }
        /* Entidades visibles + jugador + ítems del inventario */
        var ents = self.entities, j;
        for (j = 0; j < ents.length; j++) {
            if (ents[j].assetId) { self.textures.request(C.ASSET_TYPE.ENTITY, ents[j].assetId); }
        }
        if (self.player.assetId) { self.textures.request(C.ASSET_TYPE.ENTITY, self.player.assetId); }
        var inv = self.player.inventory, k;
        for (k = 0; k < inv.length; k++) {
            if (inv[k]) { self.textures.request(C.ASSET_TYPE.ITEM, inv[k]); }
        }
        /* Ambientales */
        var ambientIds = [C.ASSET_TYPE.SUN, C.ASSET_TYPE.MOON, C.ASSET_TYPE.RUBY];
        if (wld.ambient) {
            ambientIds.push(C.ASSET_TYPE.DAY_CLOUD, C.ASSET_TYPE.NIGHT_CLOUD);
            if (wld.weather === C.WEATHER.RAIN) { ambientIds.push(C.ASSET_TYPE.RAIN_CLOUD); }
        }
        var ambientId, m;
        for (m = 0; m < ambientIds.length; m++) {
            ambientId = ambientIds[m];
            var t = self.textures.get(ambientId + ':0');
            if (t) { hotKeys.push(ambientId + ':0'); self.textures.request(ambientId, 0); }
        }
        if (wld.backgroundAssetId) {
            var bgKey = C.ASSET_TYPE.BACKGROUND + ':' + wld.backgroundAssetId;
            var bgT = self.textures.get(bgKey);
            if (bgT) { hotKeys.push(bgKey); self.textures.request(C.ASSET_TYPE.BACKGROUND, wld.backgroundAssetId); }
        }

        /* Purga HOT->COOLING->EXPIRED con TTL 60s */
        self.textures.updateCache(hotKeys, Date.now());
        return self;
    };

    /* ============ Jugador (protocolo) ============ */
    RetroDual2DEngine.prototype.setPlayerEntity = function (assetId) {
        this.player.assetId = assetId;
        this._refreshEntityHitboxes(assetId);
        this.textures.request(C.ASSET_TYPE.ENTITY, assetId);
        return this;
    };

    RetroDual2DEngine.prototype.setSpawn = function (x, y) {
        this.player.spawnX = x; this.player.spawnY = y;
        this.player.x = x; this.player.y = y;
        this.camera.follow(x, y, this.physics.entityW, this.physics.entityH);
        this.preloadAround();
        this.emit('spawned', x, y);
        return this;
    };

    RetroDual2DEngine.prototype.setHealth = function (v) {
        this.player.health = v;
        this.hud.updateStats(true);
        this.emit('healthChanged', v);
        return this;
    };

    RetroDual2DEngine.prototype.setRubies = function (n) {
        this.player.rubies = n;
        this.hud.updateStats(true);
        this.emit('rubiesChanged', n);
        return this;
    };

    RetroDual2DEngine.prototype.setXP = function (level, pct) {
        this.player.xpLevel = level;
        this.player.xpPercent = U.clamp(pct, 0, 100);
        this.hud.updateStats(true);
        return this;
    };

    RetroDual2DEngine.prototype.setInventory = function (items) {
        this.player.setInventory(items);
        this.hud.updateHotbar(true);
        return this;
    };

    RetroDual2DEngine.prototype.setItemByIndex = function (idx, id) {
        if (idx >= 0 && idx < C.WORLD.INVENTORY_SIZE) {
            this.player.inventory[idx] = id;
            this.hud.updateHotbar(true);
        }
        return this;
    };

    RetroDual2DEngine.prototype.setItemHand = function (idx) {
        this.player.setItemInHand(idx);
        this.hud.updateHotbar(true);
        this.emit('itemHandChanged', idx);
        return this;
    };

    RetroDual2DEngine.prototype.selectHandItem = function (idx) {
        this.setItemHand(idx);
        /* Aquí la capa de red debe enviar SetItemHandDatapacket (0x16) */
        this.emit('requestSetItemHand', idx);
        return this;
    };

    RetroDual2DEngine.prototype.setSpeed = function (v) { this.physics.speed = v; return this; };
    RetroDual2DEngine.prototype.setGravity = function (on) { this.physics.gravityOn = !!on; this.player.gravityOn = !!on; return this; };

    RetroDual2DEngine.prototype.moveSelf = function (x, y) {
        var p = this.player;
        p.x = x; p.y = y;
        /* Reposicionamiento del servidor (tp/spawn): sin animación de
         * caminar; el salto se recalcula en el próximo tick de física */
        p.moving = false;
        p.jumping = false;
        this.emit('selfMoved', x, y);
        return this;
    };

    /* ============ Entidades (protocolo) ============ */
    RetroDual2DEngine.prototype.spawnEntity = function (assetId, worldId, x, y, name) {
        var e = new RD2D.Entity(worldId, assetId, x, y, name || '');
        this._entitiesById[worldId] = e;
        this.entities.push(e);
        this._refreshEntityHitboxes(assetId);
        this.textures.request(C.ASSET_TYPE.ENTITY, assetId);
        this.emit('entitySpawned', e);
        return e;
    };

    RetroDual2DEngine.prototype.moveEntity = function (worldId, x, y) {
        var e = this._entitiesById[worldId];
        if (e) {
            /* Animación automática desde el Move: caminar / salto (>0.5
             * bloques sobre su suelo) / teleport lejano sin animación.
             * La mirada usa el camino más corto con wrap (correcto al
             * cruzar el borde del mundo). */
            e.autoAnim(x, y, this.world.maxX, Date.now());
            this.emit('entityMoved', e);
        }
        return this;
    };

    RetroDual2DEngine.prototype.removeEntity = function (worldId) {
        var e = this._entitiesById[worldId], i;
        if (!e) { return this; }
        delete this._entitiesById[worldId];
        for (i = this.entities.length - 1; i >= 0; i--) {
            if (this.entities[i] === e) { this.entities.splice(i, 1); break; }
        }
        this.emit('entityRemoved', worldId);
        return this;
    };

    RetroDual2DEngine.prototype._refreshEntityHitboxes = function (assetId) {
        var tex = this.textures.get(C.ASSET_TYPE.ENTITY + ':' + assetId);
        if (!tex || !tex.ready || !tex.img) { return; }
        var hb = new RD2D.EntityHitbox(tex.img);
        var i, list = [this.player], j;
        for (j = 0; j < this.entities.length; j++) { list.push(this.entities[j]); }
        for (i = 0; i < list.length; i++) {
            if (list[i].assetId === assetId && !list[i].hitbox) {
                list[i].hitbox = hb;
            }
        }
    };

    /* ============ Ambiente (protocolo) ============ */
    RetroDual2DEngine.prototype.setAmbient = function (on) {
        this.world.ambient = !!on;
        return this;
    };
    RetroDual2DEngine.prototype.setBackgroundColor = function (r, g, b) {
        this.world.backgroundColor = { r: r, g: g, b: b };
        return this;
    };
    RetroDual2DEngine.prototype.setBackgroundAsset = function (id) {
        this.world.backgroundAssetId = id;
        this.textures.request(C.ASSET_TYPE.BACKGROUND, id);
        return this;
    };
    RetroDual2DEngine.prototype.setTime = function (ticks) {
        this.world.time = U.mod(ticks, C.WORLD.TICKS_PER_DAY);
        return this;
    };
    RetroDual2DEngine.prototype.setWeather = function (weatherId) {
        this.world.weather = weatherId;
        return this;
    };

    /* ============ Audio (protocolo) ============ */
    RetroDual2DEngine.prototype.playSound = function (id) {
        var key = (id === 0) ? 'click' : ('snd:' + id);
        return this.audio.playAt(id, this.player.x, this.player.y,
                                 { x: this.player.x, y: this.player.y },
                                 this.world.maxX || 1, false, key);
    };
    RetroDual2DEngine.prototype.stopSound = function (id) {
        this.audio.stop((id === 0) ? 'click' : ('snd:' + id));
        return this;
    };
    RetroDual2DEngine.prototype.playSoundAt = function (id, x, y, loop) {
        return this.audio.playAt(id, x, y, { x: this.player.x, y: this.player.y },
                                 this.world.maxX || 1, !!loop, 'snd:' + id);
    };

    /* ============ Chat / pausa / UI (protocolo) ============ */
    RetroDual2DEngine.prototype.addChatMessage = function (text) {
        this.hud.addChatLine(text);
        return this;
    };
    RetroDual2DEngine.prototype.sendChat = function (text) {
        this.emit('chatSend', text);   /* la red envía ChatDatapacket 0x1D */
        this.addChatMessage(text);
        return this;
    };
    RetroDual2DEngine.prototype.setPaused = function (on) {
        var self = this;
        if (self.paused === !!on) { return self; }
        self.paused = !!on;
        self.hud.showPause(self.paused);
        self.emit('pauseChanged', self.paused); /* red: SetPauseDatapacket 0x1C */
        return self;
    };
    RetroDual2DEngine.prototype.togglePause = function () { return this.setPaused(!this.paused); };

    RetroDual2DEngine.prototype.toggleInventory = function () {
        this.hud.showInventory(!this.hud.invOpen);
        return this;
    };
    RetroDual2DEngine.prototype.toggleChat = function () {
        if (this.ui.isOpen()) { return this; }
        this.hud.showChat(!this.hud.chatOpen);
        return this;
    };

    RetroDual2DEngine.prototype.showUI = function (ui, cb) {
        this.ui.show(ui, cb);
        return this;
    };

    /* ============ Helpers de assets ambientales ============ */
    RetroDual2DEngine.prototype.getSun = function () { return this.textures.get(C.ASSET_TYPE.SUN + ':0'); };
    RetroDual2DEngine.prototype.getMoon = function () { return this.textures.get(C.ASSET_TYPE.MOON + ':0'); };
    RetroDual2DEngine.prototype.getRuby = function () { return this.textures.get(C.ASSET_TYPE.RUBY + ':0'); };

    /* ============ Serialización de paquetes cliente (red) ============ */
    /* Cada encode devuelve un BinaryWriter listo para .toArrayBuffer() */

    RetroDual2DEngine.prototype.encodeLogin = function (ticket) {
        var w = new RD2D.BinaryWriter();
        w.ubyte(C.OP.LOGIN)
         .ubyte(C.PLATFORM.WEB)
         .short(C.langToShort(U.browserLang()))
         .ubyte(C.PROTOCOL_VERSION)
         .byteArray(ticket || [0, 0, 0, 0, 0, 0]);
        return w;
    };
    RetroDual2DEngine.prototype.encodePing = function () {
        return new RD2D.BinaryWriter().ubyte(C.OP.PING);
    };
    RetroDual2DEngine.prototype.encodeDone = function () {
        return new RD2D.BinaryWriter().ubyte(C.OP.DONE);
    };
    RetroDual2DEngine.prototype.encodeChat = function (text) {
        return new RD2D.BinaryWriter().ubyte(C.OP.CHAT).string(text);
    };
    RetroDual2DEngine.prototype.encodeMove = function (worldId, x, y) {
        return new RD2D.BinaryWriter().ubyte(C.OP.MOVE)
            .ushort(worldId).coord(x).coord(y);
    };
    RetroDual2DEngine.prototype.encodeInteract = function (clickType, x, y, entityWorldId) {
        return new RD2D.BinaryWriter().ubyte(C.OP.INTERACT)
            .ubyte(clickType).coord(x).coord(y).ushort(entityWorldId || 0);
    };
    RetroDual2DEngine.prototype.encodeSetItemHand = function (index) {
        return new RD2D.BinaryWriter().ubyte(C.OP.SET_ITEM_HAND).ubyte(index);
    };
    RetroDual2DEngine.prototype.encodeSetPause = function (on) {
        return new RD2D.BinaryWriter().ubyte(C.OP.SET_PAUSE).boolean(on);
    };
    /* UI responses */
    RetroDual2DEngine.prototype.encodeUIResponse = function (resp) {
        var w = new RD2D.BinaryWriter();
        w.ubyte(C.OP.UI);
        if (resp.type === C.UI_RESPONSE.MODAL) {
            w.ubyte(0x01).boolean(resp.positive);
        } else if (resp.type === C.UI_RESPONSE.SIMPLE) {
            w.ubyte(0x02).string(resp.button);
        } else if (resp.type === C.UI_RESPONSE.CUSTOM) {
            w.ubyte(0x03);
            w.ubyte(resp.checks.length);
            var i, j;
            for (i = 0; i < resp.checks.length; i++) {
                w.ubyte(resp.checks[i].options.length);
                for (j = 0; j < resp.checks[i].options.length; j++) {
                    w.string(resp.checks[i].options[j]);
                }
            }
            w.ubyte(resp.inputs.length);
            for (i = 0; i < resp.inputs.length; i++) {
                w.string(resp.inputs[i].text).string(resp.inputs[i].value);
            }
            w.string(resp.button);
        }
        return w;
    };

    /* ============ Parseo de paquetes del servidor ============ */
    /* bytes: array de bytes / ArrayBuffer / Uint8Array. Devuelve
     * { op, name, ...campos } y aplica el paquete al motor. */
    RetroDual2DEngine.prototype.parseServerPacket = function (bytes) {
        var r = new RD2D.BinaryReader(bytes);
        var op = r.ubyte();
        var C2 = C, out = { op: op };

        switch (op) {
        case C2.OP.PING: out.name = 'Ping'; break;
        case C2.OP.DISCONNECT:
            out.name = 'Disconnect'; out.reason = r.string();
            this.emit('disconnected', out.reason);
            break;
        case C2.OP.ASSETS: {
            out.name = 'Assets';
            var baseUrl = r.string();
            var count = r.ushort();
            out.baseUrl = baseUrl;
            out.assets = [];
            var i, id, ver, type;
            for (i = 0; i < count; i++) {
                id = r.ushort(); ver = r.ubyte(); type = r.ubyte();
                out.assets.push({ id: id, version: ver, type: type });
            }
            this.setAssetsManifest(baseUrl, out.assets);
            break;
        }
        case C2.OP.LEVEL: {
            out.name = 'Level';
            var maxX = r.ushort();
            var maxY = 100; /* fijo por protocolo; el array viene implícito por maxX*maxY */
            var blocks = [];
            var n = maxX * maxY, j;
            for (j = 0; j < n; j++) { blocks.push(r.ushort()); }
            out.maxX = maxX; out.blocks = blocks;
            this.setLevel(maxX, blocks);
            break;
        }
        case C2.OP.SET_AMBIENT:
            out.name = 'SetAmbient'; out.on = r.boolean();
            this.setAmbient(out.on);
            break;
        case C2.OP.SET_BG_COLOR:
            out.name = 'SetBackgroundColor';
            out.r = r.ubyte(); out.g = r.ubyte(); out.b = r.ubyte();
            this.setBackgroundColor(out.r, out.g, out.b);
            break;
        case C2.OP.SET_BG_ASSET:
            out.name = 'SetBackgroundAsset'; out.id = r.ushort();
            this.setBackgroundAsset(out.id);
            break;
        case C2.OP.SET_TIME:
            out.name = 'SetTime'; out.ticks = r.ushort();
            this.setTime(out.ticks);
            break;
        case C2.OP.SET_WEATHER:
            out.name = 'SetWeather'; out.weather = r.ubyte();
            this.setWeather(out.weather);
            break;
        case C2.OP.SET_LIQUID_BLOCKS:
            out.name = 'SetLiquidBlocks'; out.ids = r.ushortArray();
            this.setLiquidBlocks(out.ids);
            break;
        case C2.OP.SET_VOID_BLOCKS:
            out.name = 'SetVoidBlocks'; out.ids = r.ushortArray();
            this.setVoidBlocks(out.ids);
            break;
        case C2.OP.SET_INVENTORY:
            out.name = 'SetInventory'; out.items = [];
            var k;
            for (k = 0; k < 25; k++) { out.items.push(r.ushort()); }
            this.setInventory(out.items);
            break;
        case C2.OP.SET_PLAYER_ENTITY:
            out.name = 'SetPlayerEntity'; out.assetId = r.ushort();
            this.setPlayerEntity(out.assetId);
            break;
        case C2.OP.SPAWN_ENTITY: {
            out.name = 'SpawnEntity';
            var assetId = r.ushort(), worldId = r.ushort();
            var x = r.coord(), y = r.coord(), name = r.string();
            out.assetId = assetId; out.worldId = worldId; out.x = x; out.y = y; out.name = name;
            this.spawnEntity(assetId, worldId, x, y, name);
            break;
        }
        case C2.OP.SET_SPAWN:
            out.name = 'SetSpawn'; out.x = r.coord(); out.y = r.coord();
            this.setSpawn(out.x, out.y);
            break;
        case C2.OP.SET_RUBIES:
            out.name = 'SetRubies'; out.rubies = r.ushort();
            this.setRubies(out.rubies);
            break;
        case C2.OP.SET_XP:
            out.name = 'SetXP'; out.level = r.ushort(); out.pct = r.ubyte();
            this.setXP(out.level, out.pct);
            break;
        case C2.OP.REMOVE_ENTITY:
            out.name = 'RemoveEntity'; out.worldId = r.ushort();
            this.removeEntity(out.worldId);
            break;
        case C2.OP.BULK_BLOCK_UPDATE: {
            out.name = 'BulkBlockUpdate';
            var cnt = r.ushort();
            var idxs = [], ids2 = [], m;
            for (m = 0; m < cnt; m++) { idxs.push(r.ushort()); }
            for (m = 0; m < cnt; m++) { ids2.push(r.ushort()); }
            out.indices = idxs; out.ids = ids2;
            this.bulkBlockUpdate(idxs, ids2);
            break;
        }
        case C2.OP.BLOCK_UPDATE:
            out.name = 'BlockUpdate'; out.index = r.ushort(); out.id = r.ushort();
            this.updateBlock(out.index, out.id);
            break;
        case C2.OP.SET_ITEM_HAND:
            out.name = 'SetItemHand'; out.index = r.ubyte();
            this.setItemHand(out.index);
            break;
        case C2.OP.SET_ITEM_BY_INDEX:
            out.name = 'SetItemByIndex'; out.index = r.ubyte(); out.id = r.ushort();
            this.setItemByIndex(out.index, out.id);
            break;
        case C2.OP.SET_SPEED:
            out.name = 'SetSpeed'; out.speed = r.ushort() / 100;
            this.setSpeed(out.speed);
            break;
        case C2.OP.SET_HEALTH:
            out.name = 'SetHealth'; out.health = r.byte();
            this.setHealth(out.health);
            break;
        case C2.OP.SET_GRAVITY:
            out.name = 'SetGravity'; out.on = r.boolean();
            this.setGravity(out.on);
            break;
        case C2.OP.CHAT:
            out.name = 'Chat'; out.text = r.string();
            this.addChatMessage(out.text);
            break;
        case C2.OP.MOVE: {
            out.name = 'Move';
            var wid = r.ushort(), mx = r.coord(), my = r.coord();
            out.worldId = wid; out.x = mx; out.y = my;
            if (wid === 0) { this.moveSelf(mx, my); }
            else { this.moveEntity(wid, mx, my); }
            break;
        }
        case C2.OP.UI:
            out.name = 'UI'; out.ui = this._parseUI(r);
            if (out.ui) {
                var selfEngine = this;
                this.showUI(out.ui, function (resp) {
                    selfEngine.emit('uiResponseReady', selfEngine.encodeUIResponse(resp));
                });
            }
            break;
        case C2.OP.PLAY_SOUND:
            out.name = 'PlaySound'; out.id = r.ushort();
            this.playSound(out.id);
            break;
        case C2.OP.STOP_SOUND:
            out.name = 'StopSound'; out.id = r.ushort();
            this.stopSound(out.id);
            break;
        default:
            out.name = 'Unknown';
            break;
        }
        this.emit('packet', out);
        return out;
    };

    /* Parseo de UI Datapacket anidado */
    RetroDual2DEngine.prototype._parseUI = function (r) {
        var C2 = C;
        var type = r.ubyte();
        if (type === C2.UI_TYPE.MODAL) {
            return { type: type, data: { title: r.string(), content: r.string(), negative: r.string(), positive: r.string() } };
        }
        if (type === C2.UI_TYPE.SIMPLE) {
            var title = r.string(), content = r.string(), n = r.ubyte(), buttons = [], i;
            for (i = 0; i < n; i++) {
                r.ubyte(); /* element id ignorado en SimpleUI */
                var assetId = r.ushort();
                buttons.push(r.string());
            }
            return { type: type, data: { title: title, content: content, buttons: buttons } };
        }
        if (type === C2.UI_TYPE.CUSTOM) {
            var title2 = r.string(), nEl = r.ubyte(), elements = [], j;
            for (j = 0; j < nEl; j++) {
                var elId = r.ubyte(), el;
                if (elId === C2.UI_ELEMENT.BUTTON) {
                    el = { type: elId, assetId: r.ushort(), text: r.string() };
                } else if (elId === C2.UI_ELEMENT.TEXT) {
                    el = { type: elId, text: r.string() };
                } else if (elId === C2.UI_ELEMENT.IMAGE) {
                    el = { type: elId, assetId: r.ushort() };
                } else if (elId === C2.UI_ELEMENT.CHECK) {
                    var single = r.boolean(), nOpts = r.ubyte(), opts = [], k;
                    for (k = 0; k < nOpts; k++) { opts.push(r.string()); }
                    el = { type: elId, single: single, options: opts };
                    if (single) { el.def = r.ubyte(); }
                } else if (elId === C2.UI_ELEMENT.INPUT) {
                    el = { type: elId, text: r.string(), placeholder: r.string(), def: r.string() };
                } else { el = { type: elId }; }
                elements.push(el);
            }
            return { type: type, data: { title: title2, elements: elements } };
        }
        return null;
    };

    /* ============ Exposición global ============ */
    RD2D.RetroDual2DEngine = RetroDual2DEngine;
    window.RetroDual2DEngine = RetroDual2DEngine;
    window.RD2D = RD2D;

})(RD2D, typeof window !== 'undefined' ? window : this);
