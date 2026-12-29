/* ============================================================
 * tests/run-tests.js — Suite de tests automatizados RetroDual2D
 * Ejecución:  node tests/run-tests.js          (Node, con DOM stub)
 *             abrir tests/test-browser.html    (navegador)
 *
 * Cobertura obligatoria:
 *   1. Wrap-around del mundo en X y límites en Y
 *   2. Caché de texturas (precarga ±1 pantalla, color primario,
 *      expiración 60s)
 *   3. Colisiones RGBA (entidades recortadas, fila superior
 *      alfa>=200, exclusión de traspasables/líquidos/entidades)
 *   4. Interacción rango 4 bloques + oclusión (bloques y entidades)
 *   5. Audio posicional / distancia con wrap-around en X
 *   6. HUD (vida, rubíes), inventario 25 slots, cambio de ítem en mano
 *   Extra: protocolo binario, paquetes del servidor, física, cámara
 * ============================================================ */

/* ---------- Carga del entorno ---------- */
var IS_NODE = (typeof module !== 'undefined' && module.exports) &&
              (typeof process !== 'undefined') && process.stdout;

if (IS_NODE) {
    /* DOM stub global antes de cargar el motor */
    var TestDOM = require('./dom-stub.js');
    var dom = new TestDOM();
    global.document = dom.document;
    global.window = dom.window;
    global.Image = dom.StubImage;
    global.navigator = dom.window.navigator;
    global.setTimeout = setTimeout;
    global.clearTimeout = clearTimeout;
    global.XMLHttpRequest = function () {
        this.open = function () {}; this.send = function () {};
        this.onreadystatechange = function () {};
        this.readyState = 0; this.status = 0; this.response = null;
    };
    /* Cargar motor: eval indirecto para ejecutarlo en el scope global
       (el motor cuelga RetroDual2DEngine de window y de this.RD2D) */
    var fs = require('fs');
    var path = require('path');
    var engineFile = path.join(__dirname, '..', 'dist', 'retrodual2d.js');
    var src = fs.readFileSync(engineFile, 'utf8');
    var globalEval = Function('return this')() && (0, eval); /* indirect eval = global */
    globalEval(src);
    /* El motor cuelga RetroDual2DEngine de window (como en navegador);
       exponer también como global para el scope de la suite */
    global.RetroDual2DEngine = dom.window.RetroDual2DEngine;
    global.RD2D = dom.window.RD2D;
    var a = require('./assert.js');
    var assert = a.assert;
    var print = a.print;
    var StubImage = dom.StubImage;
} else {
    /* Navegador: retrodual2d.js ya incluido por test-browser.html */
    var assert = RD2DTestFramework.assert;
    var print = RD2DTestFramework.print;
    var StubImage = window.Image;
}

var RD = (typeof RD2D !== 'undefined') ? RD2D : null;
if (!RD) { print('ERROR: no se pudo cargar RetroDual2D'); throw new Error('no engine'); }
var C = RD.config;

/* ---------- Utilidades de la suite ---------- */
/* Textura sintética RGBA plana: crea pixels [r,g,b,a,...] */
function makePixels(w, h, painter) {
    var px = [], x, y;
    for (y = 0; y < h; y++) {
        for (x = 0; x < w; x++) {
            var c = painter(x, y) || [0, 0, 0, 0];
            px.push(c[0], c[1], c[2], c[3]);
        }
    }
    return px;
}

/* Crea un motor con contenedor stub y mundo de tamaño dado */
function makeEngine(maxX, opts) {
    opts = opts || {};
    if (IS_NODE) {
        dom.createContainer('test-container', opts.w || 800, opts.h || 500);
    } else {
        var d = document.createElement('div');
        d.id = 'test-container';
        d.style.width = (opts.w || 800) + 'px';
        d.style.height = (opts.h || 500) + 'px';
        document.body.appendChild(d);
    }
    var eng = new RetroDual2DEngine('test-container');
    /* Mundo con suelo en y>=95 y bloques según opts.blocks */
    var blocks = [], i, n = maxX * 100;
    for (i = 0; i < n; i++) { blocks.push(0); }
    var y, x;
    for (x = 0; x < maxX; x++) {
        for (y = 95; y < 100; y++) {
            blocks[y + (x * 100)] = opts.groundBlock !== undefined ? opts.groundBlock : 1;
        }
    }
    if (opts.blocks) {
        /* opts.blocks: array de triples [x, y, id] */
        for (i = 0; i < opts.blocks.length; i++) {
            blocks[opts.blocks[i][1] + (opts.blocks[i][0] * 100)] = opts.blocks[i][2];
        }
    }
    eng.setLevel(maxX, blocks);
    eng.setVoidBlocks(opts.voidIds || []);
    eng.setLiquidBlocks(opts.liquidIds || []);
    return eng;
}

/* Registra un asset de bloque y fuerza la "descarga" con píxeles sintéticos.
 * El TextureStore carga vía Image.onload: el stub lo dispara sincrónico,
 * así que secuencia: registerAsset -> request -> asignar img -> onload.
 * En navegador real se construye con canvas + putImageData. */
function makeImageWithPixels(w, h, painter) {
    if (IS_NODE) {
        var img = new StubImage();
        img.width = w; img.height = h; img.src = 'stub://' + w + 'x' + h + '/' + Math.random();
        var cv = document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').setImageData(w, h, makePixels(w, h, painter));
        img._stubCanvas = cv;
        return img;
    }
    /* Navegador: canvas real con putImageData. El objeto "imagen" expone
     * width/height y un canvas fuente que drawImage puede consumir; como
     * los canvas reales decodifican sincrónicamente, analyzeImage obtiene
     * los píxeles de inmediato. */
    var cv2 = document.createElement('canvas');
    cv2.width = w; cv2.height = h;
    var ctx = cv2.getContext('2d');
    var id = ctx.createImageData(w, h);
    var x, y, i, c;
    for (y = 0; y < h; y++) {
        for (x = 0; x < w; x++) {
            c = painter(x, y) || [0, 0, 0, 0];
            i = (y * w + x) * 4;
            id.data[i] = c[0]; id.data[i + 1] = c[1]; id.data[i + 2] = c[2]; id.data[i + 3] = c[3];
        }
    }
    ctx.putImageData(id, 0, 0);
    /* Un canvas ES un elemento dibujable válido para drawImage del motor */
    cv2.src = 'canvas://' + w + 'x' + h;
    return cv2;
}

function loadBlockTexture(eng, id, version, painter, w, h) {
    w = w || 16; h = h || 16;
    eng.registerAsset(id, version || 1, C.ASSET_TYPE.BLOCK);
    var tex = eng.textures.get(C.ASSET_TYPE.BLOCK + ':' + id);
    var img = makeImageWithPixels(w, h, painter);
    img.src = tex.url && IS_NODE ? tex.url : img.src;
    if (IS_NODE) { img.src = tex.url; }
    tex.img = img;
    tex.loading = false;
    tex.ready = true;
    tex.failed = false;
    var info = RD.analyzeImage(img, { checkTopRow: true, minAlpha: C.ENGINE.TEXTURE_ALPHA_SOLID });
    tex.primary = info.primary;
    tex.bbox = info.bbox;
    tex.topRowSolid = info.topRowSolid;
    return tex;
}

/* Carga una textura de entidad (atlas 64x64) */
function loadEntityTexture(eng, id, painter) {
    eng.registerAsset(id, 1, C.ASSET_TYPE.ENTITY);
    var tex = eng.textures.get(C.ASSET_TYPE.ENTITY + ':' + id);
    var img = makeImageWithPixels(64, 64, painter);
    if (IS_NODE) { img.src = tex.url; }
    tex.img = img;
    tex.loading = false;
    tex.ready = true;
    tex.failed = false;
    var info = RD.analyzeImage(img, { checkTopRow: true, minAlpha: C.ENGINE.TEXTURE_ALPHA_SOLID });
    tex.primary = info.primary;
    tex.bbox = info.bbox;
    tex.topRowSolid = info.topRowSolid;
    return tex;
}

/* ============================================================
 * TESTS
 * ============================================================ */

/* ---------- 1. Wrap-around en X, límites en Y ---------- */
function testWorldWrap(assert) {
    assert.beginTest('Mundo: wrap-around en X');
    var w = new RD.World();
    w.setDimensions(50, 100);
    assert.assertEqual(50, w.maxX, 'maxX');
    assert.assertEqual(100, w.maxY, 'maxY fijo');
    assert.assertEqual(5000, w.blocks.length, 'length = maxX*maxY');

    /* wrap de coordenadas */
    assert.assertEqual(0, w.wrapX(50), 'x=50 -> 0');
    assert.assertEqual(49, w.wrapX(-1), 'x=-1 -> 49 (hacia atrás)');
    assert.assertEqual(0, w.wrapX(100), 'x=100 -> 0');
    assert.assertEqual(3, w.wrapX(53), 'x=53 -> 3');
    assert.assertEqual(49, w.wrapX(99), 'x=99 -> 49');

    /* índice del protocolo: index = y + (x * maxY) */
    assert.assertEqual(2 + (3 * 100), w.index(3, 2), 'index = y + x*maxY');
    assert.assertEqual(0, w.getBlock(53, 2), 'x=53 aún vacío (equivalente a x=3)');
    w.setBlock(3, 2, 7);
    assert.assertEqual(7, w.getBlock(53, 2), 'setBlock en x=3 visible en x=53');
    assert.assertEqual(7, w.getBlock(-47, 2), 'setBlock en x=3 visible en x=-47 (wrap atrás)');

    assert.beginTest('Mundo: límites en Y (no cíclico)');
    assert.assertEqual(0, w.getBlock(3, -1), 'y=-1 -> vacío (límite superior)');
    assert.assertEqual(0, w.getBlock(3, 100), 'y=100 -> vacío (límite inferior)');
    assert.assertFalse(w.setBlock(3, 150, 9), 'setBlock y=150 rechazado');
    assert.assertFalse(w.setBlock(3, -5, 9), 'setBlock y=-5 rechazado');
    assert.assertTrue(w.setBlock(3, 99, 9), 'setBlock y=99 aceptado');
    assert.assertEqual(9, w.getBlock(3, 99), 'y=99 legible');

    assert.beginTest('Mundo: deltaWrapX distancia mínima');
    var U = RD.util;
    assert.assertEqual(-2, U.deltaWrapX(1, 49, 50), 'de 1 a 49: -2 (camino corto atrás)');
    assert.assertEqual(3, U.deltaWrapX(49, 2, 50), 'de 49 a 2: +3 (camino corto adelante)');
    assert.assertEqual(0, U.deltaWrapX(25, 25, 50), 'mismo punto');
    /* (0,0) -> (45,3): delta X mínimo es -5 (wrap atrás), dy=3 -> dist=√34 */
    assert.assertEqualsDelta(Math.sqrt(34), U.distWrapX(0, 0, 45, 3, 50), 0.0001, 'dist euclídea wrap');
    assert.assertEqualsDelta(5, U.distWrapX(0, 0, 45, 0, 50), 0.0001, 'dist X pura = 5 (wrap corto)');
}

/* ---------- 2. Caché de texturas ---------- */
function testTextureCache(assert) {
    assert.beginTest('Caché: color primario al cargar');
    var eng = makeEngine(60);
    var tex = loadBlockTexture(eng, 5, 1, function (x, y) {
        /* Textura mayormente VERDE (pasto en todo el bloque) con
           algunas semillas marrones minoritarias */
        if ((x + y) % 8 === 0) { return [90, 60, 40, 255]; }
        return [34, 120, 30, 255];
    });
    /* analizar la imagen stub vía el canvas asociado */
    var info = RD.analyzeImage(tex.img, { checkTopRow: true });
    assert.assertNotNull(info.primary, 'color primario extraído');
    assert.assertTrue(info.primary.g > info.primary.r, 'primario verde (dominante)');
    assert.assertTrue(info.primary.g > info.primary.b, 'canal verde dominante');
    assert.assertTrue(info.topRowSolid, 'fila superior sólida (alfa 255)');

    assert.beginTest('Caché: textura no cargada -> color primario en render');
    /* Bloque 6 registrado pero sin descargar: el render usa color primario
       (que aún es null) o gris; al cargar, la textura real la reemplaza */
    eng.registerAsset(6, 1, C.ASSET_TYPE.BLOCK);
    var tex6 = eng.textures.get(C.ASSET_TYPE.BLOCK + ':6');
    assert.assertFalse(tex6.ready, 'textura 6 no cargada aún');
    assert.assertNull(tex6.primary, 'sin color primario hasta analizar');
    /* simular descarga asincrónica completada */
    var img6 = makeImageWithPixels(16, 16, function (x, y) { return [200, 30, 30, 255]; });
    if (IS_NODE) { img6.src = tex6.url; }
    var info6 = RD.analyzeImage(img6, { checkTopRow: true });
    assert.assertNotNull(info6.primary, 'color primario tras carga');
    assert.assertEqual(200, info6.primary.r, 'primario rojo');

    assert.beginTest('Caché: radio ±1 pantalla (ventana deslizante)');
    /* Mundo de 300 bloques: una pantalla (~26 bloques) no cubre todo,
       así el radio ±1 pantalla desde el jugador excluye zonas lejanas */
    var eng2 = makeEngine(300);
    /* Registrar 3 texturas de bloque en distintas zonas */
    eng2.registerAsset(1, 1, C.ASSET_TYPE.BLOCK);   /* suelo (todas partes) */
    eng2.registerAsset(2, 1, C.ASSET_TYPE.BLOCK);   /* solo x=200 */
    eng2.registerAsset(3, 1, C.ASSET_TYPE.BLOCK);   /* solo x=290 */
    eng2.setSpawn(50, 90);
    /* Colocar bloque 2 cerca del jugador (¿1 pantalla?) y bloque 3 lejos.
       Con pantalla ~26 bloques: radio desde x=50 cubre 24..76 aprox.
       x=200 está a 150 (lejos atrás) y x=290 a 240 (o 60 por wrap... no:
       290-50=240, wrap corto = 240-300 = -60 -> 60 bloques: fuera). */
    eng2.world.setBlock(200, 50, 2);
    eng2.world.setBlock(290, 50, 3);
    eng2.preloadAround();
    var t2 = eng2.textures.get('1:2');
    var t3 = eng2.textures.get('1:3');
    /* Ambos fuera del radio ±1 pantalla -> COOLING */
    assert.assertEqual(RD.Texture.COOLING, t2.state, 'bloque lejano (x=200) -> COOLING');
    assert.assertEqual(RD.Texture.COOLING, t3.state, 'bloque lejano (x=290) -> COOLING');

    /* Acercarse al bloque 3 (x=290): re-entra al radio -> HOT sin descarga.
       Desde x=285: x=200 queda a 85 (fuera), x=290 a 5 (dentro). */
    var hitsBefore = eng2.textures.stats.cacheHits;
    eng2.player.x = 285;
    eng2.preloadAround();
    assert.assertEqual(RD.Texture.HOT, t3.state, 're-entrada al radio -> HOT');
    assert.assertEqual(hitsBefore + 1, eng2.textures.stats.cacheHits, 'cache hit registrado (sin re-descarga)');

    assert.beginTest('Caché: expiración a los 60s');
    /* Alejarse de nuevo: COOLING; simular 61s -> EXPIRED */
    eng2.player.x = 150;
    eng2.preloadAround();
    assert.assertEqual(RD.Texture.COOLING, t3.state, 'COOLING tras salir');
    t3.coolSince = Date.now() - 61000; /* simular TTL vencido */
    eng2.preloadAround();
    assert.assertEqual(RD.Texture.EXPIRED, t3.state, 'expirada tras 60s');
    /* Reingreso tras expirar: se re-descarga (no es cache hit) */
    var hitsBefore2 = eng2.textures.stats.cacheHits;
    /* Mover también al bloque 2 lejos para aislar el conteo */
    eng2.player.x = 285;
    eng2.preloadAround();
    assert.assertEqual(RD.Texture.HOT, t3.state, 'de vuelta a HOT tras expiración');
    assert.assertEqual(hitsBefore2, eng2.textures.stats.cacheHits, 'sin cache hit: re-descarga');
}

/* ---------- 3. Colisiones RGBA ---------- */
function testCollisions(assert) {
    assert.beginTest('Colisiones: bloque sólido vs traspasable/líquido/void');
    var eng = makeEngine(60, {
        voidIds: [4],
        liquidIds: [3]
    });
    var wld = eng.world;
    assert.assertTrue(wld.isSolid(1), 'bloque 1 sólido');
    assert.assertFalse(wld.isSolid(0), 'aire no sólido');
    assert.assertFalse(wld.isSolid(3), 'líquido no colisiona');
    assert.assertFalse(wld.isSolid(4), 'void no colisiona');

    var col = eng.collision;
    /* Pared de sólidos SOLO en x=30 (el resto aire) */
    var y;
    for (y = 90; y < 100; y++) { wld.setBlock(30, y, 1); }
    assert.assertTrue(col.rectCollides(29.5, 92, 1, 2), 'rect contra pared sólida');
    assert.assertFalse(col.rectCollides(32.5, 92, 1, 2), 'rect en aire: sin colisión');
    /* Pared de void en x=33: el rect solo toca el void -> sin colisión */
    for (y = 90; y < 100; y++) { wld.setBlock(33, y, 4); }
    assert.assertFalse(col.rectCollides(32.8, 92, 1, 2), 'rect NO colisiona con void');
    /* Pared de líquido en x=35: sin colisión */
    for (y = 90; y < 100; y++) { wld.setBlock(35, y, 3); }
    assert.assertFalse(col.rectCollides(34.8, 92, 1, 2), 'rect NO colisiona con líquido');
    /* Control: el sólido sigue colisionando */
    assert.assertTrue(col.rectCollides(29.5, 92, 1, 2), 'pared sólida sigue colisionando');

    assert.beginTest('Colisiones: wrap-X en colisión');
    /* Pared sólida en x=0 y en x=59 (borde); rect que cruza el borde 59->0 */
    for (y = 90; y < 100; y++) {
        wld.setBlock(0, y, 1);
        wld.setBlock(59, y, 1);
    }
    assert.assertTrue(col.rectCollides(58.5, 92, 1.6, 2), 'rect cruza borde 59/0 colisiona');
    assert.assertFalse(col.rectCollides(57.0, 92, 1.0, 2), 'rect antes del borde no colisiona');

    assert.beginTest('Colisiones: entidades no colisionan entre sí');
    /* Dos entidades solapadas: la física del jugador ignora entidades */
    var e1 = eng.spawnEntity(10, 1, 10, 90, 'Max2');
    var e2 = eng.spawnEntity(10, 2, 10.2, 90, 'Otra');
    var hr1 = e1.hitRect(), hr2 = e2.hitRect();
    var overlap = RD.util.aabb(hr1.x, hr1.y, hr1.w, hr1.h, hr2.x, hr2.y, hr2.w, hr2.h);
    assert.assertTrue(overlap, 'las cajas se solapan (geometría)');
    /* Pero el sistema de colisión del mundo no las registra: al mover el
       jugador sobre ellas no hay colisión */
    assert.assertFalse(col.rectCollides(10.0, 90, 0.72, 1.62), 'entidades no bloquean el movimiento');

    assert.beginTest('Colisiones: hitbox de entidad recortada por RGBA');
    /* Textura de entidad con cuerpo solo en el centro del cuadrante */
    var eng3 = makeEngine(60);
    loadEntityTexture(eng3, 20, function (x, y) {
        /* atlas 64x64: solo Q1 (0,0)-(32,32) con un cuerpo 8..24 x 6..30 */
        if (x < 32 && y < 32 && x >= 8 && x < 24 && y >= 6 && y < 30) {
            return [255, 190, 120, 255];
        }
        return [0, 0, 0, 0];
    });
    eng3.setPlayerEntity(20);
    /* hitbox calculada a partir de los píxeles visibles del cuadrante */
    var hb = eng3.player.hitbox;
    assert.assertNotNull(hb, 'hitbox de entidad creada');
    assert.assertEqual(0.25, hb.ox, 'offset X = 8/32');
    assert.assertEqualsDelta(6 / 32, hb.oy, 0.01, 'offset Y = 6/32');
    assert.assertEqualsDelta(16 / 32, hb.w, 0.01, 'ancho visible = 16/32');
    assert.assertEqualsDelta(24 / 32, hb.h, 0.01, 'alto visible = 24/32');
    /* El rect de colisión es más pequeño que el cuadrante completo */
    var hr = eng3.player.hitRect();
    assert.assertTrue(hr.w < 2, 'hitbox recortada < cuadrante completo');

    assert.beginTest('Colisiones: fila superior alfa>=200 anti micro-saltos');
    /* Bloque de pasto: fila superior sólida */
    var infoGrass = RD.analyzeImage(fakeImage(16, 16, function (x, y) {
        if (y < 3) { return [40, 160, 40, 255]; }
        if (y < 5) { return [40, 160, 40, 100]; } /* borde irregular */
        return [120, 90, 60, 255];
    }), { checkTopRow: true });
    assert.assertTrue(infoGrass.topRowSolid, 'pasto: primera hilera superior sólida');

    /* Bloque con fila superior mayormente transparente (ej. arbusto): no sólida */
    var infoBush = RD.analyzeImage(fakeImage(16, 16, function (x, y) {
        if (y < 2) { return (x % 2 === 0) ? [30, 130, 30, 255] : [0, 0, 0, 0]; }
        return [30, 130, 30, 255];
    }), { checkTopRow: true });
    assert.assertFalse(infoBush.topRowSolid, 'bloque hueco arriba: fila superior NO sólida');

    assert.beginTest('Colisiones: esquinas redondeadas de entidad');
    /* Textura con esquina superior izquierda vacía (cabeza redondeada) */
    var hb2 = new RD.EntityHitbox(fakeImage(32, 32, function (x, y) {
        /* círculo aproximado: esquinas vacías */
        var dx = x - 15.5, dy = y - 15.5;
        if (dx * dx + dy * dy <= 14 * 14) { return [200, 60, 60, 255]; }
        return [0, 0, 0, 0];
    }));
    assert.assertTrue(hb2.corner.tl > 0, 'esquina sup-izq recortada');
    assert.assertTrue(hb2.corner.tr > 0, 'esquina sup-der recortada');
    assert.assertTrue(hb2.corner.bl > 0, 'esquina inf-izq recortada');
    assert.assertTrue(hb2.corner.br > 0, 'esquina inf-der recortada');
}

/* helper: imagen falsa con píxeles (Node: stub; navegador: canvas real) */
function fakeImage(w, h, painter) {
    return makeImageWithPixels(w, h, painter);
}

/* ---------- 4. Interacción: rango 4 bloques + oclusión ---------- */
function testInteraction(assert) {
    assert.beginTest('Interacción: rango de 4 bloques');
    var eng = makeEngine(80, { groundBlock: 1 });
    eng.setSpawn(40, 92);
    var inter = eng.interact;

    /* Objetivo a 3 bloques: dentro de rango */
    var v1 = inter.validate(40.5, 92.5, 43.5, 92.5);
    assert.assertTrue(v1.inRange, 'distancia 3: en rango');
    assert.assertFalse(v1.occluded, 'sin bloques interpuestos');
    /* A 4 bloques exactos: en rango */
    var v2 = inter.validate(40.5, 92.5, 44.5, 92.5);
    assert.assertTrue(v2.inRange, 'distancia 4 exacta: en rango');
    /* A 5 bloques: fuera de rango */
    var v3 = inter.validate(40.5, 92.5, 45.5, 92.5);
    assert.assertFalse(v3.inRange, 'distancia 5: fuera de rango');
    /* Rango con wrap-around: jugador en x=1, objetivo en x=79 (delta -2) */
    var v4 = inter.validate(1.5, 92.5, 79.5, 92.5);
    assert.assertTrue(v4.inRange, 'wrap: distancia 2 a través del borde');

    assert.beginTest('Interacción: oclusión de bloques (raycast)');
    /* Muro sólido entre el jugador y el objetivo */
    var eng2 = makeEngine(80, {
        blocks: [[41, 92, 1], [41, 93, 1]]  /* x=41, y=92..93 sólidos */
    });
    var inter2 = eng2.interact;
    /* El objetivo detrás del muro está ocluido aunque el rayo pase por y=92 */
    var o1 = inter2.validate(40.5, 92.5, 43.5, 92.5);
    assert.assertTrue(o1.occluded, 'muro en x=41 bloquea la visión');
    /* Objetivo = el propio bloque del muro: su celda no se auto-ocluye */
    var o2 = inter2.validate(40.5, 92.5, 41.5, 92.5);
    assert.assertFalse(o2.occluded, 'el bloque vecino es visible (sin auto-oclusión)');
    /* Línea despejada por encima del muro (y=91) hacia (43,91) */
    var eng3 = makeEngine(80, { blocks: [[41, 92, 1], [41, 93, 1], [41, 94, 1]] });
    var o3 = eng3.interact.validate(40.5, 91.5, 43.5, 91.5);
    assert.assertFalse(o3.occluded, 'línea alta despejada: visible');
    /* Void no ocluye */
    var eng4 = makeEngine(80, { voidIds: [9], blocks: [[41, 92, 9], [41, 93, 9]] });
    var o4 = eng4.interact.validate(40.5, 92.5, 43.5, 92.5);
    assert.assertFalse(o4.occluded, 'bloques void NO ocluyen');

    assert.beginTest('Interacción: oclusión de entidades');
    var eng5 = makeEngine(80, { blocks: [[41, 90, 1], [41, 91, 1]] });
    eng5.setSpawn(40, 88); /* jugador flotando en y=88, sin suelo que interfiera */
    var ent = eng5.spawnEntity(10, 7, 44, 92, 'MaxNPC');
    /* targetAt sobre la entidad detrás del muro (muro en x=41, y=90..91) */
    var t1 = eng5.interact.targetAt(44.5, 93);
    assert.assertEqual('entity', t1.type, 'objetivo detectado como entidad');
    assert.assertTrue(t1.occluded, 'entidad detrás del muro: ocluida');
    /* Sin muro: entidad visible e interaccionable */
    var eng6 = makeEngine(80);
    eng6.setSpawn(40, 90);
    var ent2 = eng6.spawnEntity(10, 7, 43, 92, 'Visible');
    var t2 = eng6.interact.targetAt(43.5, 93);
    assert.assertEqual('entity', t2.type, 'entidad detectada');
    assert.assertFalse(t2.occluded, 'entidad sin muro: visible');
    assert.assertTrue(t2.inRange, 'entidad a 3 bloques: en rango');

    assert.beginTest('Interacción: bloque válido vs fuera de rango');
    var eng7 = makeEngine(80);
    eng7.setSpawn(40, 90);
    /* Bloque a 2 bloques del jugador */
    eng7.world.setBlock(42, 92, 1);
    var b1 = eng7.interact.targetAt(42.5, 92.5);
    assert.assertEqual('block', b1.type, 'bloque detectado');
    assert.assertTrue(b1.inRange, 'bloque a 2: en rango');
    assert.assertFalse(b1.occluded, 'bloque visible');
    /* Bloque a 6 bloques: fuera de rango */
    eng7.world.setBlock(46, 92, 1);
    var b2 = eng7.interact.targetAt(46.5, 92.5);
    assert.assertFalse(b2.inRange, 'bloque a 6: fuera de rango');

    assert.beginTest('Interacción: execute emite evento con datos del protocolo');
    var eng8 = makeEngine(80);
    eng8.setSpawn(40, 92);
    var captured = null;
    eng8.on('interact', function (ev) {
        captured = ev;
    });
    /* Colocar un bloque delante y ejecutar interact con el puntero sobre él.
     * El puntero se calcula en coordenadas de página (getBoundingClientRect). */
    eng8.world.setBlock(42, 92, 1);
    var rect = { left: 0, top: 0 };
    if (eng8.canvas.getBoundingClientRect) { rect = eng8.canvas.getBoundingClientRect(); }
    var bp8 = eng8.renderer ? eng8.renderer.blockPx : 16;
    eng8.input.pointer.x = rect.left + (42.5 - RD.util.mod(eng8.camera.x, 80)) * bp8;
    eng8.input.pointer.y = rect.top + (92.5 - eng8.camera.y) * bp8;
    eng8.interact.execute(C.CLICK.SHORT);
    assert.assertNotNull(captured, 'evento interact emitido');
    assert.assertEqual(0x01, captured.clickType, 'click corto = 0x01');
    assert.assertTrue(captured.allowed, 'interacción permitida (rango+visión)');
}

/* ---------- 5. Audio posicional ---------- */
function testAudio(assert) {
    assert.beginTest('Audio: distancia con wrap-around en X');
    var A = RD.AudioSystem;
    /* Emisor a 5 bloques por delante (sin wrap) */
    var s1 = A.computeSpatial(50, 90, 55, 90, 100);
    assert.assertEqualsDelta(5, s1.dist, 0.001, 'distancia directa 5');
    assert.assertTrue(s1.audible, 'audible a 5 bloques');
    assert.assertTrue(s1.gain > 0.4, 'ganancia alta cerca');
    /* Emisor "detrás" cruzando el borde: jugador 98, emisor 2 (delta +4) */
    var s2 = A.computeSpatial(98, 90, 2, 90, 100);
    assert.assertEqualsDelta(4, s2.dist, 0.001, 'wrap: distancia mínima 4 (no 96)');
    assert.assertTrue(s2.audible, 'audible a través del borde');
    /* Pan: emisor a la derecha -> pan positivo */
    var s3 = A.computeSpatial(50, 90, 58, 90, 100);
    assert.assertTrue(s3.pan > 0, 'emisor a la derecha: pan > 0');
    /* Emisor a la izquierda (wrap) -> pan negativo */
    var s4 = A.computeSpatial(2, 90, 98, 90, 100);
    assert.assertTrue(s4.pan < 0, 'emisor a la izquierda (wrap): pan < 0');
    /* Atenuación: lejos -> ganancia menor */
    var s5 = A.computeSpatial(50, 90, 60, 90, 100);
    var s6 = A.computeSpatial(50, 90, 55, 90, 100);
    assert.assertTrue(s5.gain < s6.gain, 'más lejos -> menos ganancia');
    /* Fuera de alcance: no audible */
    var s7 = A.computeSpatial(50, 90, 50 + 200, 90, 1000);
    assert.assertFalse(s7.audible, 'a 200 bloques: inaudible');
    /* Distancia Y también atenúa */
    var s8 = A.computeSpatial(50, 90, 50, 70, 100);
    assert.assertEqualsDelta(20, s8.dist, 0.001, 'distancia vertical 20');

    assert.beginTest('Audio: API del motor respeta posición del jugador');
    var eng = makeEngine(100);
    eng.setSpawn(50, 92);
    /* Registrar un sonido y reproducirlo en posición envuelta */
    eng.registerAsset(30, 1, C.ASSET_TYPE.AUDIO);
    var inst = eng.playSoundAt(30, 98, 92, false);
    /* En Node no hay AudioContext: el sistema degrada a htmlaudio/none sin error */
    assert.assertTrue(typeof inst === 'number', 'playSoundAt no lanza error con degradación');
    assert.equal && assert.equal(0, eng.playSoundAt(30, 50, 92) || true, 'reproducción sin excepción');
    /* stopSound no falla */
    eng.stopSound(30);
    assert.assertTrue(true, 'stopSound seguro');
}

/* ---------- 6. HUD, inventario, ítems ---------- */
function testHUDInventory(assert) {
    assert.beginTest('HUD: vida (corazones) e inmortalidad');
    var eng = makeEngine(60);
    eng.setHealth(-1);
    assert.assertEqual(-1, eng.player.health, 'salud -1 = inmortal');
    assert.assertTrue(eng.hud.btns.hearts.innerHTML.indexOf('8734') >= 0 ||
                      eng.hud.btns.hearts.innerHTML.indexOf('\u221E') >= 0 ||
                      eng.hud.btns.hearts.innerHTML.indexOf('∞') >= 0, 'símbolo de inmortal en HUD');
    eng.setHealth(80);
    assert.assertEqual(80, eng.player.health, 'salud 80');
    var heartsHtml = eng.hud.btns.hearts.innerHTML;
    assert.assertTrue(heartsHtml.indexOf('9829') >= 0 || heartsHtml.indexOf('\u2665') >= 0 || heartsHtml.indexOf('♥') >= 0,
        'corazones renderizados');
    eng.setHealth(0);
    assert.assertEqual(0, eng.player.health, 'salud 0 (muerte)');
    /* Con 0 de vida: cero corazones llenos (todos en opacidad baja) */
    var fullHearts = 0, m, html0 = eng.hud.btns.hearts.innerHTML, re = /&#9829;|♥/g;
    var opaque = html0.split('opacity'); /* los corazones vacíos llevan opacity */
    assert.assertTrue(html0.indexOf('9829') >= 0 || html0.indexOf('♥') >= 0, 'queda la fila de corazones');
    assert.assertTrue(/opacity/.test(html0), 'con 0 de vida todos los corazones están atenuados');

    assert.beginTest('HUD: rubíes');
    eng.setRubies(40);
    assert.assertEqual(40, eng.player.rubies, '40 rubíes');
    assert.assertTrue(eng.hud.btns.rubies.innerHTML.indexOf('40') >= 0, 'rubíes visibles en HUD');
    eng.setRubies(7);
    assert.assertTrue(eng.hud.btns.rubies.innerHTML.indexOf('7') >= 0, 'actualización dinámica de rubíes');

    assert.beginTest('Inventario: 25 slots exactos');
    var items = [], i;
    for (i = 0; i < 25; i++) { items.push(i + 1); }
    eng.setInventory(items);
    assert.assertEqual(25, eng.player.inventory.length, 'inventario de 25');
    assert.assertEqual(1, eng.player.inventory[0], 'slot 0 = ítem 1');
    assert.assertEqual(25, eng.player.inventory[24], 'slot 24 = ítem 25');
    /* El panel de inventario tiene 25 slots DOM */
    var domSlots = 0, spans = eng.hud.btns.invPanel.getElementsByTagName('span'), j;
    for (j = 0; j < spans.length; j++) {
        if (spans[j].className.indexOf('rd2d-inv-slot') >= 0) { domSlots++; }
    }
    assert.assertEqual(25, domSlots, '25 slots en el panel DOM');

    assert.beginTest('Inventario: cambio de ítem en mano');
    assert.assertEqual(0, eng.player.handIndex, 'mano inicial = slot 0');
    eng.setItemHand(14);
    assert.assertEqual(14, eng.player.handIndex, 'mano = slot 14');
    assert.assertEqual(15, eng.player.itemInHand(), 'ítem en mano = id 15');
    /* selectHandItem emite evento para la red (SetItemHandDatapacket) */
    var evIdx = -1;
    eng.on('requestSetItemHand', function (idx) { evIdx = idx; });
    eng.selectHandItem(7);
    assert.assertEqual(7, eng.player.handIndex, 'selectHandItem cambia mano');
    assert.assertEqual(7, evIdx, 'evento de red emitido');
    /* Índices fuera de rango rechazados */
    eng.setItemHand(25);
    assert.assertEqual(7, eng.player.handIndex, 'índice 25 ignorado');
    eng.setItemHand(-1);
    assert.assertEqual(7, eng.player.handIndex, 'índice -1 ignorado');

    assert.beginTest('Inventario: SetItemByIndex');
    eng.setItemByIndex(3, 99);
    assert.assertEqual(99, eng.player.inventory[3], 'slot 3 reemplazado por 99');

    assert.beginTest('HUD: panel de inventario abre y cierra');
    eng.toggleInventory();
    assert.assertTrue(eng.hud.invOpen, 'inventario abierto');
    eng.toggleInventory();
    assert.assertFalse(eng.hud.invOpen, 'inventario cerrado');

    assert.beginTest('HUD: chat y pausa');
    var sent = null;
    eng.on('chatSend', function (t) { sent = t; });
    eng.sendChat('Hola Max!');
    assert.assertEqual('Hola Max!', sent, 'chat emitido para la red');
    assert.assertTrue(eng.hud.chatLines.length === 1, 'mensaje en el log del chat');
    eng.addChatMessage('Max: Hola!');
    assert.assertEqual(2, eng.hud.chatLines.length, 'mensaje del servidor en el log');
    eng.setPaused(true);
    assert.assertTrue(eng.paused, 'pausa activada');
    assert.assertTrue(eng.hud.pauseOpen, 'panel de pausa visible');
    eng.setPaused(false);
    assert.assertFalse(eng.paused, 'pausa desactivada');
}

/* ---------- 7. Protocolo binario y paquetes ---------- */
function testProtocol(assert) {
    assert.beginTest('Protocolo: BinaryReader/Writer Big-Endian');
    var w = new RD.BinaryWriter();
    w.ubyte(0x01).ushort(50000).short(-300).boolean(true).string('Max').coord(12.6);
    var bytes = w.toBytes();
    var r = new RD.BinaryReader(bytes);
    assert.assertEqual(0x01, r.ubyte(), 'ubyte id');
    assert.assertEqual(50000, r.ushort(), 'ushort 50000');
    assert.assertEqual(-300, r.short(), 'short -300');
    assert.assertEqual(true, r.boolean(), 'boolean true');
    assert.assertEqual('Max', r.string(), 'string UTF-8');
    assert.assertEqualsDelta(12.6, r.coord(), 0.001, 'coord escalada *100');

    /* UTF-8 multibyte */
    var w2 = new RD.BinaryWriter();
    w2.string('añΩᚠ');
    var r2 = new RD.BinaryReader(w2.toBytes());
    assert.assertEqual('añΩᚠ', r2.string(), 'string multibyte ida y vuelta');

    assert.beginTest('Protocolo: encode de paquetes cliente');
    var eng = makeEngine(60);
    var login = eng.encodeLogin([1, 2, 3, 4, 5, 6]).toBytes();
    assert.assertEqual(0x01, login[0], 'opcode Login');
    assert.assertEqual(0x12, login[1], 'plataforma Web = 0x12');
    var rL = new RD.BinaryReader(login);
    rL.ubyte();
    assert.assertEqual(0x12, rL.ubyte(), 'plataforma');
    var lang = rL.short();
    /* El idioma es el del navegador: en el sandbox es 'en'/'es' según
       navigator del stub; validar ida y vuelta con shortToLang */
    assert.assertEqual(RD.config.shortToLang(lang).length, 2, 'idioma ISO-639-1 de 2 letras');
    assert.assertEqual(RD.config.langToShort(RD.config.shortToLang(lang)), lang, 'lang <-> short ida y vuelta');

    var ping = eng.encodePing().toBytes();
    assert.assertEqual(1, ping.length, 'Ping = 1 byte');
    assert.assertEqual(0x02, ping[0], 'opcode Ping');

    var done = eng.encodeDone().toBytes();
    assert.assertEqual(0x11, done[0], 'opcode Done');

    var chat = eng.encodeChat('Hola!').toBytes();
    assert.assertEqual(0x1D, chat[0], 'opcode Chat');
    var rC = new RD.BinaryReader(chat);
    rC.ubyte();
    assert.assertEqual('Hola!', rC.string(), 'texto del chat');

    var mv = eng.encodeMove(0, 10.6, 14.2).toBytes();
    assert.assertEqual(0x1E, mv[0], 'opcode Move');
    var rM = new RD.BinaryReader(mv);
    rM.ubyte();
    assert.assertEqual(0, rM.ushort(), 'ID mundial 0 = jugador local');
    assert.assertEqualsDelta(10.6, rM.coord(), 0.001, 'x escalada');
    assert.assertEqualsDelta(14.2, rM.coord(), 0.001, 'y escalada');

    var it = eng.encodeSetItemHand(14).toBytes();
    assert.assertEqual(0x16, it[0], 'opcode SetItemHand');
    assert.assertEqual(14, it[1], 'índice de mano');

    var pau = eng.encodeSetPause(true).toBytes();
    assert.assertEqual(0x1C, pau[0], 'opcode SetPause');
    assert.assertEqual(1, pau[1], 'pausa = true');

    var inter = eng.encodeInteract(0x02, 20, 10, 3).toBytes();
    assert.assertEqual(0x18, inter[0], 'opcode Interact');
    var rI = new RD.BinaryReader(inter);
    rI.ubyte();
    assert.assertEqual(0x02, rI.ubyte(), 'click prolongado');
    assert.assertEqualsDelta(20, rI.coord(), 0.001, 'x objetivo');
    assert.assertEqualsDelta(10, rI.coord(), 0.001, 'y objetivo');
    assert.assertEqual(3, rI.ushort(), 'ID mundial de entidad');

    assert.beginTest('Protocolo: parse de paquetes servidor');
    var eng2 = makeEngine(60);

    /* LevelDatapacket: maxX=50 + 5000 ushorts */
    var wLv = new RD.BinaryWriter();
    wLv.ubyte(0x05).ushort(50);
    var bi;
    for (bi = 0; bi < 50 * 100; bi++) { wLv.ushort(bi % 3); }
    var pk = eng2.parseServerPacket(wLv.toBytes());
    assert.assertEqual('Level', pk.name, 'paquete Level aplicado');
    assert.assertEqual(50, eng2.world.maxX, 'maxX aplicado');
    /* index 100 = y=0 + x=1*maxY(100) -> x=1,y=0 con id (100%3)=1 */
    assert.assertEqual(100 % 3, eng2.world.getBlock(1, 0), 'bloque desde paquete (index 100 -> x=1,y=0)');
    /* index 1 = y=1 + x=0 -> x=0,y=1 con id 1 */
    assert.assertEqual(1 % 3, eng2.world.getBlock(0, 1), 'index 1 -> x=0,y=1');

    /* BlockUpdate */
    var wB = new RD.BinaryWriter();
    wB.ubyte(0x16).ushort(50).ushort(3);
    var pkB = eng2.parseServerPacket(wB.toBytes());
    assert.assertEqual('BlockUpdate', pkB.name, 'BlockUpdate aplicado');
    assert.assertEqual(3, eng2.world.getBlockByIndex(50), 'bloque 50 = id 3');

    /* BulkBlockUpdate */
    var wBl = new RD.BinaryWriter();
    wBl.ubyte(0x15).ushort(2).ushortArray([50, 60]).ushortArray([7, 8]);
    eng2.parseServerPacket(wBl.toBytes());
    assert.assertEqual(7, eng2.world.getBlockByIndex(50), 'bulk: index 50 = 7');
    assert.assertEqual(8, eng2.world.getBlockByIndex(60), 'bulk: index 60 = 8');

    /* SetHealth / SetRubies / SetXP */
    var wH = new RD.BinaryWriter();
    wH.ubyte(0x1A).byte(98);
    eng2.parseServerPacket(wH.toBytes());
    assert.assertEqual(98, eng2.player.health, 'SetHealth aplicado');
    var wR = new RD.BinaryWriter();
    wR.ubyte(0x12).ushort(40);
    eng2.parseServerPacket(wR.toBytes());
    assert.assertEqual(40, eng2.player.rubies, 'SetRubies aplicado');
    var wX = new RD.BinaryWriter();
    wX.ubyte(0x13).ushort(6).ubyte(50);
    eng2.parseServerPacket(wX.toBytes());
    assert.assertEqual(6, eng2.player.xpLevel, 'SetXP nivel');
    assert.assertEqual(50, eng2.player.xpPercent, 'SetXP porcentaje');

    /* SetInventory (25 ushorts) */
    var wIv = new RD.BinaryWriter();
    wIv.ubyte(0x0D);
    var ii;
    for (ii = 0; ii < 25; ii++) { wIv.ushort(ii + 100); }
    eng2.parseServerPacket(wIv.toBytes());
    assert.assertEqual(25, eng2.player.inventory.length, 'SetInventory: 25 slots');
    assert.assertEqual(100, eng2.player.inventory[0], 'slot 0 = 100');
    assert.assertEqual(124, eng2.player.inventory[24], 'slot 24 = 124');

    /* SpawnEntity + Move + RemoveEntity */
    var wS = new RD.BinaryWriter();
    wS.ubyte(0x0F).ushort(1).ushort(5).coord(10.6).coord(14.2).string('Max');
    eng2.parseServerPacket(wS.toBytes());
    var ent = eng2._entitiesById[5];
    assert.assertNotNull(ent, 'entidad 5 spawneada');
    assert.assertEqual('Max', ent.name, 'nombre de entidad');
    assert.assertEqualsDelta(10.6, ent.x, 0.001, 'x escalada /100');
    var wMv = new RD.BinaryWriter();
    wMv.ubyte(0x1E).ushort(5).coord(12).coord(15);
    eng2.parseServerPacket(wMv.toBytes());
    assert.assertEqualsDelta(12, ent.x, 0.001, 'MoveEntity aplicado');
    var wRm = new RD.BinaryWriter();
    wRm.ubyte(0x14).ushort(5);
    eng2.parseServerPacket(wRm.toBytes());
    assert.assertNull(eng2._entitiesById[5], 'entidad removida');

    /* SetPlayerEntity + SetSpawn */
    var wPE = new RD.BinaryWriter();
    wPE.ubyte(0x0E).ushort(1);
    eng2.parseServerPacket(wPE.toBytes());
    assert.assertEqual(1, eng2.player.assetId, 'skin del jugador aplicada');
    var wSp = new RD.BinaryWriter();
    wSp.ubyte(0x10).coord(14.5).coord(30.4);
    eng2.parseServerPacket(wSp.toBytes());
    assert.assertEqualsDelta(14.5, eng2.player.x, 0.001, 'spawn x');
    assert.assertEqualsDelta(30.4, eng2.player.y, 0.001, 'spawn y');

    /* SetSpeed (0.20*100=20), SetGravity, SetTime, SetWeather, SetAmbient */
    var wSp2 = new RD.BinaryWriter();
    wSp2.ubyte(0x19).ushort(20);
    eng2.parseServerPacket(wSp2.toBytes());
    assert.assertEqualsDelta(0.20, eng2.physics.speed, 0.001, 'SetSpeed 0.20');
    var wG = new RD.BinaryWriter();
    wG.ubyte(0x1B).boolean(false);
    eng2.parseServerPacket(wG.toBytes());
    assert.assertFalse(eng2.physics.gravityOn, 'SetGravity false = vuelo');
    var wT = new RD.BinaryWriter();
    wT.ubyte(0x09).ushort(3000);
    eng2.parseServerPacket(wT.toBytes());
    assert.assertEqual(3000, eng2.world.time, 'SetTime aplicado');
    var wW = new RD.BinaryWriter();
    wW.ubyte(0x0A).ubyte(0x02);
    eng2.parseServerPacket(wW.toBytes());
    assert.assertEqual(0x02, eng2.world.weather, 'SetWeather lluvia');
    var wAm = new RD.BinaryWriter();
    wAm.ubyte(0x06).boolean(false);
    eng2.parseServerPacket(wAm.toBytes());
    assert.assertFalse(eng2.world.ambient, 'SetAmbient false');
    var wBg = new RD.BinaryWriter();
    wBg.ubyte(0x07).ubyte(100).ubyte(100).ubyte(100);
    eng2.parseServerPacket(wBg.toBytes());
    assert.assertEqual(100, eng2.world.backgroundColor.r, 'SetBackgroundColor r');

    /* SetLiquidBlocks / SetVoidBlocks */
    var wLq = new RD.BinaryWriter();
    wLq.ubyte(0x0B).ushort(2).ushortArray([3, 9]);
    eng2.parseServerPacket(wLq.toBytes());
    assert.assertTrue(eng2.world.isLiquid(9), 'líquido 9 registrado');
    var wVd = new RD.BinaryWriter();
    wVd.ubyte(0x0C).ushort(1).ushortArray([4]);
    eng2.parseServerPacket(wVd.toBytes());
    assert.assertTrue(eng2.world.isVoid(4), 'void 4 registrado');

    /* Chat del servidor */
    var wCh = new RD.BinaryWriter();
    wCh.ubyte(0x1D).string('Max: Hola!');
    eng2.parseServerPacket(wCh.toBytes());
    assert.assertEqual('Max: Hola!', eng2.hud.chatLines[eng2.hud.chatLines.length - 1], 'chat del servidor en pantalla');

    /* AssetsDatapacket */
    var wAs = new RD.BinaryWriter();
    wAs.ubyte(0x04).string('www.assets.com/').ushort(3);
    wAs.ushort(1).ubyte(1).ubyte(C.ASSET_TYPE.BLOCK);
    wAs.ushort(2).ubyte(1).ubyte(C.ASSET_TYPE.ENTITY);
    wAs.ushort(30).ubyte(1).ubyte(C.ASSET_TYPE.AUDIO);
    var pkAs = eng2.parseServerPacket(wAs.toBytes());
    assert.assertEqual('Assets', pkAs.name, 'Assets parseado');
    assert.assertEqual(3, pkAs.assets.length, '3 assets en manifiesto');
    assert.assertNotNull(eng2.textures.get('1:1'), 'textura de bloque registrada');
    assert.assertNotNull(eng2.audio._sounds[30], 'audio 30 registrado');

    /* Disconnect */
    var wD = new RD.BinaryWriter();
    wD.ubyte(0x03).string('Cliente Desactualizado');
    var reason = null;
    eng2.on('disconnected', function (rzn) { reason = rzn; });
    eng2.parseServerPacket(wD.toBytes());
    assert.assertEqual('Cliente Desactualizado', reason, 'razón de desconexión emitida');
}

/* ---------- 8. Física y cámara ---------- */
function testPhysicsCamera(assert) {
    assert.beginTest('Física: gravedad y límites Y');
    var eng = makeEngine(60);
    eng.setSpawn(30, 80);
    var p = eng.player;
    /* Sin suelo bajo el jugador en x=30 (suelo está en y>=95) */
    var before = p.y;
    var i;
    for (i = 0; i < 30; i++) { eng.physics.step(p, { left: false, right: false, jump: false }); }
    assert.assertTrue(p.y > before, 'la gravedad baja al jugador');
    assert.assertTrue(p.onGround, 'aterriza sobre el suelo');
    /* No cae por debajo del límite inferior */
    assert.assertTrue(p.y + eng.physics.entityH <= 100, 'dentro del límite Y inferior');

    assert.beginTest('Física: salto estilo Mario');
    var eng2 = makeEngine(60);
    eng2.setSpawn(30, 93.38);
    var p2 = eng2.player;
    /* Ajustar: colocar al jugador en el suelo */
    eng2.physics.step(p2, {});
    var ySuelo = p2.y;
    var jumped = false, maxY = p2.y;
    for (i = 0; i < 40; i++) {
        eng2.physics.step(p2, { left: false, right: false, jump: i < 3, down: false });
        if (p2.y < ySuelo - 0.05) { jumped = true; }
        if (p2.y < maxY) { maxY = p2.y; }
    }
    assert.assertTrue(jumped, 'el salto eleva al jugador');
    assert.assertTrue(maxY < ySuelo - 0.5, 'altura de salto > 0.5 bloques');
    assert.assertTrue(p2.onGround, 'vuelve al suelo');

    assert.beginTest('Física: movimiento con wrap-around');
    var eng3 = makeEngine(50);
    eng3.setSpawn(48, 93.38);
    eng3.physics.step(eng3.player, {});
    var p3 = eng3.player;
    /* Correr hacia la derecha cruzando el borde 49->0 */
    for (i = 0; i < 100; i++) {
        eng3.physics.step(p3, { left: false, right: true, jump: false, down: false });
    }
    /* 100 ticks * 0.20 = 20 bloques desde x=48 -> x~18 (mod 50) */
    assert.assertTrue(p3.x >= 0 && p3.x < 50, 'posición dentro del mundo tras wrap');
    assert.assertEqualsDelta(18, p3.x, 1.5, 'wrap continuo: llegó a ~x=18');

    assert.beginTest('Física: vuelo sin gravedad');
    var eng4 = makeEngine(60);
    eng4.setSpawn(30, 90);
    eng4.setGravity(false);
    var p4 = eng4.player;
    var y0 = p4.y;
    for (i = 0; i < 10; i++) {
        eng4.physics.step(p4, { left: false, right: false, jump: true, down: false });
    }
    assert.assertTrue(p4.y < y0, 'sin gravedad: el "salto" asciende (vuelo)');

    assert.beginTest('Cámara: follow con wrap y clamp Y');
    var eng5 = makeEngine(100);
    eng5.setSpawn(99, 90);
    /* Seguir al jugador cerca del borde derecho: la cámara no debe saltar */
    var camX1 = eng5.camera.x;
    eng5.player.x = 1; /* cruzó el borde */
    eng5.camera.follow(eng5.player.x, eng5.player.y, 0.72, 1.62);
    var dx = Math.abs(eng5.camera.x - camX1);
    /* El suavizado con delta wrap evita saltos de (maxX - pocos) bloques */
    assert.assertTrue(dx < 30, 'cámara sin salto brusco en wrap (delta=' + dx + ')');
    /* Clamp Y: no subir por encima de 0 */
    eng5.player.y = -50;
    eng5.camera.follow(eng5.player.x, eng5.player.y, 0.72, 1.62);
    assert.assertTrue(eng5.camera.y >= 0, 'cámara no sube del límite superior');
    assert.assertTrue(eng5.camera.y <= 100, 'cámara dentro del límite inferior');
}

/* ---------- 9. Entidades, atlas 64x64 y animaciones ---------- */
function testEntityAtlas(assert) {
    assert.beginTest('Entidades: cuadrantes del atlas 64x64');
    var e = new RD.Entity(1, 1, 0, 0, 'Bot');
    e.animOffset = 0;
    assert.assertEqual(0, e.quad(0), 'reposo -> Q1 (0,0) normal');
    e.moving = true;
    assert.assertEqual(1, e.quad(0), 'caminando frame 0 -> Q2 (32,0) caminar');
    assert.assertEqual(0, e.quad(125), 'caminando frame 1 -> Q1 (ciclo 2 frames)');
    assert.assertEqual(1, e.quad(250), 'caminando frame 2 -> Q2 de nuevo (8 fps)');
    e.jumping = true; e.moving = false;
    assert.assertEqual(2, e.quad(0), 'salto quieto -> Q3 (0,32)');
    e.moving = true;
    assert.assertEqual(3, e.quad(0), 'salto caminando -> Q4 (32,32)');
    e.jumping = false; e.moving = false; e.using = true;
    assert.assertEqual(1, e.quad(0), 'interact en suelo -> como si caminara (Q2)');
    assert.assertEqual(0, e.quad(125), 'interact en suelo -> alterna a Q1');
    e.jumping = true;
    assert.assertEqual(2, e.quad(0), 'interact en salto -> Q3 (pose de salto)');

    assert.beginTest('Entidades: animación de uso con timeout');
    var e2 = new RD.Entity(2, 1, 0, 0, '');
    var now = Date.now();
    e2.playUse(now, 300);
    assert.assertTrue(e2.using, 'usando ítem');
    e2.tick(now + 400);
    assert.assertFalse(e2.using, 'animación de uso termina');

    assert.beginTest('Entidades: coordenadas de mano documentadas');
    var H = RD.HAND_POINTS;
    assert.assertEqual(23, H.REST.x, 'Q1 mano x=23');
    assert.assertEqual(20, H.REST.y, 'Q1 mano y=20');
    assert.assertEqual(25, H.WALK.x, 'Q2 mano x=25');
    assert.assertEqual(20, H.WALK.y, 'Q2 mano y=20');
    assert.assertEqual(22, H.JUMP.x, 'Q3 mano x=22');
    assert.assertEqual(18, H.JUMP.y, 'Q3 mano y=18');
    assert.assertEqual(24, H.JUMP_WALK.x, 'Q4 mano x=24');
    assert.assertEqual(18, H.JUMP_WALK.y, 'Q4 mano y=18');
    /* La mano al caminar va poco más adelante que en el normal */
    assert.assertEqual(2, H.WALK.x - H.REST.x, 'caminar: mano +2 px adelante');
    assert.assertEqual(0, H.WALK.y - H.REST.y, 'caminar: misma altura de mano');
    assert.assertEqual(2, H.JUMP_WALK.x - H.JUMP.x, 'salto caminando: mano adelantada');
    /* Espejo al mirar a la izquierda: x' = 32 - x */
    assert.assertEqual(32 - 23, 32 - H.REST.x, 'espejo x válido');
}

/* ---------- 9b. Animación: respiración, rotación y auto-animación ---------- */
function testAnimation(assert) {
    assert.beginTest('Animación: respiración en reposo');
    var e = new RD.Entity(3, 1, 0, 0, '');
    e.animOffset = 0;
    /* En reposo: baja muy poco (0..2 px) y vuelve a la posición normal */
    var mn = 0, mx = 0, v, k, back0 = false;
    for (k = 0; k <= 2400; k += 50) {
        v = e.breatheOffset(k);
        if (v < mn) { mn = v; }
        if (v > mx) { mx = v; }
        if (v === 0 && k > 0) { back0 = true; }
    }
    assert.assertEqual(0, mx, 'no sube de su posición normal');
    assert.assertTrue(mn >= -2 && mn <= -1, 'baja muy poco (1-2 px): ' + mn);
    assert.assertTrue(back0, 'vuelve a la posición normal');
    /* No respira caminando / saltando / usando */
    e.moving = true;
    assert.assertEqual(0, e.breatheOffset(600), 'no respira caminando');
    e.moving = false; e.jumping = true;
    assert.assertEqual(0, e.breatheOffset(600), 'no respira en salto');
    e.jumping = false; e.using = true;
    assert.assertEqual(0, e.breatheOffset(600), 'no respira al usar ítem');

    assert.beginTest('Animación: ítem rotando al interactuar');
    var e4 = new RD.Entity(4, 1, 0, 0, '');
    assert.assertEqual(0, e4.itemAngle(1000), 'sin uso: ángulo 0');
    e4.playUse(1000, 350);
    assert.assertEqualsDelta(0, e4.itemAngle(1000), 0.001, 'inicio del uso: ángulo 0');
    var mid = e4.itemAngle(1500);
    assert.assertTrue(mid > 3 && mid < 3.3, '250 ms ~= media vuelta (2π rad/s): ' + mid);
    assert.assertTrue(e4.itemAngle(1100) > 0 && e4.itemAngle(1100) < 1,
                      'el ángulo crece con el tiempo');
    e4.tick(1400);
    assert.assertEqual(0, e4.itemAngle(1400), 'tras el uso: ángulo 0');

    assert.beginTest('Entidades remotas: animación automática de caminar');
    var engA = makeEngine(50);
    var npc = engA.spawnEntity(10, 5, 10, 93, 'NPC');
    assert.assertFalse(npc.moving, 'recién spawneado: no camina');
    engA.moveEntity(5, 10.3, 93);
    assert.assertTrue(npc.moving, 'Move corto -> camina');
    assert.assertEqual(1, npc.facing, 'mira a la derecha');
    engA.moveEntity(5, 10.1, 93);
    assert.assertEqual(-1, npc.facing, 'retrocede -> mira a la izquierda');
    /* Dejan de llegar Moves: deja de caminar tras el timeout */
    npc.lastMoveTs = 1000;
    npc.tick(1500);
    assert.assertFalse(npc.moving, 'sin Moves recientes: deja de caminar');

    assert.beginTest('Entidades remotas: mirada correcta cruzando el borde (wrap)');
    var engB = makeEngine(50);
    var npcB = engB.spawnEntity(10, 6, 49, 93, 'Borde');
    engB.moveEntity(6, 0.5, 93); /* cruzó el borde 49 -> 0.5 = +1.5 a la derecha */
    assert.assertEqual(1, npcB.facing, 'cruce del borde: sigue mirando a la derecha');
    assert.assertTrue(npcB.moving, 'sigue caminando');
    assert.assertTrue(npcB.x >= 0 && npcB.x < 1, 'posición envuelta: ' + npcB.x);

    assert.beginTest('Entidades remotas: teleport lejano sin animación');
    var engC = makeEngine(60);
    var npcC = engC.spawnEntity(10, 7, 5, 93, 'TP');
    engC.moveEntity(7, 5.3, 93);
    assert.assertTrue(npcC.moving, 'camina un poco antes del tp');
    engC.moveEntity(7, 40, 93); /* 35 bloques: parte muy lejana del mundo */
    assert.assertTrue(npcC.tp, 'marcado como teleport');
    assert.assertFalse(npcC.moving, 'tp: sin animación de caminar');
    assert.assertFalse(npcC.jumping, 'tp: sin animación de salto');
    assert.assertEqual(0, npcC.quad(0), 'tp: cuadrante de reposo');
    assert.assertEqualsDelta(40, npcC.x, 0.001, 'posición ajustada al destino');
    assert.assertEqualsDelta(93, npcC.groundY, 0.001, 'línea base de suelo re-basada');
    /* Tras un tp, un Move corto vuelve a animar con normalidad */
    engC.moveEntity(7, 40.3, 93);
    assert.assertFalse(npcC.tp, 'tp limpiado en el siguiente Move');
    assert.assertTrue(npcC.moving, 'camina de nuevo tras el tp');

    assert.beginTest('Entidades remotas: salto automático sobre 0.5 bloques');
    var engD = makeEngine(50);
    var npcD = engD.spawnEntity(10, 8, 20, 93, 'Saltarín');
    engD.moveEntity(8, 20.3, 92.9); /* subió 0.1: sigue en el suelo */
    assert.assertFalse(npcD.jumping, '0.1 bloques arriba: sin sprite de salto');
    engD.moveEntity(8, 20.6, 92.2); /* avanza y queda 0.8 bloques sobre la base */
    assert.assertTrue(npcD.jumping, 'más de 0.5 bloques arriba: salto');
    assert.assertTrue(npcD.moving, 'seguía avanzando');
    assert.assertEqual(3, npcD.quad(0), 'salto avanzando -> Q4 (salto caminando)');
    engD.moveEntity(8, 20.9, 93.2); /* volvió al nivel del suelo (más abajo) */
    assert.assertFalse(npcD.jumping, 'de vuelta al suelo');
    assert.assertEqualsDelta(93.2, npcD.groundY, 0.001, 'línea base sigue a la entidad');

    assert.beginTest('Entidades remotas: aterrizaje en nivel superior re-basa');
    var npcE = engD.spawnEntity(10, 9, 30, 93, 'Cima');
    /* Salió volando (o subió saltos) y quedó quieto en Y=91, "en el aire" */
    engD.moveEntity(9, 30, 91);
    assert.assertTrue(npcE.jumping, 'subió 2 bloques: en el aire');
    npcE.lastYChangeTs = 1000;
    npcE.lastMoveTs = 1000;
    npcE.tick(2000); /* 1000 ms sin cambio de Y estando en el aire */
    assert.assertFalse(npcE.jumping, 'sin cambio de Y: aterrizó en un nivel superior');
    assert.assertEqualsDelta(91, npcE.groundY, 0.001, 'nueva línea base = Y actual');

    assert.beginTest('Jugador: moveSelf (tp del servidor) sin animación');
    var engF = makeEngine(50);
    engF.player.moving = true;
    engF.player.jumping = true;
    engF.moveSelf(25, 90);
    assert.assertFalse(engF.player.moving, 'moveSelf: sin animación de caminar');
    assert.assertFalse(engF.player.jumping, 'moveSelf: sin animación de salto');
    assert.assertEqualsDelta(25, engF.player.x, 0.001, 'moveSelf: x');
    assert.assertEqualsDelta(90, engF.player.y, 0.001, 'moveSelf: y');
}

/* ---------- 10. UI del protocolo ---------- */
function testUI(assert) {
    assert.beginTest('UI: ModalUI muestra y responde');
    var eng = makeEngine(60);
    var resp = null;
    eng.showUI({
        type: C.UI_TYPE.MODAL,
        data: { title: 'Comprar', content: '¿Seguro?', negative: 'No', positive: 'Sí' }
    }, function (r) { resp = r; });
    assert.assertTrue(eng.ui.isOpen(), 'modal abierto');
    /* Simular clic en "Sí" (cross-browser: fire del stub o dispatchEvent) */
    var spans = eng.ui.el.getElementsByTagName('span'), i, yesBtn = null;
    for (i = 0; i < spans.length; i++) {
        if (spans[i].className.indexOf('rd2d-modal-yes') >= 0) { yesBtn = spans[i]; }
    }
    assert.assertNotNull(yesBtn, 'botón positivo presente');
    if (yesBtn.fire) { yesBtn.fire('click'); }
    else if (document.createEvent) {
        var clk = document.createEvent('MouseEvents');
        clk.initMouseEvent('click', true, true, window, 0, 0, 0, 0, 0, false, false, false, false, 0, null);
        yesBtn.dispatchEvent(clk);
    } else if (yesBtn.click) { yesBtn.click(); }
    assert.assertNotNull(resp, 'respuesta recibida');
    assert.assertEqual(true, resp.positive, 'respuesta positiva');
    assert.assertFalse(eng.ui.isOpen(), 'modal cerrado tras responder');

    assert.beginTest('UI: respuesta serializable a bytes');
    var w = eng.encodeUIResponse({ type: C.UI_RESPONSE.MODAL, positive: false });
    var bytes = w.toBytes();
    assert.assertEqual(0x1F, bytes[0], 'opcode UI');
    assert.assertEqual(0x01, bytes[1], 'UI Response ID modal');
    assert.assertEqual(0, bytes[2], 'respuesta negativa');

    assert.beginTest('UI: parse de UIDatapacket del servidor');
    var wU = new RD.BinaryWriter();
    wU.ubyte(0x1F).ubyte(0x01)
      .string('Comprar').string('¿Seguro que quieres comprar?')
      .string('No').string('Sí');
    var pk = null;
    var eng2 = makeEngine(60);
    eng2.on('packet', function (p) { pk = p; });
    eng2.parseServerPacket(wU.toBytes());
    assert.assertEqual('UI', pk.name, 'paquete UI identificado');
    assert.assertTrue(eng2.ui.isOpen(), 'UI mostrada desde paquete');
    eng2.ui.close();
}

/* ---------- 11. Polyfills ES3 ---------- */
function testPolyfills(assert) {
    assert.beginTest('Polyfills: rAF con fallback');
    assert.assertTrue(typeof RD.rAF === 'function', 'RD2D.rAF disponible');
    assert.assertTrue(typeof RD.cAF === 'function', 'RD2D.cAF disponible');
    assert.assertTrue(typeof Date.now === 'function', 'Date.now presente');

    assert.beginTest('Polyfills: util.mod con negativos');
    var U = RD.util;
    assert.assertEqual(0, U.mod(50, 50), 'mod(50,50)=0');
    assert.assertEqual(49, U.mod(-1, 50), 'mod(-1,50)=49');
    assert.assertEqual(25, U.mod(-75, 50), 'mod(-75,50)=25');

    assert.beginTest('Compat antiguos: getContext experimental-2d');
    assert.assertTrue(typeof RD.get2D === 'function', 'RD2D.get2D disponible');
    var cvx = document.createElement('canvas');
    cvx.width = 8; cvx.height = 8;
    assert.assertTrue(RD.get2D(cvx) !== null, 'get2D devuelve contexto del stub');
    assert.assertTrue(RD.get2D(null) === null, 'get2D(null) = null');
    var fakeNoCanvas = { getContext: function (kind) { return kind === 'experimental-2d' ? { stub: 1 } : null; } };
    assert.assertTrue(RD.get2D(fakeNoCanvas) && RD.get2D(fakeNoCanvas).stub === 1,
        'fallback a experimental-2d en motores sin 2d');

    assert.beginTest('Compat antiguos: imageSmoothingEnabled prefijado');
    assert.assertTrue(typeof RD.setImageSmoothing === 'function', 'setImageSmoothing disponible');
    var cvm = document.createElement('canvas');
    cvm.width = 8; cvm.height = 8;
    var ctxm = RD.get2D(cvm);
    RD.setImageSmoothing(ctxm, false);
    assert.assertFalse(ctxm.imageSmoothingEnabled, 'imageSmoothingEnabled desactivado');
    assert.assertFalse(ctxm.webkitImageSmoothingEnabled, 'webkitImageSmoothingEnabled desactivado');
    assert.assertFalse(ctxm.mozImageSmoothingEnabled, 'mozImageSmoothingEnabled desactivado');
    assert.assertFalse(ctxm.msImageSmoothingEnabled, 'msImageSmoothingEnabled desactivado');
    assert.assertFalse(ctxm.oImageSmoothingEnabled, 'oImageSmoothingEnabled desactivado');
    RD.setImageSmoothing(ctxm, true);
    assert.assertTrue(ctxm.imageSmoothingEnabled, 'imageSmoothingEnabled reactivado');
    RD.setImageSmoothing(null, false); /* no debe lanzar */

    assert.beginTest('Compat antiguos: vendor transform GPU hint');
    assert.assertTrue(typeof RD.cssTransform === 'string' && RD.cssTransform.length > 0,
        'cssTransform devuelve nombre de propiedad');
    assert.assertTrue(typeof RD.applyGpuHint === 'function', 'applyGpuHint disponible');
    var div = document.createElement('div');
    RD.applyGpuHint(div);
    assert.assertTrue(div.style[RD.cssTransform] === 'translateZ(0)',
        'hint GPU translateZ(0) aplicado via ' + RD.cssTransform);
    RD.applyGpuHint(null); /* no debe lanzar */

    assert.beginTest('Compat antiguos: addEvent con fallback on+type');
    var calls = 0;
    var target2 = { 'onfake': null }; /* sin addEventListener ni attachEvent */
    RD.onEvent(target2, 'fake', function () { calls++; });
    assert.assertTrue(target2['onfake'] !== null, 'handler asignado a onfake');
    target2['onfake']();
    assert.assertEqual(1, calls, 'handler on+type invocado');
    RD.offEvent(target2, 'fake', null);
    assert.assertTrue(target2['onfake'] === null, 'offEvent limpia on+type');

    assert.beginTest('Compat antiguos: AudioContext prefijado');
    var AC = (typeof window !== 'undefined') ? (window.AudioContext || window.webkitAudioContext ||
             window.mozAudioContext || window.oAudioContext || window.msAudioContext) : null;
    if (AC) {
        var aud = new RD.AudioSystem();
        aud.unlock();
        assert.assertTrue(aud.mode === 'webaudio' || aud.mode === 'htmlaudio',
            'AudioSystem inicia en modo ' + aud.mode);
    } else {
        var aud2 = new RD.AudioSystem();
        aud2.unlock();
        assert.assertTrue(aud2.mode === 'htmlaudio' || aud2.mode === 'none',
            'sin AudioContext: degrada a ' + aud2.mode);
    }
}

/* ---------- 12. Render (smoke test del canvas) ---------- */
function testRender(assert) {
    assert.beginTest('Render: frame completo sin excepciones');
    var eng = makeEngine(60, { w: 400, h: 300 });
    eng.setSpawn(30, 90);
    loadBlockTexture(eng, 1, 1, function (x, y) {
        return [34, 120, 30, 255];
    });
    /* Estabilizar la cámara (suavizado) antes de renderizar */
    var i;
    for (i = 0; i < 30; i++) { eng._tick(); }
    /* Render con textura cargada, color de fondo y clima */
    eng.setAmbient(true);
    eng.setTime(6000);
    eng.setWeather(C.WEATHER.RAIN);
    eng.renderer.render();
    /* En Node el ctx stub registra ops; en navegador real basta con que
       render() no lance excepciones y el canvas tenga píxeles pintados. */
    if (eng.ctx.ops) {
        assert.assertTrue(eng.ctx.ops.length > 0, 'operaciones de render registradas');
        /* Fondo con gradiente (cielo) */
        var hasSky = false, i;
        for (i = 0; i < eng.ctx.ops.length; i++) {
            if (eng.ctx.ops[i].op === 'createLinearGradient' || eng.ctx.ops[i].op === 'fillRect') { hasSky = true; break; }
        }
        assert.assertTrue(hasSky, 'cielo/gradiente dibujado');

        assert.beginTest('Render: bloques con textura real y color primario');
        /* Los drawImage del suelo deben existir tras cargar la textura 1 */
        var drawImg = 0;
        for (i = 0; i < eng.ctx.ops.length; i++) {
            if (eng.ctx.ops[i].op === 'drawImage') { drawImg++; }
        }
        assert.assertTrue(drawImg > 0, 'bloques con textura dibujados');
        /* Bloque sin textura -> fillRect con color primario/gris */
        eng.world.setBlock(30, 50, 9);
        eng.registerAsset(9, 1, C.ASSET_TYPE.BLOCK);
        eng.renderer.render();
        var fillRects = 0;
        for (i = 0; i < eng.ctx.ops.length; i++) {
            if (eng.ctx.ops[i].op === 'fillRect') { fillRects++; }
        }
        assert.assertTrue(fillRects > 0, 'bloque sin textura pintado con color plano');
    } else {
        assert.assertTrue(eng.canvas.width > 0 && eng.canvas.height > 0, 'canvas con dimensiones');
        assert.assertTrue(true, 'render() sin excepciones en canvas real');
    }
}

/* ---------- 13. Bucle de integración ---------- */
function testEngineLoop(assert) {
    assert.beginTest('Motor: tick de simulación integrado');
    var eng = makeEngine(60);
    eng.setSpawn(30, 80);
    var ticks = 0;
    eng.on('tick', function () { ticks++; });
    /* 60 ticks: la caída desde y=80 tarda ~38 ticks en asentarse */
    var i;
    for (i = 0; i < 60; i++) { eng._tick(); }
    assert.assertEqual(60, ticks, '60 ticks ejecutados');
    assert.assertTrue(eng.player.onGround, 'jugador asentado en el suelo');
    /* El tiempo avanza 1 tick por tick con ambiente */
    assert.assertEqualsDelta(6000 + 60, eng.world.time, 0, 'tiempo del ambiente avanza 1/tick');

    assert.beginTest('Motor: emisión de selfMove para la red');
    var moves = 0;
    eng.on('selfMove', function () { moves++; });
    /* Simular la tecla D presionada: _tick hace poll() del input */
    eng.input.keys[68] = true;
    var i;
    for (i = 0; i < 10; i++) { eng._tick(); }
    eng.input.keys[68] = false;
    assert.assertTrue(moves > 0, 'selfMove emitido al moverse');
}

/* ============================================================
 * EJECUCIÓN DE LA SUITE
 * ============================================================ */
function main() {
    print('====================================================');
    print(' RetroDual2D Engine — Suite de Tests Automatizados');
    print(' Entorno: ' + (IS_NODE ? 'Node (DOM stub)' : 'Navegador'));
    print('====================================================');
    var t0 = Date.now();

    testWorldWrap(assert);
    testTextureCache(assert);
    testCollisions(assert);
    testInteraction(assert);
    testAudio(assert);
    testHUDInventory(assert);
    testProtocol(assert);
    testPhysicsCamera(assert);
    testEntityAtlas(assert);
    testAnimation(assert);
    testUI(assert);
    testPolyfills(assert);
    testRender(assert);
    testEngineLoop(assert);

    var dt = Date.now() - t0;
    print('');
    print(' Tiempo total: ' + dt + ' ms');
    var ok = assert.summary();
    if (IS_NODE && !ok) { process.exit(1); }
}

main();
