/* ============================================================
 * 13-renderer.js — Renderer canvas 2D con triple render wrap-X
 * Fondo (color/asset/ambiente día-noche+nubes+sol+luna),
 * bloques (textura o color primario), entidades (atlas 64x64),
 * lluvia/nieve, nombres y HUD-in-canvas ligero.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function Renderer(engine) {
        this.engine = engine;
        this.canvas = engine.canvas;
        this.ctx = engine.ctx;
        this.blockPx = C.ENGINE.BLOCK_PX;  /* px por bloque (auto-escala) */
        this.clouds = [];                  /* nubes decorativas */
        this._cloudSeed = 0;
        /* Pixel-art: sin suavizado (con todos los prefijos vendor) */
        RD2D.setImageSmoothing(this.ctx, false);
        this.initClouds();
    }

    Renderer.prototype.initClouds = function () {
        var i;
        this.clouds = [];
        for (i = 0; i < 6; i++) {
            this.clouds.push({
                x: Math.random() * 100,
                y: 2 + Math.random() * 10,
                speed: 0.01 + Math.random() * 0.02,
                scale: 0.8 + Math.random() * 0.6
            });
        }
    };

    /* Ajusta blockPx para que se vean ~30 bloques de ancho (mínimo 8px) */
    Renderer.prototype.autoScale = function () {
        var w = this.canvas.width;
        var target = Math.max(8, Math.min(48, Math.round(w / 30)));
        this.blockPx = target;
        this.engine.camera.resize(w, this.canvas.height, this.blockPx);
    };

    /* ---------- Fondo ---------- */
    Renderer.prototype.drawBackground = function () {
        var eng = this.engine, wld = eng.world, ctx = this.ctx;
        var W = this.canvas.width, H = this.canvas.height;
        var amb = wld.ambient;

        if (!amb) {
            /* Fondo estático: asset o color */
            var bgTex = wld.backgroundAssetId ? eng.textures.get(C.ASSET_TYPE.BACKGROUND + ':' + wld.backgroundAssetId) : null;
            if (bgTex && bgTex.ready && bgTex.img) {
                drawTiledOrStretched(ctx, bgTex.img, W, H);
            } else if (wld.backgroundAssetId) {
                var pt = bgTex ? bgTex.primary : null;
                ctx.fillStyle = pt ? cssColor(pt) : cssColor(wld.backgroundColor);
                ctx.fillRect(0, 0, W, H);
                if (bgTex && !bgTex.ready) { eng.textures.request(C.ASSET_TYPE.BACKGROUND, wld.backgroundAssetId); }
            } else {
                ctx.fillStyle = cssColor(wld.backgroundColor);
                ctx.fillRect(0, 0, W, H);
            }
            return;
        }

        /* Ambiente: cielo según hora del día */
        var sky = skyColor(wld.time);
        var grad = ctx.createLinearGradient ? ctx.createLinearGradient(0, 0, 0, H) : null;
        if (grad) {
            grad.addColorStop(0, sky.top);
            grad.addColorStop(1, sky.bottom);
            ctx.fillStyle = grad;
        } else {
            ctx.fillStyle = sky.top;
        }
        ctx.fillRect(0, 0, W, H);

        /* Sol / luna según ticks (0=amanecer... convención Minecraft-like) */
        var dayT = (wld.time % C.WORLD.TICKS_PER_DAY) / C.WORLD.TICKS_PER_DAY;
        var isDay = wld.time >= 0 && wld.time < 12000;
        var celestial = isDay ? eng.getSun() : eng.getMoon();
        var angle = dayT * Math.PI * 2 - Math.PI / 2;
        var cx = W / 2 + Math.cos(angle) * W * 0.42;
        var cy = H * 0.55 + Math.sin(angle) * H * 0.45;
        drawAsset(ctx, celestial, eng, isDay ? C.ASSET_TYPE.SUN : C.ASSET_TYPE.MOON, 0,
                  cx, cy, this.blockPx * 2, this.blockPx * 2);

        /* Nubes */
        var cloudType = isDay ? C.ASSET_TYPE.DAY_CLOUD : C.ASSET_TYPE.NIGHT_CLOUD;
        if (wld.weather === C.WEATHER.RAIN) { cloudType = C.ASSET_TYPE.RAIN_CLOUD; }
        var i, cl, px, py;
        for (i = 0; i < this.clouds.length; i++) {
            cl = this.clouds[i];
            cl.x += cl.speed;
            px = (cl.x % 40) * (W / 40);
            py = cl.y * (H / 26);
            drawAsset(ctx, null, eng, cloudType, 0, px, py,
                      this.blockPx * 2 * cl.scale, this.blockPx * 2 * cl.scale);
        }
    };

    /* ---------- Mundo (bloques) con triple render wrap-X ---------- */
    Renderer.prototype.drawWorld = function () {
        var eng = this.engine, wld = eng.world, ctx = this.ctx;
        var cam = eng.camera;
        var bp = this.blockPx;
        var range = cam.visibleRange();
        var x0 = range.x0, span = range.span, y0 = range.y0, y1 = range.y1;
        var x, y, wx, i, id, tex, drawX, sx, sy, copy;
        /* Offset de cámara normalizado para alinear con el rango x0 */
        var camX = U.mod(cam.x, wld.maxX);

        /* La ventana visible puede cruzar el borde: dibujamos hasta 3 copias */
        for (x = 0; x < span; x++) {
            wx = U.mod(x0 + x, wld.maxX);
            sx = (x0 + x) * bp - camX * bp; /* posición de pantalla con cam aplicada */
            /* Copias del mundo en ±maxX para continuidad visual */
            for (copy = -1; copy <= 1; copy++) {
                drawX = sx + copy * wld.maxX * bp;
                if (drawX > this.canvas.width || drawX + bp < 0) { continue; }
                for (y = y0; y <= y1; y++) {
                    id = wld.getBlock(wx, y);
                    if (id === 0) { continue; }
                    tex = eng.textures.get(C.ASSET_TYPE.BLOCK + ':' + id);
                    sy = y * bp - cam.y * bp;
                    if (!tex || !tex.ready) {
                        /* Aún sin textura: color primario si se conoce, gris si no */
                        if (tex && tex.primary) {
                            ctx.fillStyle = cssColor(tex.primary);
                            ctx.fillRect(drawX, sy, bp, bp);
                        } else {
                            ctx.fillStyle = '#9E9E9E';
                            ctx.fillRect(drawX, sy, bp, bp);
                        }
                        if (tex) { eng.textures.request(C.ASSET_TYPE.BLOCK, id); }
                    } else if (tex.failed || !tex.img) {
                        ctx.fillStyle = (tex.primary ? cssColor(tex.primary) : '#9E9E9E');
                        ctx.fillRect(drawX, sy, bp, bp);
                    } else {
                        ctx.drawImage(tex.img, 0, 0, tex.img.width, tex.img.height, drawX, sy, bp, bp);
                    }
                }
            }
        }
    };

    /* ---------- Entidades ---------- */
    Renderer.prototype.drawEntities = function () {
        var eng = this.engine, wld = eng.world, ctx = this.ctx;
        var now = eng._now || Date.now();
        var bp = this.blockPx;
        var cam = eng.camera;
        var eq = C.ENGINE.ENTITY_QUAD_PX;
        var ents = eng.entities, i, e, tex, quad, sx, sy, syBase, size, copy, drawX, yOff;
        var list = [];
        /* Jugador local primero en la lista */
        list.push(eng.player);
        for (i = 0; i < ents.length; i++) { list.push(ents[i]); }

        for (i = 0; i < list.length; i++) {
            e = list[i];
            if (!e.assetId) { continue; }
            tex = eng.textures.get(C.ASSET_TYPE.ENTITY + ':' + e.assetId);
            if (!tex || !tex.ready || !tex.img) {
                if (tex) { eng.textures.request(C.ASSET_TYPE.ENTITY, e.assetId); }
                continue;
            }
            quad = e.quad(now);
            size = bp * 2; /* cuadrante 32px = 2 bloques */
            /* Respiración en reposo: baja muy poco y vuelve (px del cuadrante) */
            yOff = e.breatheOffset(now) * (size / eq);
            var camX2 = U.mod(cam.x, wld.maxX);
            sx = (e.x - camX2) * bp;
            syBase = (e.y - cam.y) * bp;
            sy = syBase + yOff;
            for (copy = -1; copy <= 1; copy++) {
                drawX = sx + copy * wld.maxX * bp;
                if (drawX > this.canvas.width || drawX + size < 0) { continue; }
                /* Cuadrante del atlas con espejo horizontal si mira a la izquierda */
                var qy = Math.floor(quad / 2) * eq;          /* 0 o 32 */
                var qx = (quad % 2) * eq;                   /* 0 o 32 */
                if (e.facing === 1) {
                    ctx.drawImage(tex.img, qx, qy, eq, eq, drawX, sy, size, size);
                } else {
                    /* Espejo horizontal: trasladar + scale(-1,1) */
                    ctx.save();
                    ctx.translate(drawX + size, sy);
                    ctx.scale(-1, 1);
                    ctx.drawImage(tex.img, qx, qy, eq, eq, 0, 0, size, size);
                    ctx.restore();
                }
                /* Ítem en mano dibujado en la coordenada de mano del frame */
                this.drawHandItem(e, tex, quad, drawX, sy, size, now);
                /* Nombre de la entidad (sin offset de respiración) */
                if (e.name && e.name.length > 0) {
                    ctx.fillStyle = '#FFFFFF';
                    ctx.font = '10px sans-serif';
                    ctx.textAlign = 'center';
                    ctx.fillText(e.name, drawX + size / 2, syBase - 4);
                    ctx.textAlign = 'left';
                }
            }
        }
    };

    /* Dibuja el ítem de la hotbar en la mano del cuadrante activo.
     * Mientras se interactúa, el ítem ROTA alrededor de la mano. */
    Renderer.prototype.drawHandItem = function (e, tex, quad, drawX, sy, size, now) {
        var eng = this.engine;
        var itemId = (e === eng.player) ? eng.player.itemInHand() : 0;
        if (!itemId) { return; }
        var handPt = quad === 0 ? RD2D.HAND_POINTS.REST :
                     quad === 1 ? RD2D.HAND_POINTS.WALK :
                     quad === 2 ? RD2D.HAND_POINTS.JUMP : RD2D.HAND_POINTS.JUMP_WALK;
        var hx = handPt.x / 32, hy = handPt.y / 32;
        if (e.facing === -1) { hx = 1 - hx; }
        var itex = eng.textures.get(C.ASSET_TYPE.ITEM + ':' + itemId);
        if (!itex || !itex.ready || !itex.img) {
            if (itex) { eng.textures.request(C.ASSET_TYPE.ITEM, itemId); }
            return;
        }
        var s = size / 2;
        var cx = drawX + hx * size, cy = sy + hy * size;
        var angle = e.itemAngle(now);
        if (angle) {
            /* Ítem rotando durante el uso (espejo del giro al mirar izq.) */
            this.ctx.save();
            this.ctx.translate(cx, cy);
            this.ctx.rotate(e.facing === 1 ? angle : -angle);
            this.ctx.drawImage(itex.img, -s / 2, -s / 2, s, s);
            this.ctx.restore();
        } else {
            this.ctx.drawImage(itex.img, cx - s / 2, cy - s / 2, s, s);
        }
    };

    /* ---------- Clima ---------- */
    Renderer.prototype.drawWeather = function () {
        var wld = this.engine.world, ctx = this.ctx;
        var W = this.canvas.width, H = this.canvas.height;
        if (wld.weather === C.WEATHER.RAIN) {
            ctx.strokeStyle = 'rgba(160,190,255,0.5)';
            ctx.lineWidth = 1;
            var i, x, y;
            ctx.beginPath();
            for (i = 0; i < 60; i++) {
                x = (i * 97 + (Date.now() / 5)) % W;
                y = (i * 131 + (Date.now() / 3)) % H;
                ctx.moveTo(x, y);
                ctx.lineTo(x - 2, y + 8);
            }
            ctx.stroke();
        } else if (wld.weather === C.WEATHER.SNOW) {
            ctx.fillStyle = 'rgba(255,255,255,0.8)';
            var j, sx, sy2;
            for (j = 0; j < 50; j++) {
                sx = (j * 113 + Math.sin(Date.now() / 900 + j) * 18) % W;
                sy2 = (j * 79 + (Date.now() / 8)) % H;
                if (sx < 0) { sx += W; }
                if (sy2 < 0) { sy2 += H; }
                ctx.fillRect(sx, sy2, 2, 2);
            }
        }
    };

    /* ---------- Frame completo ---------- */
    Renderer.prototype.render = function () {
        var ctx = this.ctx;
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        this.drawBackground();
        this.drawWorld();
        this.drawEntities();
        this.drawWeather();
    };

    /* ---------- Helpers ---------- */
    function cssColor(c) {
        function h2(n) { var s = (n & 255).toString(16); return s.length < 2 ? '0' + s : s; }
        return '#' + h2(c.r) + h2(c.g) + h2(c.b);
    }

    function drawTiledOrStretched(ctx, img, W, H) {
        if (img.width >= W) {
            ctx.drawImage(img, 0, 0, img.width, img.height, 0, 0, W, H);
        } else {
            var x;
            for (x = 0; x < W; x += img.width) {
                ctx.drawImage(img, x, 0);
            }
        }
    }

    function drawAsset(ctx, tex, eng, type, id, x, y, w, h) {
        if (tex && tex.ready && tex.img) {
            ctx.drawImage(tex.img, x - w / 2, y - h / 2, w, h);
            return;
        }
        if (!tex && eng) {
            /* Registrar on-demand y pedir carga (no disponible en setup inicial) */
        }
    }

    function skyColor(time) {
        /* Transiciones: 0-1000 amanecer, 1000-11000 día, 11000-13000 atardecer, 13000+ noche */
        var t = ((time % 24000) + 24000) % 24000;
        var day = { top: '#4A90E2', bottom: '#87CEEB' };
        var night = { top: '#0A0E2A', bottom: '#1C2B5A' };
        var dawn = { top: '#E8865A', bottom: '#F7C873' };
        var mixTo, k;
        function mix(a, b, kk) {
            function pa(c) { return [parseInt(c.substr(1, 2), 16), parseInt(c.substr(3, 2), 16), parseInt(c.substr(5, 2), 16)]; }
            var ca = pa(a), cb = pa(b), i, out = [];
            for (i = 0; i < 3; i++) { out[i] = Math.round(ca[i] + (cb[i] - ca[i]) * kk); }
            function h2(n) { var s = out[i].toString(16); return ''; }
            function hx(n) { var s = (n & 255).toString(16); return s.length < 2 ? '0' + s : s; }
            return '#' + hx(out[0]) + hx(out[1]) + hx(out[2]);
        }
        if (t < 1000) { return { top: mix(night.top, dawn.top, t / 1000), bottom: mix(night.bottom, dawn.bottom, t / 1000) }; }
        if (t < 2000) { return { top: mix(dawn.top, day.top, (t - 1000) / 1000), bottom: mix(dawn.bottom, day.bottom, (t - 1000) / 1000) }; }
        if (t < 11000) { return day; }
        if (t < 13000) { return { top: mix(day.top, night.top, (t - 11000) / 2000), bottom: mix(day.bottom, night.bottom, (t - 11000) / 2000) }; }
        return night;
    }

    RD2D.Renderer = Renderer;
    RD2D.skyColor = skyColor;

})(RD2D);
