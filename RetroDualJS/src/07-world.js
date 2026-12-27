/* ============================================================
 * 07-world.js — Mundo 2D cíclico en X (wrap-around), con Y limitado
 * Indexado: index = y + (x * maxY); length = maxX * maxY
 * Límites: maxX 50..500, maxY fijo 100.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function World() {
        this.maxX = 0;
        this.maxY = C.WORLD.MAX_Y;
        this.blocks = [];        /* ushort[] índice -> id de bloque */
        this.liquidIds = {};     /* id de bloque -> true */
        this.voidIds = {};       /* id de bloque -> true */
        this.backgroundAssetId = 0;
        this.backgroundColor = { r: 92, g: 148, b: 252 };
        this.ambient = true;
        this.time = 6000;
        this.weather = C.WEATHER.CLEAR;
    }

    World.prototype.setDimensions = function (maxX, maxY) {
        this.maxX = maxX;
        this.maxY = maxY || C.WORLD.MAX_Y;
        this.blocks = [];
        var i, n = this.maxX * this.maxY;
        for (i = 0; i < n; i++) { this.blocks.push(0); }
        return this;
    };

    /* --- Normalización de coordenadas --- */
    World.prototype.wrapX = function (x) {
        return U.mod(Math.round(x), this.maxX);
    };

    /* Índice lineal del protocolo */
    World.prototype.index = function (x, y) {
        return y + (this.wrapX(x) * this.maxY);
    };

    World.prototype.getBlock = function (x, y) {
        if (y < 0 || y >= this.maxY) { return 0; }
        return this.blocks[this.index(x, y)] || 0;
    };

    World.prototype.setBlock = function (x, y, id) {
        if (y < 0 || y >= this.maxY) { return false; }
        this.blocks[this.index(x, y)] = id;
        return true;
    };

    /* --- Actualización por índice directo (BlockUpdate / BulkBlockUpdate) --- */
    World.prototype.getBlockByIndex = function (idx) {
        return this.blocks[idx] || 0;
    };

    World.prototype.setBlockByIndex = function (idx, id) {
        if (idx < 0 || idx >= this.blocks.length) { return false; }
        this.blocks[idx] = id;
        return true;
    };

    /* Coordenadas de un índice (inverso de index = y + x*maxY) */
    World.prototype.coordsOfIndex = function (idx) {
        var x = Math.floor(idx / this.maxY);
        var y = idx - (x * this.maxY);
        return { x: x, y: y };
    };

    /* --- Clasificación de bloques --- */
    World.prototype.isLiquid = function (id) { return !!this.liquidIds[id]; };
    World.prototype.isVoid = function (id) { return !!this.voidIds[id]; };
    World.prototype.isSolid = function (id) {
        return id !== 0 && !this.liquidIds[id] && !this.voidIds[id];
    };
    World.prototype.isSolidAt = function (x, y) {
        return this.isSolid(this.getBlock(x, y));
    };

    World.prototype.setLiquidIds = function (ids) {
        this.liquidIds = {};
        var i, n = ids.length;
        for (i = 0; i < n; i++) { this.liquidIds[ids[i]] = true; }
        return this;
    };

    World.prototype.setVoidIds = function (ids) {
        this.voidIds = {};
        var i, n = ids.length;
        for (i = 0; i < n; i++) { this.voidIds[ids[i]] = true; }
        return this;
    };

    /* --- Línea de visión (raycast con muestreo denso y wrap en X) ---
     * Devuelve true si NO hay bloques sólidos entre (x1,y1) y (x2,y2).
     * Muestreo cada 0.25 bloques para no atravesar muros de 1 bloque.
     * La celda que contiene al punto destino no se auto-ocluye (permite
     * interactuar con el bloque que está justo delante).
     */
    World.prototype.lineOfSight = function (x1, y1, x2, y2) {
        var dx = U.deltaWrapX(x1, x2, this.maxX);
        var dy = y2 - y1;
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist < 0.5) { return true; }
        var steps = Math.ceil(dist / 0.25);
        var tx = Math.floor(U.mod(x2, this.maxX));
        var ty = Math.floor(y2);
        var i, t, x, y, cx, cy;
        for (i = 1; i < steps; i++) {
            t = i / steps;
            x = x1 + dx * t;
            y = y1 + dy * t;
            cx = Math.floor(U.mod(x, this.maxX));
            cy = Math.floor(y);
            if (cx === tx && cy === ty) { continue; } /* celda destino */
            if (y < 0 || y >= this.maxY) { continue; }
            if (this.isSolidAt(cx, cy)) { return false; }
        }
        return true;
    };

    RD2D.World = World;

})(RD2D);
