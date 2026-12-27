/* ============================================================
 * 09-physics.js — Física del jugador local
 * Gravedad predicha por el cliente (SetGravity), salto estilo
 * Mario, velocidad por tick (SetSpeed, 0.20 bloques/tick),
 * colisiones AABB con wrap-X, vuelo sin gravedad.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    var GRAVITY = 0.04;      /* bloques/tick^2 */
    var JUMP_V  = 0.42;      /* velocidad inicial de salto (estilo Mario) */
    var MAX_FALL = 0.9;      /* velocidad terminal */

    function Physics(collision) {
        this.collision = collision;
        this.speed = C.WORLD.DEFAULT_SPEED;
        this.gravityOn = true;
        this.entityW = 0.72;  /* ancho de colisión del jugador en bloques */
        this.entityH = 1.62;  /* alto de colisión (recortado por RGBA luego) */
    }

    /* Avanza la física un tick. p: {x, y, vx, vy, onGround, flying}
     * input: {left, right, jump} */
    Physics.prototype.step = function (p, input) {
        var wld = this.collision.world;
        var moved = false;

        /* --- Movimiento horizontal --- */
        var dx = 0;
        if (input.left) { dx -= this.speed; }
        if (input.right) { dx += this.speed; }
        if (dx !== 0) {
            var nx = p.x + dx;
            if (!this.collision.rectCollides(nx, p.y, this.entityW, this.entityH)) {
                p.x = nx;
                moved = true;
            } else {
                /* Intentar subir un escalón de 1 bloque si hay hueco (auto-step suave) */
                var ny = p.y - 1.0;
                if (p.onGround && !this.collision.rectCollides(nx, ny, this.entityW, this.entityH) &&
                    !this.collision.rectCollides(p.x, ny, this.entityW, this.entityH)) {
                    p.x = nx; p.y = ny; moved = true;
                }
            }
            /* Wrap en X: la posición puede exceder maxX, se normaliza al render/colisión */
        }

        /* --- Salto / vuelo --- */
        if (this.gravityOn) {
            if (input.jump && p.onGround) {
                p.vy = -JUMP_V;
                p.onGround = false;
                moved = true;
            }
            p.vy += GRAVITY;
            if (p.vy > MAX_FALL) { p.vy = MAX_FALL; }
            var ny2 = p.y + p.vy;
            if (!this.collision.rectCollides(p.x, ny2, this.entityW, this.entityH)) {
                p.y = ny2;
            } else {
                /* Resolver colisión vertical: colocarse sobre el bloque */
                if (p.vy > 0) {
                    p.y = Math.floor(p.y + this.entityH + p.vy) - this.entityH - 0.001;
                    p.onGround = true;
                } else {
                    p.y = Math.floor(ny2) + 1 + 0.001;
                }
                p.vy = 0;
            }
            /* Chequeo de suelo */
            if (!this.collision.rectCollides(p.x, p.y + 0.06, this.entityW, this.entityH)) {
                p.onGround = false;
            } else if (p.vy >= 0) {
                p.onGround = true;
            }
        } else {
            /* Sin gravedad (vuelo) */
            if (input.jump) { p.y -= this.speed; }
            if (input.down) { p.y += this.speed; }
            p.vy = 0;
            p.onGround = false;
            moved = true;
        }

        /* --- Límites Y (no cíclico) --- */
        if (p.y < 0) { p.y = 0; p.vy = 0; }
        if (p.y + this.entityH > wld.maxY) { p.y = wld.maxY - this.entityH; p.vy = 0; }

        /* Normalización suave de X dentro de [0, maxX) */
        p.x = U.mod(p.x, wld.maxX);

        return moved;
    };

    RD2D.Physics = Physics;
    RD2D.PHYS = { GRAVITY: GRAVITY, JUMP_V: JUMP_V, MAX_FALL: MAX_FALL };

})(RD2D);
