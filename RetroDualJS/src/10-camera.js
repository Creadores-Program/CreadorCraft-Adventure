/* ============================================================
 * 10-camera.js — Cámara 2D con wrap-X continuo
 * La cámara sigue al jugador; el mundo se dibuja 3 veces en X
 * (x-maxX, x, x+maxX) para que el wrap sea visualmente continuo.
 * En Y se clampea a los límites del mundo.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function Camera(world) {
        this.world = world;
        this.x = 0; this.y = 0;         /* esquina superior izquierda, en bloques */
        this.viewW = 30;                /* ancho visible en bloques */
        this.viewH = 18.75;             /* alto visible en bloques */
        this.zoom = 1;
    }

    /* Ajusta el viewport según el canvas (px) y el tamaño de bloque (px) */
    Camera.prototype.resize = function (canvasW, canvasH, blockPx) {
        this.viewW = canvasW / blockPx;
        this.viewH = canvasH / blockPx;
        return this;
    };

    /* Centra la cámara en el jugador con suavizado; wrap continuo en X */
    Camera.prototype.follow = function (px, py, pw, ph) {
        var wld = this.world;
        var targetX = U.mod(px + pw / 2 - this.viewW / 2, wld.maxX);
        var targetY = py + ph / 2 - this.viewH / 2;

        /* Suavizado por el camino más corto con wrap: la posición interna
         * this.x se mantiene en espacio continuo (sin normalizar) y solo
         * se usa mod al calcular la esquina visible. Así nunca hay saltos. */
        var cur = this.x;
        var delta = U.deltaWrapX(cur, targetX, wld.maxX);
        /* Solo suavizar si la distancia es grande (teleport/spawn) */
        if (Math.abs(delta) > wld.maxX / 2) {
            this.x = targetX; /* teleport */
        } else {
            this.x = cur + delta * 0.35;
        }

        /* Clamp Y: límites del mundo (no cíclico) */
        var maxY = wld.maxY - this.viewH;
        if (targetY < 0) { targetY = 0; }
        if (maxY > 0 && targetY > maxY) { targetY = maxY; }
        if (maxY <= 0) { targetY = Math.max(0, (wld.maxY - this.viewH) / 2); }
        this.y = this.y + (targetY - this.y) * 0.35;
        if (Math.abs(targetY - this.y) < 0.01) { this.y = targetY; }

        return this;
    };

    /* Bloques visibles: rango [x0..x1] normalizado + offset del render triple */
    Camera.prototype.visibleRange = function () {
        var wld = this.world;
        /* Esquina izquierda normalizada (la posición interna es continua) */
        var x0 = Math.floor(U.mod(this.x, wld.maxX));
        var span = Math.ceil(this.viewW) + 2;
        return { x0: x0, span: span, y0: Math.max(0, Math.floor(this.y)), y1: Math.min(wld.maxY - 1, Math.ceil(this.y + this.viewH)) };
    };

    RD2D.Camera = Camera;

})(RD2D);
