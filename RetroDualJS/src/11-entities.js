/* ============================================================
 * 11-entities.js — Entidades y jugador (atlas 64x64, 4 cuadrantes)
 *
 * Formato de atlas de entidad (64x64 px, 4 cuadrantes de 32x32):
 *   Q1 (0,0)   : reposo, mano con ítem sin usar (apuntando abajo/atrás)
 *   Q2 (32,0)  : uso de ítem (interact): mano alzada del pecho hacia el frente
 *   Q3 (0,32)  : salto estilo Mario, mano con ítem sin usar
 *   Q4 (32,32) : salto usando ítem: mano frente al pecho, un poco hacia arriba
 *
 * COORDENADAS DE LA MANO (dentro de cada cuadrante 32x32, mirando a la DERECHA):
 *   Q1 reposo:        (23, 20)  mano relajada a la altura de la cadera
 *   Q2 uso/interact:  (26, 14)  mano alzada hacia el frente desde el pecho
 *   Q3 salto reposo:  (22, 18)  mano levemente atrás (equilibrio)
 *   Q4 salto uso:     (25, 15)  mano frente al pecho hacia arriba
 * Al mirar a la IZQUIERDA el cuadrante se espeja horizontalmente:
 *   x' = 32 - x - manoAncho, y se conserva la y. El ítem en mano se dibuja
 *   anclado a esa coordenada de mano y se espeja igual.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* Coordenadas de mano por cuadrante (fracciones dentro de 32x32) */
    var HAND = {
        REST:   { x: 23, y: 20 },   /* Q1 */
        USE:    { x: 26, y: 14 },   /* Q2 */
        JREST:  { x: 22, y: 18 },   /* Q3 */
        JUSE:   { x: 25, y: 15 }    /* Q4 */
    };
    RD2D.HAND_POINTS = HAND;

    /* Estado de animación de entidad */
    var ST = { REST: 0, USE: 1, JUMP_REST: 2, JUMP_USE: 3 };
    RD2D.ENTITY_STATE = ST;

    function Entity(worldId, assetId, x, y, name) {
        this.worldId = worldId;   /* ID mundial (0 = jugador local) */
        this.assetId = assetId;   /* ID de asset tipo entidad */
        this.x = x || 0;
        this.y = y || 0;
        this.name = name || '';
        this.facing = 1;          /* 1 derecha, -1 izquierda */
        this.state = ST.REST;
        this.using = false;       /* animación de uso activa */
        this.jumping = false;
        this.useUntil = 0;        /* timestamp fin de anim de uso */
        this.vy = 0;
        this.onGround = false;
        this.hitbox = null;       /* EntityHitbox al cargar textura */
        this.textureKey = null;
        this.lastMoveTs = 0;
    }

    /* Selecciona el cuadrante del atlas según estado */
    Entity.prototype.quad = function () {
        if (this.jumping) { return this.using ? 3 : 2; }
        return this.using ? 1 : 0;
    };

    /* Rect de colisión de la entidad en bloques (recortado por RGBA) */
    Entity.prototype.hitRect = function () {
        var w = 0.75, h = 1.6875, ox = 0, oy = 0; /* 24x54 px de 32x32... cuadrante escala 1 quad = 1.6875 bloques? */
        /* Cuadrante 32x32 px a escala de 1 bloque = 16px -> 2x2 bloques; recortado por hitbox */
        w = 2; h = 2;
        if (this.hitbox) {
            ox = this.hitbox.ox * 2;
            oy = this.hitbox.oy * 2;
            w = this.hitbox.w * 2;
            h = this.hitbox.h * 2;
        }
        return { x: this.x + ox, y: this.y + oy, w: w, h: h };
    };

    /* Activa la animación de uso por un tiempo corto */
    Entity.prototype.playUse = function (now, ms) {
        this.using = true;
        this.useUntil = now + (ms || 300);
    };

    Entity.prototype.tick = function (now) {
        if (this.using && now >= this.useUntil) { this.using = false; }
        this.state = this.jumping ? (this.using ? ST.JUMP_USE : ST.JUMP_REST)
                                  : (this.using ? ST.USE : ST.REST);
    };

    /* --- Jugador local (wrapper de Entity con estado extra) --- */
    function Player() {
        Entity.call(this, 0, 0, 0, 0, '');
        this.vx = 0; this.vy = 0;
        this.health = -1;         /* -1 inmortal (protocolo) */
        this.rubies = 0;
        this.xpLevel = 0;
        this.xpPercent = 0;
        this.inventory = [];      /* 25 slots (IDs de ítems) */
        this.handIndex = 0;       /* índice 0..24 del ítem en mano */
        this.gravityOn = true;
        this.onGround = false;
        this.spawnX = 0; this.spawnY = 0;
    }

    /* Herencia ES3 por prototype chaining */
    function inheritPrototype(child, parent) {
        function F() {}
        F.prototype = parent.prototype;
        child.prototype = new F();
        child.prototype.constructor = child;
    }
    RD2D.inherit = inheritPrototype;
    inheritPrototype(Player, Entity);

    Player.prototype.setItemInHand = function (index) {
        if (index >= 0 && index < C.WORLD.INVENTORY_SIZE) { this.handIndex = index; }
        return this;
    };

    Player.prototype.itemInHand = function () {
        return this.inventory[this.handIndex] || 0;
    };

    Player.prototype.setInventory = function (items) {
        var i;
        this.inventory = [];
        for (i = 0; i < C.WORLD.INVENTORY_SIZE; i++) {
            this.inventory.push(items && items[i] !== undefined ? items[i] : 0);
        }
        return this;
    };

    RD2D.Entity = Entity;
    RD2D.Player = Player;

})(RD2D);
