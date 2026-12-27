/* ============================================================
 * 08-collision.js — Colisiones por RGBA
 *
 * Entidades: la caja de colisión se recorta al bounding-box de
 *   píxeles visibles (alfa>16) de su textura, con esquinas
 *   recortadas ("redondeadas") según la distribución de color
 *   visible de cada esquina.
 * Bloques sólidos: si TODA la primera hilera superior de
 *   píxeles visibles tiene alfa >= 200, esa fila define el
 *   borde superior sólido (anti micro-saltos en pasto etc.).
 * Exclusiones: void, líquidos, sol, nubes y entidad-vs-entidad
 *   NUNCA colisionan.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* ------------- Recorte de caja para entidades ------------- */
    /* img: imagen; devuelve offset de colisión en unidades de textura (0..1)
     * { ox, oy, w, h, corner: {tl,tr,bl,br} } fracciones del cuadrante 32x32 */
    function EntityHitbox(img) {
        this.ox = 0; this.oy = 0; this.w = 1; this.h = 1;
        this.corner = { tl: 0, tr: 0, bl: 0, br: 0 }; /* recorte de esquina 0..0.5 */
        if (img) { this.fromImage(img); }
    }

    EntityHitbox.prototype.fromImage = function (img) {
        /* Analizar el cuadrante Q1 (0,0)-(32,32) del atlas 64x64;
         * si la imagen ya es 32x32 (o menor) se analiza completa.
         * quadCanvas es un <canvas> real de 32x32: los canvas son
         * fuentes válidas para drawImage en todos los navegadores. */
        var quadImg = img;
        if (img.width >= 64 && img.height >= 64) {
            try {
                var cv = document.createElement('canvas');
                cv.width = 32; cv.height = 32;
                var ctx = RD2D.get2D(cv);
                if (ctx) {
                    RD2D.setImageSmoothing(ctx, false);
                    ctx.drawImage(img, 0, 0, 32, 32, 0, 0, 32, 32);
                    quadImg = cv;
                }
            } catch (ex) { quadImg = img; }
        }
        var info = RD2D.analyzeImage(quadImg, {});
        if (!info.bbox || info.bbox.w === 0) { return this; }
        var W = quadImg.width, H = quadImg.height;
        this.ox = info.bbox.x / W;
        this.oy = info.bbox.y / H;
        this.w = info.bbox.w / W;
        this.h = info.bbox.h / H;
        this.corner = analyzeCorners(quadImg, info.bbox);
        return this;
    };

    /* Mide cuánto se puede recortar cada esquina (en fracción del lado)
     * buscando la mayor "muesca" cuadrada vacía de hasta 8px (25% de 32) */
    function analyzeCorners(img, bbox) {
        var corner = { tl: 0, tr: 0, bl: 0, br: 0 };
        var data = null, w = img.width, h = img.height;
        try {
            var cv = document.createElement('canvas');
            cv.width = w; cv.height = h;
            var ctx = RD2D.get2D(cv);
            if (!ctx) { return corner; }
            RD2D.setImageSmoothing(ctx, false);
            ctx.drawImage(img, 0, 0);
            data = ctx.getImageData(0, 0, w, h).data;
        } catch (ex) { return corner; }
        if (!data) { return corner; }

        /* La imagen analizada es el cuadrante (32x32) o el atlas (64x64):
         * para atlas usamos el cuadrante Q1 (0,0)-(32,32). */
        var offX = 0, offY = 0;
        if (w >= 64 && h >= 64) { offX = 0; offY = 0; } /* Q1 por defecto */

        var maxCut = Math.min(8, Math.floor(Math.min(bbox.w, bbox.h) / 2));
        var x, y, s, empty, i, px, py;

        /* Esquina superior izquierda */
        for (s = 1; s <= maxCut; s++) {
            empty = true;
            for (y = 0; y < s && empty; y++) {
                for (x = 0; x < s; x++) {
                    px = bbox.x + x; py = bbox.y + y;
                    i = (py * w + px) * 4;
                    if (data[i + 3] >= 16) { empty = false; break; }
                }
            }
            if (empty) { corner.tl = s / 32; }
        }
        /* Superior derecha */
        for (s = 1; s <= maxCut; s++) {
            empty = true;
            for (y = 0; y < s && empty; y++) {
                for (x = 0; x < s; x++) {
                    px = bbox.x + bbox.w - 1 - x; py = bbox.y + y;
                    i = (py * w + px) * 4;
                    if (data[i + 3] >= 16) { empty = false; break; }
                }
            }
            if (empty) { corner.tr = s / 32; }
        }
        /* Inferior izquierda */
        for (s = 1; s <= maxCut; s++) {
            empty = true;
            for (y = 0; y < s && empty; y++) {
                for (x = 0; x < s; x++) {
                    px = bbox.x + x; py = bbox.y + bbox.h - 1 - y;
                    i = (py * w + px) * 4;
                    if (data[i + 3] >= 16) { empty = false; break; }
                }
            }
            if (empty) { corner.bl = s / 32; }
        }
        /* Inferior derecha */
        for (s = 1; s <= maxCut; s++) {
            empty = true;
            for (y = 0; y < s && empty; y++) {
                for (x = 0; x < s; x++) {
                    px = bbox.x + bbox.w - 1 - x; py = bbox.y + bbox.h - 1 - y;
                    i = (py * w + px) * 4;
                    if (data[i + 3] >= 16) { empty = false; break; }
                }
            }
            if (empty) { corner.br = s / 32; }
        }
        return corner;
    }

    /* Colisión AABB entre entidad y bloque sólido */
    /* e: {x, y, w, h} en bloques (w/h ya recortados por hitbox) */
    function rectHitsBlock(e, bx, by) {
        return U.aabb(e.x, e.y, e.w, e.h, bx, by, 1, 1);
    }

    /* ------------- Sistema de colisiones ------------- */
    function CollisionSystem(world) {
        this.world = world;
    }

    /* ¿El rect del jugador (en bloques, con wrap) colisiona con algún bloque sólido? */
    CollisionSystem.prototype.rectCollidesWorld = function (x, y, w, h) {
        var wld = this.world;
        var x0 = Math.floor(x), x1 = Math.floor(x + w - 0.001);
        var y0 = Math.floor(y), y1 = Math.floor(y + h - 0.001);
        var bx, by;
        for (bx = x0; bx <= x1; bx++) {
            for (by = y0; by <= y1; by++) {
                if (by < 0 || by >= wld.maxY) { continue; }
                if (wld.isSolidAt(bx, by)) { return true; }
            }
        }
        return false;
    };

    /* Versión wrap-X: prueba el rect en la posición dada y, si cruza el borde,
     * también desplazado ±maxX. Devuelve true si colisiona. */
    CollisionSystem.prototype.rectCollides = function (x, y, w, h) {
        if (this.rectCollidesWorld(x, y, w, h)) { return true; }
        var wld = this.world;
        /* Si el rect cruza el borde del mundo en X, probar copias desplazadas */
        var leftEdge = U.mod(x, wld.maxX);
        var rightEdge = U.mod(x + w, wld.maxX);
        if (leftEdge > rightEdge) {
            if (this.rectCollidesWorld(x - wld.maxX, y, w, h)) { return true; }
            if (this.rectCollidesWorld(x + wld.maxX, y, w, h)) { return true; }
        }
        return false;
    };

    /* Suelo bajo el jugador: devuelve la Y del bloque sólido más cercano bajo y,
     * o -1. Solo la fila superior sólida (alfa>=200) cuenta como superficie. */
    CollisionSystem.prototype.groundBelow = function (x, y, w) {
        var wld = this.world;
        var bx, by;
        for (by = Math.floor(y); by < wld.maxY; by++) {
            for (bx = Math.floor(x); bx <= Math.floor(x + w - 0.001); bx++) {
                if (wld.isSolidAt(bx, by)) { return by; }
            }
        }
        return -1;
    };

    RD2D.CollisionSystem = CollisionSystem;
    RD2D.EntityHitbox = EntityHitbox;
    RD2D.rectHitsBlock = rectHitsBlock;

})(RD2D);
