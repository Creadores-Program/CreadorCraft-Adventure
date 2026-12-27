/* ============================================================
 * 15-interact.js — Interacción con línea de visión
 * Rango máximo 4 bloques; raycast DDA de oclusión para bloques
 * y entidades (un bloque sólido interpuesto bloquea ambas).
 * Devuelve el objetivo (bloque o entidad) bajo el puntero o el
 * frente del jugador según dispositivo.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    var RANGE = C.ENGINE.INTERACT_RANGE;

    function InteractSystem(engine) {
        this.engine = engine;
    }

    /* Distancia con wrap del centro del jugador al centro del objetivo */
    InteractSystem.prototype.inRange = function (px, py, tx, ty) {
        var wld = this.engine.world;
        return U.distWrapX(px, py, tx, ty, wld.maxX) <= RANGE + 0.001;
    };

    /* ¿El objetivo (bloque o entidad) está ocluido por bloques sólidos? */
    InteractSystem.prototype.isOccluded = function (px, py, tx, ty) {
        var wld = this.engine.world;
        return !wld.lineOfSight(px, py, tx, ty);
    };

    /* Valida un objetivo completo: rango + oclusión */
    InteractSystem.prototype.validate = function (px, py, tx, ty) {
        return {
            inRange: this.inRange(px, py, tx, ty),
            occluded: this.isOccluded(px, py, tx, ty)
        };
    };

    /* Objetivo bajo coordenadas de mundo (puntero). Devuelve:
     * { type: 'block'|'entity'|null, x, y, entity, inRange, occluded } */
    InteractSystem.prototype.targetAt = function (wx, wy) {
        var eng = this.engine, wld = eng.world;
        var p = eng.player;
        var pcx = p.x + 0.36, pcy = p.y + 0.84; /* centro aproximado del jugador */

        /* 1) Entidad bajo el punto (excluyendo al jugador local).
         *    La distancia se mide al PUNTO MÁS CERCANO del rect de la
         *    entidad (no al centro), como en Minecraft. */
        var best = null, bestDist = Infinity, i, e, hr, nx, ny, cx, cy, d;
        for (i = 0; i < eng.entities.length; i++) {
            e = eng.entities[i];
            hr = e.hitRect();
            if (wx >= hr.x && wx <= hr.x + hr.w && wy >= hr.y && wy <= hr.y + hr.h) {
                nx = U.clamp(pcx, hr.x, hr.x + hr.w);
                ny = U.clamp(pcy, hr.y, hr.y + hr.h);
                d = U.distWrapX(pcx, pcy, nx, ny, wld.maxX);
                if (d < bestDist) { bestDist = d; best = e; }
            }
        }
        if (best) {
            hr = best.hitRect();
            /* Oclusión: raycast del jugador al centro del rect */
            var okE = this.validate(pcx, pcy, hr.x + hr.w / 2, hr.y + hr.h / 2);
            /* Rango: distancia al PUNTO MÁS CERCANO del rect (bestDist) */
            return { type: 'entity', entity: best, x: best.x, y: best.y,
                     inRange: bestDist <= RD2D.INTERACT_RANGE + 0.001,
                     occluded: okE.occluded };
        }

        /* 2) Bloque bajo el punto */
        var bx = Math.floor(wx), by = Math.floor(wy);
        var id = wld.getBlock(bx, by);
        if (id !== 0) {
            var vB = this.validate(pcx, pcy, bx + 0.5, by + 0.5);
            return { type: 'block', id: id, x: bx, y: by, inRange: vB.inRange, occluded: vB.occluded };
        }
        return { type: null, x: wx, y: wy, inRange: this.inRange(pcx, pcy, wx, wy), occluded: false };
    };

    /* Ejecuta la interacción desde el input (clic/touch/botón).
     * clickType: 0x01 corto | 0x02 prolongado (protocolo) */
    InteractSystem.prototype.execute = function (clickType) {
        var eng = this.engine;
        var wp = eng.input.pointerWorld();
        var t = this.targetAt(wp.x, wp.y);
        var p = eng.player;
        var allowed = t.type !== null && t.inRange && !t.occluded;
        if (allowed) {
            p.playUse(Date.now(), 350);
        }
        /* Siempre emitimos el evento para que la capa de red decida */
        eng.emit('interact', {
            clickType: clickType,
            targetType: t.type,
            x: t.type === 'block' ? t.x : Math.floor(t.x),
            y: t.type === 'block' ? t.y : Math.floor(t.y),
            entityWorldId: t.type === 'entity' ? t.entity.worldId : 0,
            inRange: t.inRange,
            occluded: t.occluded,
            allowed: allowed
        });
        return allowed;
    };

    /* Interacción por gamepad sin puntero: objetivo delante del jugador */
    InteractSystem.prototype.frontTarget = function () {
        var eng = this.engine, wld = eng.world, p = eng.player;
        var fx = p.x + (p.facing === 1 ? 1 : -1);
        fx = U.mod(fx, wld.maxX);
        var fy = Math.floor(p.y + 0.8);
        return this.targetAt(fx + 0.5, fy + 0.5);
    };

    RD2D.InteractSystem = InteractSystem;
    RD2D.INTERACT_RANGE = RANGE;

})(RD2D);
