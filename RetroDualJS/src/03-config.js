/* ============================================================
 * 03-config.js — Constantes del protocolo CreadorCraft 2D
 * (opcodes 0x01-0x21, AssetType, plataformas, clima, clicks)
 * ============================================================ */
(function (RD2D) {

    var C = RD2D.config = {};

    /* --- Versiones --- */
    C.ENGINE_VERSION   = '1.1.0';
    C.PROTOCOL_VERSION = 0x01;

    /* --- Plataformas (LoginDatapacket) --- */
    C.PLATFORM = {
        UNKNOWN: 0x00, ANDROID: 0x01, LINUX: 0x02, J2ME: 0x03, MAC: 0x04,
        BSD: 0x05, SOLARIS: 0x06, RASPBERRY_PI: 0x07, IOS: 0x08, NINTENDO: 0x09,
        PSP: 0x0A, PS_VITA: 0x0B, SYMBIAN_OS: 0x0C, BLACKBERRY: 0x0D, PALM_OS: 0x0E,
        FIREFOX_OS: 0x0F, XBOX: 0x10, PLAYSTATION: 0x11, WEB: 0x12,
        WINDOWS_PHONE: 0x13, WINDOWS: 0x14, JAVA: 0x15, KAIOS: 0x16, WEBOS: 0x17,
        TITEN_OS: 0x18, CHROME_OS: 0x19, FIRE_OS: 0x1A
    };

    /* --- OpCodes de DataPackets --- */
    C.OP = {
        LOGIN: 0x01, PING: 0x02, DISCONNECT: 0x03, ASSETS: 0x04, LEVEL: 0x05,
        SET_AMBIENT: 0x06, SET_BG_COLOR: 0x07, SET_BG_ASSET: 0x08, SET_TIME: 0x09,
        SET_WEATHER: 0x0A, SET_LIQUID_BLOCKS: 0x0B, SET_VOID_BLOCKS: 0x0C,
        SET_INVENTORY: 0x0D, SET_PLAYER_ENTITY: 0x0E, SPAWN_ENTITY: 0x0F,
        SET_SPAWN: 0x10, DONE: 0x11, SET_RUBIES: 0x12, SET_XP: 0x13,
        REMOVE_ENTITY: 0x14, BULK_BLOCK_UPDATE: 0x15, BLOCK_UPDATE: 0x16,
        SET_ITEM_HAND: 0x16, SET_ITEM_BY_INDEX: 0x17, INTERACT: 0x18,
        SET_SPEED: 0x19, SET_HEALTH: 0x1A, SET_GRAVITY: 0x1C, SET_PAUSE: 0x1C,
        CHAT: 0x1D, MOVE: 0x1E, UI: 0x1F, PLAY_SOUND: 0x20, STOP_SOUND: 0x21
    };
    /* Nota: el protocolo define 0x16 para BlockUpdate y SetItemHand y 0x1C para
       SetPause y (doc README) SetGravity=0x1B / SetPause=0x1C. Mantenemos ambos
       mapeos; el despachador de red usa el contexto de dirección para 0x16/0x1C. */

    C.OP.SET_GRAVITY = 0x1B;

    /* --- AssetType (AssetsDatapacket) --- */
    C.ASSET_TYPE = {
        BLOCK: 0x01, ENTITY: 0x02, AUDIO: 0x03, ITEM: 0x04, SUN: 0x05,
        MOON: 0x06, CLICK_SOUND: 0x07, DAY_CLOUD: 0x08, NIGHT_CLOUD: 0x09,
        RAIN_CLOUD: 0x10, BACKGROUND: 0x11, RUBY: 0x12
    };

    /* --- Clima (SetWeather) --- */
    C.WEATHER = { CLEAR: 0x01, RAIN: 0x02, SNOW: 0x03 };

    /* --- Tipo de click (InteractDatapacket) --- */
    C.CLICK = { SHORT: 0x01, LONG: 0x02 };

    /* --- UI (UIDatapacket) --- */
    C.UI_TYPE = { MODAL: 0x01, SIMPLE: 0x02, CUSTOM: 0x03 };
    C.UI_ELEMENT = { BUTTON: 0x01, TEXT: 0x02, IMAGE: 0x03, CHECK: 0x04, INPUT: 0x05 };
    C.UI_RESPONSE = { MODAL: 0x01, SIMPLE: 0x02, CUSTOM: 0x03 };

    /* --- Mundo --- */
    C.WORLD = {
        MAX_Y: 100,             /* altura fija en bloques */
        MIN_MAX_X: 50,          /* mínimo 50 bloques de ancho */
        MAX_MAX_X: 500,         /* máximo 500 bloques de ancho */
        TICKS_PER_DAY: 24000,
        INVENTORY_SIZE: 25,
        DEFAULT_SPEED: 0.20,    /* bloques/tick */
        DEFAULT_GRAVITY: true
    };

    /* --- Motor --- */
    C.ENGINE = {
        TICK_MS: 50,            /* 20 ticks/s como Minecraft */
        TEXTURE_TTL_MS: 60000,  /* 60s de gracia tras salir del radio de caché */
        PRELOAD_SCREENS: 1,     /* ±1 pantalla de precarga de texturas */
        INTERACT_RANGE: 4,      /* rango de interacción en bloques */
        TEXTURE_ALPHA_SOLID: 200, /* alfa mínimo de la fila superior del bloque */
        BLOCK_PX: 16,           /* tamaño de textura de bloque/ítem/sol/luna/rubí */
        CLOUD_PX: 32,           /* tamaño de nubes */
        ENTITY_ATLAS_PX: 64,    /* atlas de entidades 64x64 */
        ENTITY_QUAD_PX: 32,     /* cuadrante 32x32 */
        ENTITY_RENDER_PX: 32,   /* tamaño de render de entidad (1 cuadrante) */
        AUDIO_MAX_DIST: 48,     /* distancia máx. de audio en bloques (~3 pantallas) */

        /* --- Animación de entidades (v1.1.0) --- */
        WALK_FRAME_MS: 125,     /* ciclo de caminar: 2 frames (Q1<->Q2) a 8 fps */
        BREATHE_PERIOD_MS: 2400, /* ciclo de respiración en reposo */
        BREATHE_AMPLITUDE_PX: 2, /* bajada máx. al respirar (px, muy poco) */
        ITEM_ROT_SPEED: 6.2832, /* rad/s de rotación del ítem al interactuar (2π) */
        AIR_EPSILON: 0.5,       /* bloques sobre la línea base para sprite de salto */
        TP_BLOCKS: 16,          /* desplazamiento mayor a esto en 1 Move = teleport */
        MOVE_TIMEOUT_MS: 300,   /* sin Moves: la entidad deja de caminar */
        AIR_STABLE_MS: 450      /* sin cambio de Y en el aire: re-basar (aterrizó) */
    };

    /* --- Login corto ISO-639-1 -> short big-endian (ej. 'es' -> 0x6573) --- */
    C.langToShort = function (lang2) {
        var a = lang2.charCodeAt(0) || 0x65, b = lang2.charCodeAt(1) || 0x6E;
        return ((a & 0xFF) << 8) | (b & 0xFF);
    };

    C.shortToLang = function (s) {
        return String.fromCharCode((s >> 8) & 0xFF, s & 0xFF).toLowerCase();
    };

    /* --- URL de assets según AssetsDatapacket --- */
    C.assetUrl = function (baseUrl, type, id) {
        /* urlBase sin protocolo -> siempre https:// */
        var base = ('' + baseUrl).replace(/^https?:\/\//, '').replace(/\/+$/, '');
        switch (type) {
        case C.ASSET_TYPE.BLOCK:      return 'https://' + base + '/b/' + id + '.png';
        case C.ASSET_TYPE.ENTITY:     return 'https://' + base + '/e/' + id + '.png';
        case C.ASSET_TYPE.AUDIO:      return 'https://' + base + '/a/' + id + '.ogg';
        case C.ASSET_TYPE.ITEM:       return 'https://' + base + '/i/' + id + '.png';
        case C.ASSET_TYPE.BACKGROUND: return 'https://' + base + '/f/' + id + '.png';
        case C.ASSET_TYPE.SUN:        return 'https://' + base + '/sun.png';
        case C.ASSET_TYPE.MOON:       return 'https://' + base + '/moon.png';
        case C.ASSET_TYPE.CLICK_SOUND:return 'https://' + base + '/click.ogg';
        case C.ASSET_TYPE.DAY_CLOUD:  return 'https://' + base + '/daycloud.png';
        case C.ASSET_TYPE.NIGHT_CLOUD:return 'https://' + base + '/nightcloud.png';
        case C.ASSET_TYPE.RAIN_CLOUD: return 'https://' + base + '/raincloud.png';
        case C.ASSET_TYPE.RUBY:       return 'https://' + base + '/ruby.png';
        default: return 'https://' + base + '/b/' + id + '.png';
        }
    };

    /* Formato de audio alternativo (J2ME/retro): .wav PCM 8kHz 8-bit mono */
    C.assetUrlAudioWav = function (baseUrl, id) {
        var base = ('' + baseUrl).replace(/^https?:\/\//, '').replace(/\/+$/, '');
        return 'https://' + base + '/a/' + id + '.wav';
    };

})(RD2D);
