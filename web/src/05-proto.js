/* 05-proto.js — DataPackets del protocolo CreadorCraft Adventure.
 *
 * Paridad binaria 1:1 con CreadorCraft-Adventure-ProtocolLib (TypeScript):
 * formato de wire [opcode:u8][payload], Big-Endian, strings con
 * ushort de longitud + bytes UTF-8 y coordenadas escaladas (*100).
 *
 * Opcodes (ver Protocol-Doc):
 *   0x01 LOGIN      0x02 PING        0x03 DISCONNECT  0x04 ASSETS
 *   0x05 LEVEL      0x06 SET_AMBIENT 0x07 SET_BG_COLOR 0x08 SET_BG_ASSET
 *   0x09 SET_TIME   0x0A SET_WEATHER 0x0B SET_LIQUID  0x0C SET_VOID
 *   0x0D SET_INVENTORY 0x0E SET_PLAYER_ENTITY 0x0F SPAWN_ENTITY
 *   0x10 SET_SPAWN  0x11 DONE        0x12 SET_RUBIES  0x13 SET_XP
 *   0x14 REMOVE_ENTITY 0x15 BULK_BLOCK_UPDATE 0x16 BLOCK_UPDATE
 *   0x17 SET_ITEM_BY_INDEX 0x18 INTERACT 0x19 SET_SPEED 0x1A SET_HEALTH
 *   0x1B SET_GRAVITY 0x1C SET_PAUSE 0x1D CHAT       0x1E MOVE
 *   0x1F UI (bidireccional)  0x20 PLAY_SOUND  0x21 STOP_SOUND
 *   0x22 SET_ITEM_HAND
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;
    var Buf = CCAW.CCABuf;

    var OP = {
        LOGIN: 0x01,
        PING: 0x02,
        DISCONNECT: 0x03,
        ASSETS: 0x04,
        LEVEL: 0x05,
        SET_AMBIENT: 0x06,
        SET_BACKGROUND_COLOR: 0x07,
        SET_BACKGROUND_ASSET: 0x08,
        SET_TIME: 0x09,
        SET_WEATHER: 0x0A,
        SET_LIQUID_BLOCKS: 0x0B,
        SET_VOID_BLOCKS: 0x0C,
        SET_INVENTORY: 0x0D,
        SET_PLAYER_ENTITY: 0x0E,
        SPAWN_ENTITY: 0x0F,
        SET_SPAWN: 0x10,
        DONE: 0x11,
        SET_RUBIES: 0x12,
        SET_XP: 0x13,
        REMOVE_ENTITY: 0x14,
        BULK_BLOCK_UPDATE: 0x15,
        BLOCK_UPDATE: 0x16,
        SET_ITEM_BY_INDEX: 0x17,
        INTERACT: 0x18,
        SET_SPEED: 0x19,
        SET_HEALTH: 0x1A,
        SET_GRAVITY: 0x1B,
        SET_PAUSE: 0x1C,
        CHAT: 0x1D,
        MOVE: 0x1E,
        UI: 0x1F,
        PLAY_SOUND: 0x20,
        STOP_SOUND: 0x21,
        SET_ITEM_HAND: 0x22
    };

    /* Plataformas (Protocol-Doc / Platform.ts) */
    var PLATFORM = {
        UNKNOWN: 0x00, ANDROID: 0x01, LINUX: 0x02, J2ME: 0x03, MAC: 0x04,
        BSD: 0x05, SOLARIS: 0x06, RASPBERRY_PI: 0x07, IOS: 0x08, NINTENDO: 0x09,
        PSP: 0x0A, PSVITA: 0x0B, SYMBIAN_OS: 0x0C, BLACKBERRY: 0x0D, PALM_OS: 0x0E,
        FIREFOX_OS: 0x0F, XBOX: 0x10, PLAYSTATION: 0x11, WEB: 0x12,
        WINDOWS_PHONE: 0x13, WINDOWS: 0x14, JAVA: 0x15, KAI_OS: 0x16, WEB_OS: 0x17,
        TIZEN_OS: 0x18, CHROME_OS: 0x19, FIRE_OS: 0x1A
    };

    var PROTOCOL_VERSION = 0x01;

    /** ISO-639-1 de 2 letras -> short Big-Endian (ej. 'es' => 25971). */
    function langToShort(lang) {
        var a = lang.charCodeAt(0) & 0xFF, b = lang.charCodeAt(1) & 0xFF;
        return ((a << 8) | b) & 0xFFFF;
    }

    /* ================= Codificación (cliente -> servidor) ================= */

    /** LoginDatapacket 0x01: plataforma, idioma, versión y ticket de 6 bytes. */
    function encodeLogin(platform, lang, ticket) {
        var w = new Buf();
        w.writeUnsignedByte(OP.LOGIN);
        w.writeByte(platform);
        w.writeShort(langToShort(lang));
        w.writeByte(PROTOCOL_VERSION);
        w.writeBytes(ticket && ticket.length === 6 ? ticket : [0, 0, 0, 0, 0, 0]);
        return w.getArray();
    }

    function encodePing() {
        return [OP.PING];
    }

    function encodeDone() {
        return [OP.DONE];
    }

    function encodeDisconnect(reason) {
        var w = new Buf();
        w.writeUnsignedByte(OP.DISCONNECT);
        w.writeString(reason || '');
        return w.getArray();
    }

    function encodeChat(msg) {
        var w = new Buf();
        w.writeUnsignedByte(OP.CHAT);
        w.writeString(msg || '');
        return w.getArray();
    }

    /** MoveDatapacket 0x1E: id mundial (jugador local = 0) + pos*100. */
    function encodeMove(entityWorldId, x, y) {
        var w = new Buf();
        w.writeUnsignedByte(OP.MOVE);
        w.writeUnsignedShort(entityWorldId & 0xFFFF);
        w.writeUnsignedShort(Math.round(x * 100) & 0xFFFF);
        w.writeUnsignedShort(Math.round(y * 100) & 0xFFFF);
        return w.getArray();
    }

    /** InteractDatapacket 0x18: tipo de clic + coords de mundo + id de entidad. */
    function encodeInteract(clickType, x, y, entityWorldId) {
        var w = new Buf();
        w.writeUnsignedByte(OP.INTERACT);
        w.writeUnsignedByte(clickType);
        w.writeUnsignedShort(x & 0xFFFF);
        w.writeUnsignedShort(y & 0xFFFF);
        w.writeUnsignedShort((entityWorldId || 0) & 0xFFFF);
        return w.getArray();
    }

    /** SetItemHandDatapacket 0x22 (ushort según ProtocolLib). */
    function encodeSetItemHand(index) {
        var w = new Buf();
        w.writeUnsignedByte(OP.SET_ITEM_HAND);
        w.writeUnsignedShort(index & 0xFFFF);
        return w.getArray();
    }

    /** SetPauseDatapacket 0x1C. */
    function encodeSetPause(paused) {
        var w = new Buf();
        w.writeUnsignedByte(OP.SET_PAUSE);
        w.writeBoolean(!!paused);
        return w.getArray();
    }

    /**
     * UIDatapacket 0x1F (respuesta del cliente). resp: el objeto que emite
     * el UIFrame del motor:
     *   { type: 1, positive: bool }                              (Modal)
     *   { type: 2, button: str }                                 (Simple)
     *   { type: 3, checks: [{options:[str]}], inputs: [{text, value}],
     *     button: str }                                          (Custom)
     */
    function encodeUIResponse(resp) {
        var w = new Buf();
        w.writeUnsignedByte(OP.UI);
        var t = resp.type;
        if (t === 1) {
            w.writeUnsignedByte(0x01);
            w.writeBoolean(!!resp.positive);
        } else if (t === 2) {
            w.writeUnsignedByte(0x02);
            w.writeString(resp.button || '');
        } else {
            w.writeUnsignedByte(0x03);
            var checks = resp.checks || [], inputs = resp.inputs || [], i, j;
            w.writeUnsignedByte(checks.length);
            for (i = 0; i < checks.length; i++) {
                var opts = checks[i].options || [];
                w.writeUnsignedByte(opts.length);
                for (j = 0; j < opts.length; j++) { w.writeString(opts[j]); }
            }
            w.writeUnsignedByte(inputs.length);
            for (i = 0; i < inputs.length; i++) {
                w.writeString(inputs[i].text || '');
                w.writeString(inputs[i].value || '');
            }
            w.writeString(resp.button || '');
        }
        return w.getArray();
    }

    /* ============ Decodificación ligera (sniffing servidor -> cliente) ============
     * El motor RetroDual2D aplica los paquetes completos vía
     * parseServerPacket(); esta capa solo extrae lo que el CLIENTE WEB
     * necesita por sí mismo: opcode, desconexión (motivo) y pings. */

    /** Devuelve { op:number, reason?:string } (reason solo en DISCONNECT). */
    function sniffServerPacket(bytes) {
        try {
            var r = new Buf(bytes);
            var op = r.readUnsignedByte();
            var out = { op: op };
            if (op === OP.DISCONNECT) {
                out.reason = r.readString();
            }
            return out;
        } catch (e) {
            return { op: -1 };
        }
    }

    /** Decodifica DisconnectDatapacket completo (opcode ya consumido). */
    function decodeDisconnectPayload(bytes) {
        try {
            var r = new Buf(bytes);
            r.readUnsignedByte();
            return r.readString();
        } catch (e) {
            return '';
        }
    }

    CCAW.proto = {
        OP: OP,
        PLATFORM: PLATFORM,
        PROTOCOL_VERSION: PROTOCOL_VERSION,
        langToShort: langToShort,
        encodeLogin: encodeLogin,
        encodePing: encodePing,
        encodeDone: encodeDone,
        encodeDisconnect: encodeDisconnect,
        encodeChat: encodeChat,
        encodeMove: encodeMove,
        encodeInteract: encodeInteract,
        encodeSetItemHand: encodeSetItemHand,
        encodeSetPause: encodeSetPause,
        encodeUIResponse: encodeUIResponse,
        sniffServerPacket: sniffServerPacket,
        decodeDisconnectPayload: decodeDisconnectPayload
    };
})(this);
