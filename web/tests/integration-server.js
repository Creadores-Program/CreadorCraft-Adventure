#!/usr/bin/env node
/* integration-server.js — Servidor de integración para el cliente web ES3.
 *
 * Usa el SERVIDOR OFICIAL de CreadorCraft-Adventure-ProtocolLib (TypeScript,
 * compilado a dist/cjs) y le inyecta un mundo pequeño con texturas
 * procedurales servidas por HTTP en el mismo proceso:
 *
 *   - WS de juego en ws://127.0.0.1:3984
 *   - Assets HTTP en http://127.0.0.1:3985/<version>/<tipo>/<id>.png
 *     (formato de URL que consume el TextureStore del motor RetroDual2D)
 *
 * Flujo que ejercita:
 *   Login válido (ticket AABBCCDDEEFF) -> Assets + Level + ambientales +
 *   spawn/inventario/entidad -> Done del cliente -> Move del cliente ->
 *   Move del servidor -> Chat -> UI modal del servidor.
 *
 * Ejecutar: node tests/integration-server.js [segundos]   (por defecto 120)
 */
'use strict';
var path = require('path');
var fs = require('fs');
var http = require('http');

var PL = process.env.CCA_PROTOLIB_DIST ||
         path.join(__dirname, '..', '..', '..',
                   'CreadorCraft-Adventure-ProtocolLib',
                   'typescript', 'dist', 'cjs', 'org', 'CreadoresProgram', 'CCAProtocol', 'index.js');
if (!fs.existsSync(PL)) {
    console.error('Compila primero ProtocolLib (dist/cjs): ' + PL);
    process.exit(1);
}
var Lib = require(PL);

var WSPORT = 3984, HTTPPORT = 3985;
var RUN_SECONDS = parseInt(process.argv[2] || '120', 10);

/* ---------------- Assets HTTP (PNG 16x16 procedurales) ---------------- */
function pngBytes(kind, id) {
    /* PNG mínimo 8x8 monocromo generado a mano sería complejo; usamos
     * un PNG válido de 1x1 por tipo codificado en base64 y lo repetimos.
     * El motor solo necesita una imagen cargable. */
    var b64 = {
        block: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        entity: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAXF0nVwAAAABJRU5ErkJggg==',
        other: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGAUS3CzQAAAABJRU5ErkJggg=='
    };
    return Buffer.from(b64[kind] || b64.other, 'base64');
}

var httpServer = http.createServer(function (req, res) {
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.end(pngBytes('block', 0));
});
httpServer.listen(HTTPPORT, '127.0.0.1');

/* ---------------- Mundo ---------------- */
function buildWorld() {
    var maxX = 100, maxY = 100;
    var data = new Array(maxX * maxY).fill(0);
    var x, y;
    for (x = 0; x < maxX; x++) {
        var h = Math.round(78 + Math.sin(x / 7) * 4 + Math.cos(x / 3) * 2);
        for (y = h; y < maxY; y++) {
            data[y + x * maxY] = y === h ? 1 : 2; /* 1 pasto, 2 tierra */
        }
    }
    return new Lib.World(maxX, data);
}

/* ---------------- Servidor de juego ---------------- */
var server = new Lib.Server('127.0.0.1', WSPORT);
var VALID_TICKET = new Uint8Array([0xAA, 0xBB, 0xCC, 0xDD, 0xEE, 0xFF]);
var events = [];
function log(e) {
    events.push(e);
    console.log('[SRV] ' + e);
}

server.setConnectionListener({
    onConnect: function (client) {
        log('connect');
    },
    onDisconnect: function (client) {
        log('disconnect');
    },
    onPacketReceive: function (packet, client) {
        var name = packet.constructor.name || 'packet';
        log('recv ' + name);
        if (packet instanceof Lib.LoginPacket) {
            /* Validación del ticket de prueba. */
            var ok = packet.ticket.length === 6;
            for (var i = 0; i < 6 && ok; i++) { if (packet.ticket[i] !== VALID_TICKET[i]) { ok = false; } }
            if (!ok) {
                var dis = new Lib.DisconnectPacket('ticket-invalido');
                client.sendPacket(dis);
                return;
            }
            /* Batería de configuración del mundo.
             * AssetType no se exporta desde el index: códigos numéricos
             * del protocolo (1=BLOCK, 2=ENTITY). */
            var assets = new Lib.AssetsPacket();
            assets.urlBase = 'http://127.0.0.1:' + HTTPPORT + '/v0/';
            assets.assets = [
                new Lib.Asset(1, 0, 1),
                new Lib.Asset(2, 0, 1),
                new Lib.Asset(3, 0, 1),
                new Lib.Asset(10, 0, 2),
                new Lib.Asset(11, 0, 2)
            ];
            client.sendPacket(assets);
            var level = new Lib.LevelPacket();
            level.world = buildWorld();
            client.sendPacket(level);
            var liq = new Lib.SetLiquidBlocksPacket();
            liq.liquidBlocks = [3];
            client.sendPacket(liq);
            var amb = new Lib.SetAmbientPacket();
            amb.ambient = true;
            client.sendPacket(amb);
            var time = new Lib.SetTimePacket();
            time.time = 6000;
            client.sendPacket(time);
            var weather = new Lib.SetWeatherPacket();
            weather.weather = 0x01; /* CLEAR (no exportado desde el index) */
            client.sendPacket(weather);
            var ent = new Lib.SetPlayerEntityPacket();
            ent.entityId = 10;
            client.sendPacket(ent);
            var spawn = new Lib.SetSpawnPacket();
            spawn.position = new Lib.Vector2(10, 70);
            client.sendPacket(spawn);
            var inv = new Lib.SetInventoryPacket();
            inv.items = new Uint16Array([100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            client.sendPacket(inv);
            var health = new Lib.SetHealthPacket();
            health.health = 100;
            client.sendPacket(health);
            var rubies = new Lib.SetRubiesPacket();
            rubies.rubies = 7;
            client.sendPacket(rubies);
            var xp = new Lib.SetXpPacket();
            xp.level = 1; xp.percent = 25;
            client.sendPacket(xp);
            /* Entidad secundaria de prueba. */
            var se = new Lib.SpawnEntityPacket();
            se.entityId = 11; se.entityWorldId = 1;
            se.position = new Lib.Vector2(14, 70); se.name = 'Troll';
            client.sendPacket(se);
        }
        if (packet instanceof Lib.DonePacket) {
            /* El cliente ya apareció: chat + UI del servidor. */
            setTimeout(function () {
                try {
                    var chat = new Lib.ChatPacket();
                    chat.msg = 'Bienvenido, Max!';
                    client.sendPacket(chat);
                    var ui = new Lib.ServerUiPacket();
                    ui.ui = new Lib.ModalUI('Misión', '¿Aceptar la misión?', 'No', 'Sí');
                    client.sendPacket(ui);
                } catch (e) {
                    log('envío post-done omitido: ' + e.message);
                }
            }, 400);
        }
        if (packet instanceof Lib.MovePacket) {
            /* Eco: mueve una entidad secundaria para validar el flujo. */
            var mv = new Lib.MovePacket();
            mv.entityWorldId = 1;
            mv.position = new Lib.Vector2(packet.position.x + 1, packet.position.y);
            client.sendPacket(mv);
        }
    }
});

server.start();
console.log('Servidor de integración: ws://127.0.0.1:' + WSPORT + ' (assets http://127.0.0.1:' + HTTPPORT + ')');

setTimeout(function () {
    console.log('Cerrando servidor de integración (' + RUN_SECONDS + 's).');
    try { server.stop(); } catch (e) { }
    try { httpServer.close(); } catch (e) { }
    process.exit(0);
}, RUN_SECONDS * 1000);
