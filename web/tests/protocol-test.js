#!/usr/bin/env node
/* protocol-test.js — Verificación de paridad binaria de la capa ES3
 * (web/src) contra el protocolo oficial.
 *
 * Dos modos:
 *   1) AUTÓNOMO (CI): compara contra valores esperados precalculados a
 *      partir de la especificación de CreadorCraft-Adventure-Protocol-Doc
 *      (wire: [opcode:u8][payload], Big-Endian, strings ushort+UTF-8,
 *      coordenadas *100).
 *   2) CRUZADO (opcional): si CCA_PROTOLIB_DIST apunta a un build CJS de
 *      CreadorCraft-Adventure-ProtocolLib (dist/cjs), codifica los mismos
 *      packets con PacketRegistry y compara BYTE A BYTE.
 *
 * Ejecutar: node tests/protocol-test.js
 */
'use strict';
var fs = require('fs');
var path = require('path');

/* ---------- Carga de la capa ES3 en un contexto simulado ---------- */
var SRC_ORDER = ['00-header.js', '01-compat.js', '02-buf.js', '03-http.js', '04-ws.js',
                 '05-proto.js', '06-auth.js', '07-store.js', '08-audio.js', '09-theme.js',
                 '10-ui.js', '11-game.js'];

var sandboxWindow = {
    /* window mínima para que los módulos carguen (el DOM solo se usa en runtime). */
    setTimeout: setTimeout, clearTimeout: clearTimeout,
    setInterval: setInterval, clearInterval: clearInterval,
    Date: Date, String: String, Math: Math, console: console
};
global.window = sandboxWindow;

var ROOT = path.join(__dirname, '..');
SRC_ORDER.forEach(function (f) {
    var code = fs.readFileSync(path.join(ROOT, 'src', f), 'utf8');
    /* Los módulos se autoejecutan con `this` === window. */
    (function () { eval(code); }).call(sandboxWindow);
});

var CCAW = sandboxWindow.CCAW;
if (!CCAW || !CCAW.proto) {
    console.error('FAIL: no se pudo cargar la capa CCAW');
    process.exit(1);
}

var failures = 0, checks = 0;
function bytesToHex(b) { return b.map(function (v) { return v.toString(16).length < 2 ? '0' + v.toString(16) : v.toString(16); }).join(' '); }
function checkArr(label, expected, actual) {
    checks++;
    var same = expected.length === actual.length &&
               expected.every(function (v, i) { return v === actual[i]; });
    if (same) { console.log('OK   ' + label); }
    else {
        failures++;
        console.log('FAIL ' + label + '\n     esperado: [' + bytesToHex(expected) + ']\n     obtenido: [' + bytesToHex(actual) + ']');
    }
}

var P = CCAW.proto;

/* ================= 1) Valores esperados (especificación) ================= */

/* LoginDatapacket 0x01: [01][plataforma][langBE][protocolo][ticket 6B] */
checkArr('Login WEB/es',
    [0x01, 0x12, 0x65, 0x73, 0x01, 10, 20, 30, 40, 50, 60],
    P.encodeLogin(P.PLATFORM.WEB, 'es', [10, 20, 30, 40, 50, 60]));
checkArr('Login WEB/en',
    [0x01, 0x12, 0x65, 0x6E, 0x01, 0, 0, 0, 0, 0, 0],
    P.encodeLogin(P.PLATFORM.WEB, 'en', null));
checkArr('Login ANDROID/fr',
    [0x01, 0x01, 0x66, 0x72, 0x01, 1, 2, 3, 4, 5, 6],
    P.encodeLogin(P.PLATFORM.ANDROID, 'fr', [1, 2, 3, 4, 5, 6]));

/* Ping / Done: solo opcode. */
checkArr('Ping', [0x02], P.encodePing());
checkArr('Done', [0x11], P.encodeDone());

/* Disconnect con motivo UTF-8. */
(function () {
    var motivo = 'adiós';
    var enc = CCAW.CCABuf.utf8Encode(motivo);
    var expected = [0x03, 0x00, enc.length].concat(enc);
    checkArr('Disconnect UTF-8', expected, P.encodeDisconnect(motivo));
})();

/* Chat. */
(function () {
    var msg = 'ñandú ☺'; /* multibyte */
    var enc = CCAW.CCABuf.utf8Encode(msg);
    var expected = [0x1D, 0x00, enc.length].concat(enc);
    checkArr('Chat multibyte', expected, P.encodeChat(msg));
})();

/* Move: [0x1E][worldId u16][x*100 u16][y*100 u16]. */
checkArr('Move jugador(0) 10.6/14.2',
    [0x1E, 0x00, 0x00, 0x04, 0x24, 0x05, 0x8C],
    P.encodeMove(0, 10.6, 14.2));
checkArr('Move entidad 5',
    [0x1E, 0x00, 0x05, 0x04, 0x24, 0x05, 0x8C],
    P.encodeMove(5, 10.6, 14.2));

/* Interact: [0x18][clickType u8][x u16][y u16][entityId u16]. */
checkArr('Interact LEFT bloque',
    [0x18, 0x01, 0x00, 0x0A, 0x00, 0x14, 0x00, 0x00],
    P.encodeInteract(0x01, 10, 20, 0));
checkArr('Interact RIGHT entidad',
    [0x18, 0x02, 0x00, 0x03, 0x00, 0x07, 0x01, 0xF4],
    P.encodeInteract(0x02, 3, 7, 500));

/* SetItemHand: ushort (2 bytes). */
checkArr('SetItemHand(3)',
    [0x22, 0x00, 0x03],
    P.encodeSetItemHand(3));

/* SetPause. */
checkArr('SetPause(true)', [0x1C, 0x01], P.encodeSetPause(true));
checkArr('SetPause(false)', [0x1C, 0x00], P.encodeSetPause(false));

/* Respuestas de UI. */
checkArr('UIResponse Modal positivo',
    [0x1F, 0x01, 0x01],
    P.encodeUIResponse({ type: 1, positive: true }));
(function () {
    var enc = CCAW.CCABuf.utf8Encode('login');
    var expected = [0x1F, 0x02, 0x00, enc.length].concat(enc);
    checkArr('UIResponse Simple', expected, P.encodeUIResponse({ type: 2, button: 'login' }));
})();
(function () {
    /* Custom: 1 check con 2 opciones, 1 input, botón final. */
    var o1 = CCAW.CCABuf.utf8Encode('si');
    var o2 = CCAW.CCABuf.utf8Encode('no');
    var label = CCAW.CCABuf.utf8Encode('nombre');
    var val = CCAW.CCABuf.utf8Encode('Max');
    var btn = CCAW.CCABuf.utf8Encode('ok');
    var expected = [0x1F, 0x03, 0x01, 0x02, 0x00, o1.length].concat(o1, [0x00, o2.length], o2);
    expected = expected.concat([0x01, 0x00, label.length], label, [0x00, val.length], val);
    expected = expected.concat([0x00, btn.length], btn);
    checkArr('UIResponse Custom', expected, P.encodeUIResponse({
        type: 3,
        checks: [{ options: ['si', 'no'] }],
        inputs: [{ text: 'nombre', value: 'Max' }],
        button: 'ok'
    }));
})();

/* Sniffing de paquetes del servidor. */
(function () {
    var r = P.sniffServerPacket([0x03, 0x00, 0x03, 97, 100, 105]); /* "adi" */
    checks++;
    if (r.op === 0x03 && r.reason === 'adi') { console.log('OK   Sniff Disconnect reason'); }
    else { failures++; console.log('FAIL Sniff Disconnect reason: ' + JSON.stringify(r)); }

    var p = P.sniffServerPacket([0x02]);
    checks++;
    if (p.op === 0x02) { console.log('OK   Sniff Ping'); }
    else { failures++; console.log('FAIL Sniff Ping'); }
})();

/* langToShort (ISO-639-1 a 2 bytes BE). */
(function () {
    var pairs = { es: 25971, en: 25966, pt: 28788, it: 26996, fr: 26226 };
    var k;
    for (k in pairs) {
        if (pairs.hasOwnProperty(k)) {
            checks++;
            if (P.langToShort(k) === pairs[k]) { console.log('OK   langToShort(' + k + ')=' + pairs[k]); }
            else { failures++; console.log('FAIL langToShort(' + k + '): ' + P.langToShort(k)); }
        }
    }
})();

/* Round-trip de CCABuf (strings UTF-8 y ushorts). */
(function () {
    var w = new CCAW.CCABuf();
    var s = 'Contraseña: ñandú ☺ 漢';
    w.writeUnsignedShort(0xBEEF);
    w.writeString(s);
    w.writeUnsignedShort(12);
    var bytes = w.getArray();
    var r = new CCAW.CCABuf(bytes);
    var u1 = r.readUnsignedShort();
    var s2 = r.readString();
    var u2 = r.readUnsignedShort();
    checks++;
    if (u1 === 0xBEEF && s2 === s && u2 === 12) { console.log('OK   CCABuf roundtrip UTF-8'); }
    else { failures++; console.log('FAIL CCABuf roundtrip: "' + s2 + '"'); }
})();

/* hostFromUrl para /get-ticket. */
(function () {
    var cases = [
        ['wss://game.creadores.program:443/play', 'game.creadores.program'],
        ['ws://127.0.0.1:8080', '127.0.0.1'],
        ['wss://servidor.com', 'servidor.com'],
        ['wss://[::1]:9000/ruta', '[::1]']
    ];
    cases.forEach(function (c) {
        checks++;
        var got = CCAW.auth.hostFromUrl(c[0]);
        if (got === c[1]) { console.log('OK   hostFromUrl ' + c[0]); }
        else { failures++; console.log('FAIL hostFromUrl ' + c[0] + ' -> "' + got + '"'); }
    });
})();

/* ================= 2) Paridad cruzada con ProtocolLib (opcional) ================= */
var plDist = process.env.CCA_PROTOLIB_DIST ||
              path.join(__dirname, '..', '..', '..',
                        'CreadorCraft-Adventure-ProtocolLib',
                        'typescript', 'dist', 'cjs', 'org', 'CreadoresProgram', 'CCAProtocol', 'index.js');
if (fs.existsSync(plDist)) {
    console.log('\n-- Paridad cruzada con ProtocolLib (' + plDist + ') --');
    var Lib = require(plDist);
    var LibReg = Lib.PacketRegistry;

    function libBytes(packet) { return Array.prototype.slice.call(LibReg.encode(packet)); }

    /* Login */
    checkArr('X Login WEB/es',
        libBytes(new Lib.LoginPacket(Lib.Platform.WEB, 25971, new Uint8Array([10, 20, 30, 40, 50, 60]))),
        P.encodeLogin(P.PLATFORM.WEB, 'es', [10, 20, 30, 40, 50, 60]));

    /* Ping / Done */
    checkArr('X Ping', libBytes(new Lib.PingPacket()), P.encodePing());
    checkArr('X Done', libBytes(new Lib.DonePacket()), P.encodeDone());

    /* Disconnect */
    checkArr('X Disconnect',
        libBytes(new Lib.DisconnectPacket('adiós')),
        P.encodeDisconnect('adiós'));

    /* Chat */
    checkArr('X Chat',
        libBytes(new Lib.ChatPacket('ñandú ☺')),
        P.encodeChat('ñandú ☺'));

    /* Move */
    var mv = new Lib.MovePacket(5, new Lib.Vector2 ? new Lib.Vector2(10.6, 14.2) : { x: 10.6, y: 14.2 });
    checkArr('X Move', libBytes(mv), P.encodeMove(5, 10.6, 14.2));

    /* Interact */
    var it = new Lib.InteractPacket();
    it.type = Lib.ClickType.RIGHT;
    it.position = { x: 3, y: 7 };
    it.entityWorldId = 500;
    checkArr('X Interact', libBytes(it), P.encodeInteract(0x02, 3, 7, 500));

    /* SetItemHand */
    checkArr('X SetItemHand', libBytes(new Lib.SetItemHandPacket(3)), P.encodeSetItemHand(3));

    /* SetPause */
    var sp = new Lib.SetPausePacket();
    sp.pause = true;
    checkArr('X SetPause', libBytes(sp), P.encodeSetPause(true));

    /* UI responses */
    checkArr('X UIResponse Modal',
        libBytes(new Lib.ClientUiPacket(new Lib.ModalUIResponse(true))),
        P.encodeUIResponse({ type: 1, positive: true }));
    checkArr('X UIResponse Simple',
        libBytes(new Lib.ClientUiPacket(new Lib.SimpleUIResponse('login'))),
        P.encodeUIResponse({ type: 2, button: 'login' }));
} else {
    console.log('\n(Paridad cruzada con ProtocolLib omitida: no se encontró ' + plDist + ')');
}

/* ================= Resultado ================= */
console.log('\n' + (checks - failures) + '/' + checks + ' pruebas OK');
if (failures > 0) {
    console.error(failures + ' FALLOS');
    process.exit(1);
}
console.log('== protocol-test OK ==');
