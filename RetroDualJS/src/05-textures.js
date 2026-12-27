/* ============================================================
 * 05-textures.js — Texturas: color primario + caché por
 * proximidad (±1 pantalla) con TTL de 60s.
 *
 * Flujo por textura (clave type:id):
 *   1. registro del asset (id, version, type, url)
 *   2. petición de carga (async) -> al completarse: extracción
 *      del COLOR PRIMARIO (histograma ponderado por alfa) y
 *      bounding-box de píxeles visibles (para colisión RGBA)
 *   3. si un bloque se dibuja antes de que cargue -> se pinta
 *      con su color primario (rectángulo) hasta que la textura
 *      real esté disponible.
 * Caché por proximidad:
 *   - La TexturaStore mantiene "hot" (en radio de ±1 pantalla
 *     del jugador) y "cooling" (salió del radio, TTL 60s).
 *   - Si vuelve a entrar en el radio antes de expirar el TTL,
 *     se reutiliza sin descargar de nuevo.
 *   - Al expirar el TTL se libera la referencia a la imagen.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* ---------------- Extracción de datos de una imagen ---------------- */
    /* Devuelve { primary: {r,g,b}, bbox: {x,y,w,h}, topRowSolid: bool, canvas: ... } */
    RD2D.analyzeImage = function (img, opt) {
        var opts = opt || {};
        var w = img.width, h = img.height;
        var data = null;
        try {
            var cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            var ctx = RD2D.get2D(cv);
            if (ctx) {
                RD2D.setImageSmoothing(ctx, false); /* análisis píxel-exacto */
                ctx.drawImage(img, 0, 0);
                data = ctx.getImageData(0, 0, w, h).data;
                if (opts.keepCanvas) { opts.outCanvas = cv; }
            }
        } catch (ex) { data = null; /* tainted canvas o sin 2d ctx */ }

        var result = {
            primary: null,
            bbox: { x: 0, y: 0, w: w, h: h },
            topRowSolid: false,
            width: w,
            height: h
        };
        if (!data) { return result; }

        /* --- Histograma ponderado por alfa para color primario --- */
        var buckets = {}, maxCount = 0, maxKey = null;
        var i, x, y, r, g, b, a, key;
        var minX = w, minY = h, maxX = -1, maxY = -1;

        for (y = 0; y < h; y++) {
            for (x = 0; x < w; x++) {
                i = (y * w + x) * 4;
                a = data[i + 3];
                if (a < 16) { continue; } /* transparente */
                r = data[i]; g = data[i + 1]; b = data[i + 2];
                /* Cuantización 4x4x4 para agrupar tonos parecidos */
                key = ((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4);
                if (buckets[key]) { buckets[key] += a / 255; }
                else { buckets[key] = a / 255; }
                if (buckets[key] > maxCount) {
                    maxCount = buckets[key];
                    maxKey = key;
                }
                if (x < minX) { minX = x; }
                if (y < minY) { minY = y; }
                if (x > maxX) { maxX = x; }
                if (y > maxY) { maxY = y; }
            }
        }

        if (maxKey !== null) {
            /* Promedio fino de los píxeles del bucket ganador */
            var sr = 0, sg = 0, sb = 0, cnt = 0;
            for (y = 0; y < h; y++) {
                for (x = 0; x < w; x++) {
                    i = (y * w + x) * 4;
                    a = data[i + 3];
                    if (a < 16) { continue; }
                    r = data[i]; g = data[i + 1]; b = data[i + 2];
                    if ((((r >> 4) << 8) | ((g >> 4) << 4) | (b >> 4)) === maxKey) {
                        sr += r; sg += g; sb += b; cnt++;
                    }
                }
            }
            if (cnt > 0) {
                result.primary = { r: Math.round(sr / cnt), g: Math.round(sg / cnt), b: Math.round(sb / cnt) };
            }
        }
        if (maxX >= minX) {
            result.bbox = { x: minX, y: minY, w: maxX - minX + 1, h: maxY - minY + 1 };
        } else {
            result.bbox = { x: 0, y: 0, w: 0, h: 0 };
        }

        /* --- Fila superior: solidez anti micro-saltos --- */
        if (opts.checkTopRow) {
            var minAlpha = (typeof opts.minAlpha === 'number') ? opts.minAlpha : C.ENGINE.TEXTURE_ALPHA_SOLID;
            var solidCount = 0, totalCount = 0;
            /* BoundingBox top row (la "primera hilera superior" visible del bloque) */
            var rowY = result.bbox.y;
            for (x = result.bbox.x; x < result.bbox.x + result.bbox.w; x++) {
                i = (rowY * w + x) * 4;
                totalCount++;
                if (data[i + 3] >= minAlpha) { solidCount++; }
            }
            result.topRowSolid = totalCount > 0 && solidCount === totalCount;
        }
        return result;
    };

    /* ---------------- Textura individual ---------------- */
    function Texture(key, url, version, type, id) {
        this.key = key;
        this.url = url;
        this.version = version || 1;
        this.type = type;
        this.id = id;
        this.img = null;          /* HTMLImageElement cargado */
        this.ready = false;
        this.failed = false;
        this.loading = false;
        this.primary = null;      /* {r,g,b} color primario */
        this.bbox = null;         /* bbox de píxeles visibles */
        this.topRowSolid = false; /* fila superior alfa>=200 */
        this.state = Texture.HOT; /* HOT | COOLING | EXPIRED */
        this.coolSince = 0;       /* timestamp al pasar a COOLING */
    }

    Texture.HOT = 0;
    Texture.COOLING = 1;
    Texture.EXPIRED = 2;

    /* ---------------- Almacén de texturas ---------------- */
    function TextureStore() {
        this._tex = {};        /* key -> Texture */
        this._pending = [];    /* claves en espera de ser cargadas (cola) */
        this._loading = 0;
        this.maxConcurrent = 4;
        this.baseUrl = '';
        this.onLoaded = null;  /* callback(key, texture) */
        this.stats = { downloads: 0, cacheHits: 0, expirations: 0, primaryOnly: 0 };
    }

    /* Registra el manifiesto de assets (AssetsDatapacket) */
    TextureStore.prototype.setBaseUrl = function (u) { this.baseUrl = u; return this; };

    TextureStore.prototype.register = function (id, version, type) {
        var key = type + ':' + id;
        var url = C.assetUrl(this.baseUrl, type, id);
        var t = this._tex[key];
        if (t) {
            /* Versión distinta -> invalidar y recargar */
            if (t.version !== version) {
                t.version = version;
                t.ready = false; t.failed = false; t.img = null;
                t.primary = null; t.bbox = null; t.topRowSolid = false;
                this._enqueueLoad(t);
            }
            return t;
        }
        t = new Texture(key, url, version, type, id);
        this._tex[key] = t;
        return t;
    };

    TextureStore.prototype.get = function (key) { return this._tex[key] || null; };

    TextureStore.prototype._enqueueLoad = function (t) {
        if (t.loading || t.ready) { return; }
        this._pending.push(t);
        this._pump();
    };

    TextureStore.prototype._pump = function () {
        var self = this;
        while (self._loading < self.maxConcurrent && self._pending.length > 0) {
            (function (t) {
                t.loading = true;
                self._loading++;
                self.stats.downloads++;
                var img = new Image();
                img.onload = function () {
                    t.loading = false;
                    self._loading--;
                    t.img = img;
                    var info = RD2D.analyzeImage(img, {
                        checkTopRow: t.type === C.ASSET_TYPE.BLOCK,
                        minAlpha: C.ENGINE.TEXTURE_ALPHA_SOLID
                    });
                    t.primary = info.primary;
                    t.bbox = info.bbox;
                    t.topRowSolid = info.topRowSolid;
                    t.ready = true;
                    if (self.onLoaded) { self.onLoaded(t.key, t); }
                    self._pump();
                };
                img.onerror = function () {
                    t.loading = false;
                    self._loading--;
                    t.failed = true;
                    t.ready = true; /* listo pero fallido: se dibuja con color plano */
                    if (self.onLoaded) { self.onLoaded(t.key, t); }
                    self._pump();
                };
                img.src = t.url;
            })(self._pending.shift());
        }
    };

    /* Pide una textura: si ya está en caché la devuelve; si no, encola descarga */
    TextureStore.prototype.request = function (type, id) {
        var key = type + ':' + id;
        var t = this._tex[key];
        if (!t) { return null; }
        if (t.state === Texture.HOT) {
            if (!t.ready) { this._enqueueLoad(t); }
            return t;
        }
        if (t.state === Texture.COOLING) {
            /* Reutilización sin descarga (cache hit dentro del TTL) */
            this.stats.cacheHits++;
            t.state = Texture.HOT;
            t.coolSince = 0;
            if (!t.ready) { this._enqueueLoad(t); }
            return t;
        }
        /* EXPIRED: la imagen se liberó -> recargar */
        this._enqueueLoad(t);
        t.state = Texture.HOT;
        return t;
    };

    /* Purga de caché: gestiona HOT->COOLING->EXPIRED según radio del jugador */
    /* hotKeys: array de claves que deben permanecer HOT */
    TextureStore.prototype.updateCache = function (hotKeys, now) {
        var i, n, key, t;
        for (i = 0, n = hotKeys.length; i < n; i++) {
            t = this._tex[hotKeys[i]];
            if (t && t.state !== Texture.HOT) {
                /* (el cache hit se cuenta en request()) */
                t.state = Texture.HOT;
                t.coolSince = 0;
                if (!t.ready) { this._enqueueLoad(t); }
            }
        }
        for (key in this._tex) {
            if (!this._tex.hasOwnProperty(key)) { continue; }
            t = this._tex[key];
            if (t.state === Texture.HOT) {
                var inHot = false;
                for (i = 0, n = hotKeys.length; i < n; i++) {
                    if (hotKeys[i] === key) { inHot = true; break; }
                }
                if (!inHot) {
                    t.state = Texture.COOLING;
                    t.coolSince = now;
                }
            } else if (t.state === Texture.COOLING) {
                if (now - t.coolSince >= C.ENGINE.TEXTURE_TTL_MS) {
                    /* Expiración: liberar imagen (cacheable por el navegador,
                       pero soltamos la referencia para liberar memoria) */
                    t.state = Texture.EXPIRED;
                    t.img = null;
                    t.ready = false;
                    this.stats.expirations++;
                }
            }
        }
    };

    /* Fuerza expiración inmediata (para tests) */
    TextureStore.prototype.expireNow = function (key) {
        var t = this._tex[key];
        if (t) {
            t.state = Texture.EXPIRED;
            t.img = null;
            t.ready = false;
        }
    };

    TextureStore.prototype.countByState = function (state) {
        var key, n = 0;
        for (key in this._tex) {
            if (this._tex.hasOwnProperty(key) && this._tex[key].state === state) { n++; }
        }
        return n;
    };

    RD2D.TextureStore = TextureStore;
    RD2D.Texture = Texture;

})(RD2D);
