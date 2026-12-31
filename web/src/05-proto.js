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

    /* ================= Detección de plataforma (LoginDatapacket) =================
     * Tabla oficial (Protocol-Doc es/datapackets/1LoginDatapacket.md y
     * ProtocolLib Platform.ts): 0x00-0x1A. Respaldo OBLIGATORIO: 0x12 Web
     * cuando no se puede determinar un ID válido o la plataforma no
     * exista en la tabla. Cadena ES3 defensiva:
     *   1) navigator.userAgentData (si existe, comprobado con guarda)
     *      y navigator.platform (casos inambiguos + iPad camuflado).
     *   2) navigator.userAgent / appVersion, de MÁS específico a MÁS
     *      genérico (KaiOS/Firefox OS antes que genéricos, Windows Phone
     *      antes que Windows, iOS/iPadOS antes que Mac, Android antes
     *      que Linux, Fire OS/WebOS/Tizen/ChromeOS antes que Linux).
     *   3) Validación estricta: unsigned byte presente en la tabla.
     * Nunca lanza excepciones: navigator/userAgent vacíos o
     * restringidos (WebApps/WebViews) terminan en 0x12 (Web). */

    var PLATFORM_NAMES = [
        'Unknown', 'Android', 'Linux', 'J2ME', 'Mac', 'BSD', 'Solaris',
        'Raspberry Pi', 'iOS', 'Nintendo', 'PSP', 'PS Vita', 'Symbian OS',
        'BlackBerry', 'Palm OS', 'Firefox OS', 'Xbox', 'PlayStation', 'Web',
        'Windows Phone', 'Windows', 'Java', 'KaiOS', 'WebOS', 'Tizen OS',
        'Chrome OS', 'Fire OS'
    ];

    /** ¿unsigned byte presente en la tabla oficial (0x00-0x1A)? */
    function isValidPlatform(id) {
        return typeof id === 'number' && !isNaN(id) &&
               id >= 0 && id <= 0xFF && PLATFORM_NAMES[id] !== undefined;
    }

    /** Minúsculas seguras (navigator puede estar restringido). */
    function _plc(v) {
        try { return String(v).toLowerCase(); } catch (e) { return ''; }
    }

    /**
     * Detección cruda SIN validar. nav puede inyectarse en pruebas;
     * en producción es window.navigator. Devuelve siempre un byte del
     * catálogo o WEB como última opción.
     */
    function detectPlatformRaw(nav) {
        if (!nav) { return PLATFORM.WEB; }
        var ua = '', av = '', s = '';
        try { ua = _plc(nav.userAgent); } catch (e) { ua = ''; }
        try { av = _plc(nav.appVersion); } catch (e) { av = ''; }
        try { s = _plc(nav.platform); } catch (e) { s = ''; }

        /* --- 1a) navigator.userAgentData (Chromium; con guarda ES3) --- */
        try {
            var uad = nav.userAgentData;
            if (uad && typeof uad.platform === 'string') {
                var up = _plc(uad.platform);
                if (up.indexOf('android') >= 0) { return PLATFORM.ANDROID; }
                if (up.indexOf('chrome') >= 0) { return PLATFORM.CHROME_OS; }
                if (up.indexOf('windows') >= 0) { return PLATFORM.WINDOWS; }
                if (up.indexOf('mac') >= 0) { return PLATFORM.MAC; }
                if (up.indexOf('linux') >= 0) { return PLATFORM.LINUX; }
            }
        } catch (e) { /* API ausente o restringida: seguir con UA */ }

        /* --- 1b) Señales ESPECÍFICAS de UA que navigator.platform no
         *         distingue. SIEMPRE antes que los genéricos. --- */
        if (ua.indexOf('kaios') >= 0) { return PLATFORM.KAI_OS; }
        if (ua.indexOf('windows phone') >= 0 || ua.indexOf('iemobile') >= 0 ||
            ua.indexOf('wpdesktop') >= 0) { return PLATFORM.WINDOWS_PHONE; }
        if (ua.indexOf('fire tv') >= 0 || ua.indexOf('firetv') >= 0 ||
            ua.indexOf('kindle') >= 0 || ua.indexOf('silk/') >= 0 ||
            ua.indexOf('; aft') >= 0) { return PLATFORM.FIRE_OS; }
        if (ua.indexOf('webos') >= 0 || ua.indexOf('web0s') >= 0 ||
            ua.indexOf('hpwos') >= 0) { return PLATFORM.WEB_OS; }
        if (ua.indexOf('tizen') >= 0) { return PLATFORM.TIZEN_OS; }
        if (ua.indexOf('firefox os') >= 0 ||
            ua.indexOf('(mobile; rv:') >= 0) { return PLATFORM.FIREFOX_OS; }
        if (ua.indexOf('j2me') >= 0) { return PLATFORM.J2ME; }
        if (ua.indexOf('java/') === 0) { return PLATFORM.JAVA; }
        if (ua.indexOf('nintendo') >= 0) { return PLATFORM.NINTENDO; }
        if (ua.indexOf('psp') >= 0 || ua.indexOf('playstation portable') >= 0) {
            return PLATFORM.PSP;
        }
        if (ua.indexOf('ps vita') >= 0 || ua.indexOf('playstation vita') >= 0) {
            return PLATFORM.PSVITA;
        }
        if (ua.indexOf('playstation') >= 0) { return PLATFORM.PLAYSTATION; }
        if (ua.indexOf('xbox') >= 0) { return PLATFORM.XBOX; }
        if (ua.indexOf('symbian') >= 0 || ua.indexOf('series60') >= 0) {
            return PLATFORM.SYMBIAN_OS;
        }
        if (ua.indexOf('blackberry') >= 0 || ua.indexOf('bb10') >= 0) {
            return PLATFORM.BLACKBERRY;
        }
        if (ua.indexOf('palmsource') >= 0 || ua.indexOf('palmos') >= 0) {
            return PLATFORM.PALM_OS;
        }

        /* --- 1c) navigator.platform: casos INAMBIGUOS. --- */
        if (s.indexOf('iphone') >= 0 || s.indexOf('ipad') >= 0 ||
            s.indexOf('ipod') >= 0) { return PLATFORM.IOS; }
        if (s === 'android') { return PLATFORM.ANDROID; }
        if (s.indexOf('raspberry') >= 0) { return PLATFORM.RASPBERRY_PI; }
        if (s.indexOf('freebsd') >= 0 || s.indexOf('openbsd') >= 0 ||
            s.indexOf('netbsd') >= 0) { return PLATFORM.BSD; }
        if (s.indexOf('sunos') >= 0 || s.indexOf('solaris') >= 0) {
            return PLATFORM.SOLARIS;
        }
        if (s.indexOf('blackberry') >= 0) { return PLATFORM.BLACKBERRY; }

        /* iPadOS 13+ se reporta como MacIntel: multitouch la delata. */
        var mtp = nav.maxTouchPoints;
        if (s.indexOf('mac') === 0 && typeof mtp === 'number' && mtp > 1) {
            return PLATFORM.IOS;
        }

        /* --- 2) UA/appVersion: de más específico a más genérico. --- */
        if (ua.indexOf('cros') >= 0 || ua.indexOf('chromebook') >= 0) {
            return PLATFORM.CHROME_OS;
        }
        if (ua.indexOf('raspbian') >= 0) { return PLATFORM.RASPBERRY_PI; }
        if (ua.indexOf('android') >= 0) { return PLATFORM.ANDROID; }
        if (ua.indexOf('iphone') >= 0 || ua.indexOf('ipad') >= 0 ||
            ua.indexOf('ipod') >= 0 || ua.indexOf('(ios') >= 0) {
            return PLATFORM.IOS;
        }
        if (ua.indexOf('win16') >= 0 || ua.indexOf('win95') >= 0 ||
            ua.indexOf('win98') >= 0 || ua.indexOf('winnt') >= 0 ||
            ua.indexOf('windows') >= 0) { return PLATFORM.WINDOWS; }
        if (ua.indexOf('macintosh') >= 0 || ua.indexOf('mac os x') >= 0 ||
            ua.indexOf('mac_powerpc') >= 0) { return PLATFORM.MAC; }
        if (ua.indexOf('freebsd') >= 0 || ua.indexOf('openbsd') >= 0 ||
            ua.indexOf('netbsd') >= 0) { return PLATFORM.BSD; }
        if (ua.indexOf('sunos') >= 0 || ua.indexOf('solaris') >= 0) {
            return PLATFORM.SOLARIS;
        }
        if (ua.indexOf('x11') >= 0 || ua.indexOf('linux') >= 0) {
            return PLATFORM.LINUX;
        }

        /* --- 3) Genéricos de navigator.platform (UA muda). --- */
        if (s.indexOf('win') >= 0) { return PLATFORM.WINDOWS; }
        if (s.indexOf('mac') >= 0) { return PLATFORM.MAC; }
        if (s.indexOf('linux') >= 0) { return PLATFORM.LINUX; }

        /* Sin ninguna señal válida: este cliente ES web. */
        return PLATFORM.WEB;
    }

    var _platformCache = null;

    /**
     * Byte de plataforma del LoginDatapacket. detectPlatform(nav) con
     * navigator inyectable para pruebas; sin argumento usa (y memoriza)
     * la detección real de window.navigator. Respaldo obligatorio
     * 0x12 (Web) ante cualquier valor inválido o fuera de tabla.
     */
    function detectPlatform(nav) {
        if (!nav && _platformCache !== null) { return _platformCache; }
        var id = PLATFORM.WEB;
        try {
            id = detectPlatformRaw(nav || window.navigator);
        } catch (e) {
            id = PLATFORM.WEB;   /* navigator roto: respaldo seguro */
        }
        if (!isValidPlatform(id)) { id = PLATFORM.WEB; }
        if (!nav) { _platformCache = id; }
        return id;
    }

    /** Helper de diagnóstico: { id, hex, name } (UI/Red y logs). */
    function platformInfo() {
        var id = detectPlatform();
        var hex = '0x' + (id < 16 ? '0' : '') +
            id.toString(16).toUpperCase();
        return { id: id, hex: hex, name: PLATFORM_NAMES[id] || 'Web' };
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
     * parseServerPacket(); esta capa solo extrae lo que el CLIENTE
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
        PLATFORM_NAMES: PLATFORM_NAMES,
        PROTOCOL_VERSION: PROTOCOL_VERSION,
        langToShort: langToShort,
        isValidPlatform: isValidPlatform,
        detectPlatform: detectPlatform,
        platformInfo: platformInfo,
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
