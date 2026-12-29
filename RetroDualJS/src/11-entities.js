/* ============================================================
 * 11-entities.js — Entidades y jugador (atlas 64x64, 4 cuadrantes)
 *
 * Formato de atlas de entidad (64x64 px, 4 cuadrantes de 32x32):
 *   Q1 (0,0)   : normal (reposo) — con respiración (baja muy poco y sube)
 *   Q2 (32,0)  : CAMINAR — piernas en zancada, mano adelantada
 *   Q3 (0,32)  : salto estilo Mario (sin avance horizontal)
 *   Q4 (32,32) : salto caminando (zancada en el aire)
 *
 * ANIMACIÓN (v1.1.0):
 *   - Caminar: ciclo de 2 frames (Q2 <-> Q1) a 8 fps.
 *   - Interactuar: el cuerpo cambia a como si caminara (ciclo Q2<->Q1
 *     en suelo; Q3/Q4 en el aire) y el ítem de la mano ROTA
 *     (1 vuelta/s) mientras dura el uso.
 *   - Reposo: respiración — el personaje baja unos pocos píxeles
 *     (0..2 px) y vuelve a su posición normal.
 *   - Entidades remotas: animación automática a partir de los Move:
 *     caminar si el desplazamiento es corto, salto si sube más de
 *     0.5 bloques sobre su línea base de suelo, y TELEPORT (sin
 *     animación, snap directo) si el destino está muy lejos.
 *
 * COORDENADAS DE LA MANO (dentro de cada cuadrante 32x32, mirando a la DERECHA):
 *   Q1 normal:         (23, 20)  mano relajada a la altura de la cadera
 *   Q2 caminar:         (25, 20)  poco más adelante que el normal (+2 px),
 *                                 para simular que mueve la mano al caminar
 *   Q3 salto:           (22, 18)  mano levemente atrás (equilibrio)
 *   Q4 salto caminando: (24, 18)  adelantada 2 px respecto a Q3
 * Al mirar a la IZQUIERDA el cuadrante se espeja horizontalmente:
 *   x' = 32 - x - manoAncho, y se conserva la y. El ítem en mano se dibuja
 *   anclado a esa coordenada de mano y se espeja igual.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    /* Coordenadas de mano por cuadrante (px dentro de 32x32) */
    var HAND = {
        REST:      { x: 23, y: 20 },   /* Q1 normal */
        WALK:      { x: 25, y: 20 },   /* Q2 caminar: +2 px adelante */
        JUMP:      { x: 22, y: 18 },   /* Q3 salto */
        JUMP_WALK: { x: 24, y: 18 }    /* Q4 salto caminando */
    };
    RD2D.HAND_POINTS = HAND;

    /* Estados visuales de la entidad (= índice de cuadrante) */
    var ST = { NORMAL: 0, WALK: 1, JUMP: 2, JUMP_WALK: 3 };
    RD2D.ENTITY_STATE = ST;

    function Entity(worldId, assetId, x, y, name) {
        this.worldId = worldId;   /* ID mundial (0 = jugador local) */
        this.assetId = assetId;   /* ID de asset tipo entidad */
        this.x = x || 0;
        this.y = y || 0;
        this.name = name || '';
        this.facing = 1;          /* 1 derecha, -1 izquierda */
        this.state = ST.NORMAL;
        this.moving = false;      /* avance horizontal: activa ciclo de caminar */
        this.using = false;       /* animación de uso activa (ítem rotando) */
        this.jumping = false;     /* en el aire (sprite de salto) */
        this.useUntil = 0;        /* timestamp fin de anim de uso */
        this.useStart = 0;         /* timestamp inicio de anim de uso */
        this.vy = 0;
        this.onGround = false;
        this.hitbox = null;       /* EntityHitbox al cargar textura */
        this.textureKey = null;
        this.lastMoveTs = 0;       /* último Move recibido (entidades remotas) */
        this.lastYChangeTs = 0;   /* último cambio de Y (re-basado en el aire) */
        this.groundY = y || 0;    /* línea base de suelo (salto remoto > 0.5) */
        this.tp = false;          /* el último Move fue teleport */
        /* Desfase por entidad para no sincronizar todos los ciclos */
        this.animOffset = ((worldId || 0) * 137) % 250;
    }

    /* Cuadrante del atlas según estado y tiempo.
     * - En el aire: Q3 (salto) o Q4 (salto caminando), estáticos.
     * - En el suelo caminando o interactuando: ciclo de 2 frames
     *   Q2 (paso) <-> Q1 (normal) a 8 fps.
     * - En reposo: Q1 (la respiración se aplica como offset de render). */
    Entity.prototype.quad = function (now) {
        if (now === undefined || now === null) { now = Date.now(); }
        if (this.jumping) {
            return this.moving ? ST.JUMP_WALK : ST.JUMP;
        }
        if (this.moving || this.using) {
            var frame = Math.floor((now + this.animOffset) / C.ENGINE.WALK_FRAME_MS) % 2;
            return frame === 0 ? ST.WALK : ST.NORMAL;
        }
        return ST.NORMAL;
    };

    /* Offset vertical de respiración (px dentro del cuadrante 32x32).
     * Solo en reposo: baja muy poco (0..-AMPLITUDE px) y vuelve a 0. */
    Entity.prototype.breatheOffset = function (now) {
        if (now === undefined || now === null) { now = Date.now(); }
        if (this.moving || this.using || this.jumping) { return 0; }
        var t = (now + this.animOffset) / C.ENGINE.BREATHE_PERIOD_MS;
        var ph = (Math.sin(t * Math.PI * 2) + 1) / 2; /* 0..1..0 */
        return -Math.round(ph * C.ENGINE.BREATHE_AMPLITUDE_PX);
    };

    /* Ángulo de rotación del ítem mientras se usa (radianes, 0 si no).
     * El renderer lo aplica girando el ítem alrededor de la mano. */
    Entity.prototype.itemAngle = function (now) {
        if (now === undefined || now === null) { now = Date.now(); }
        if (!this.using) { return 0; }
        return ((now - this.useStart) / 1000) * C.ENGINE.ITEM_ROT_SPEED;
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

    /* Activa la animación de uso por un tiempo corto (ítem rotando) */
    Entity.prototype.playUse = function (now, ms) {
        this.using = true;
        this.useStart = now;
        this.useUntil = now + (ms || 300);
    };

    /* Animación automática de una ENTIDAD REMOTA a partir de un Move
     * (x, y en bloques). maxX: ancho del mundo (wrap).
     * - Movimiento corto -> ciclo de caminar + mirada por camino más corto.
     * - Sube > 0.5 bloques sobre su línea base -> sprite de salto.
     * - Desplazamiento a una parte del mundo muy lejos -> TELEPORT:
     *   sin animación de caminar/saltar, snap directo y nueva línea base.
     * Devuelve 'walk' | 'idle' | 'jump' | 'tp'. */
    Entity.prototype.autoAnim = function (newX, newY, maxX, now) {
        var dx = U.deltaWrapX(this.x, newX, maxX); /* camino más corto con wrap */
        var dy = newY - this.y;
        var adx = dx < 0 ? -dx : dx;
        var ady = dy < 0 ? -dy : dy;
        this.lastMoveTs = now;

        if (adx > C.ENGINE.TP_BLOCKS || ady > C.ENGINE.TP_BLOCKS) {
            /* Teleport a una parte muy lejana del mundo */
            this.tp = true;
            this.moving = false;
            this.jumping = false;
            this.x = U.mod(newX, maxX);
            this.y = newY;
            this.groundY = newY;
            this.lastYChangeTs = now;
            return 'tp';
        }

        this.tp = false;
        /* Mirada según la dirección real del movimiento (con wrap) */
        if (dx > 0.001) { this.facing = 1; }
        else if (dx < -0.001) { this.facing = -1; }
        this.moving = adx > 0.001;
        this.x = U.mod(newX, maxX);
        this.y = newY;

        /* Salto si quedó a más de 0.5 bloques sobre su línea base de suelo */
        if (newY < this.groundY - C.ENGINE.AIR_EPSILON) {
            this.jumping = true;
            if (ady > 0.001) { this.lastYChangeTs = now; }
        } else {
            /* En suelo: la línea base sigue a la entidad */
            this.jumping = false;
            this.groundY = newY;
            this.lastYChangeTs = now;
        }
        return this.jumping ? 'jump' : (this.moving ? 'walk' : 'idle');
    };

    Entity.prototype.tick = function (now) {
        if (this.using && now >= this.useUntil) { this.using = false; }
        /* Entidades remotas: si dejan de llegar Moves, dejar de caminar;
         * y si llevan un buen rato "en el aire" sin cambiar de Y,
         * aterrizó en un nivel superior: re-basar la línea de suelo. */
        if (this.worldId !== 0 && this.lastMoveTs) {
            if (this.moving && now - this.lastMoveTs > C.ENGINE.MOVE_TIMEOUT_MS) {
                this.moving = false;
            }
            if (this.jumping && now - this.lastYChangeTs > C.ENGINE.AIR_STABLE_MS) {
                this.groundY = this.y;
                this.jumping = false;
            }
        }
        this.state = this.jumping ? (this.moving ? ST.JUMP_WALK : ST.JUMP)
                                  : ((this.moving || this.using) ? ST.WALK : ST.NORMAL);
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
