/* 09-theme.js — Tema medieval derivado de assets/icon.png + colores
 * personalizables (marco y botones).
 *
 * Paleta base (muestreada de icon.png, presentada con estética medieval):
 *   - Cubo azul profundo #2E35B8 -> foco/enlaces (acento frío)
 *   - Pasto del icono #A8D84A    -> verde heráldico atenuado #4E7A2E
 *   - Rojo del arcoíris #D8322A  -> rojo heráldico #C1352D
 *   - Sombra del texto #101010   -> fondo pergamino nocturno #16110B
 *   - Contorno verde #22E020    -> dorado viejo #C9A227 (contraste medieval)
 *   - Teal del Cubo #3FD9C0     -> jade para detalles
 *
 * La personalización usa <input type="color"> con respaldo ES3:
 * muestras predefinidas + entrada hexadecimal (#RRGGBB).
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    var DEFAULTS = {
        frame: '#6B4E2E',    /* roble curado */
        button: '#3A2B18',  /* madera oscura */
        ent: 'red',         /* Entertainment: rojo heráldico */
        musicVol: 65,       /* % de la música del menú (antes 0.65 fijo) */
        clickVol: 100       /* % del clic de UI */
    };

    /* Muestras medievales predefinidas (respaldo sin input type=color). */
    var SWATCHES = [
        '#6B4E2E', '#3A2B18', '#241B10', '#8A6A3A',
        '#C9A227', '#4E7A2E', '#2E35B8', '#C1352D',
        '#3FD9C0', '#7A5A3A', '#5A4632', '#A8823A'
    ];

    var ENT_COLORS = {
        red: '#C1352D',
        green: '#2FA84F'
    };

    function CCATheme() {
        this.settings = {
            frame: DEFAULTS.frame,
            button: DEFAULTS.button,
            ent: DEFAULTS.ent,
            music: true,
            musicVol: DEFAULTS.musicVol,
            clickVol: DEFAULTS.clickVol,
            muteAll: false,      /* silencio total (música + clics) */
            cinematics: true,    /* cinemáticas de fondo de los menús */
            discordRpc: true,    /* Rich Presence (solo wrapper de escritorio) */
            wsMode: 'auto'       /* 'auto' (cadena con respaldo) | 'native' */
        };
        this.colorInputSupported = false;
    }

    CCATheme.prototype.init = function (stored) {
        /* ¿Soporta input type=color? (detección ES3) */
        var probe = window.document.createElement('input');
        var supported = false;
        try {
            probe.setAttribute('type', 'color');
            supported = (probe.type === 'color');
        } catch (e) {
            supported = false;
        }
        this.colorInputSupported = supported;

        /* Restaurar ajustes guardados ("clave:valor clave:valor ..."). */
        if (stored) {
            var i, parts = stored.split(' ');
            for (i = 0; i < parts.length; i++) {
                var kv = parts[i].split(':');
                if (kv.length === 2 && this._valid(kv[0])) {
                    this.settings[kv[0]] = this._sanitize(kv[0], kv[1]);
                }
            }
        }
        this.apply();
    };

    CCATheme.prototype._valid = function (k) {
        return k === 'frame' || k === 'button' || k === 'ent' ||
               k === 'music' || k === 'musicVol' || k === 'clickVol' ||
               k === 'muteAll' || k === 'cinematics' || k === 'discordRpc' ||
               k === 'wsMode';
    };

    CCATheme.prototype._sanitize = function (k, v) {
        var n;
        if (k === 'ent') { return v === 'green' ? 'green' : 'red'; }
        if (k === 'music') { return v === 'false' ? false : true; }
        if (k === 'musicVol' || k === 'clickVol') {
            n = parseInt(v, 10);
            if (isNaN(n) || n < 0 || n > 100) { n = DEFAULTS[k]; }
            return n;
        }
        if (k === 'muteAll' || k === 'cinematics') { return v === 'true' ? true : false; }
        if (k === 'discordRpc') { return v === 'false' ? false : true; }
        if (k === 'wsMode') { return v === 'native' ? 'native' : 'auto'; }
        return this.validHex(v) ? this.normalizeHex(v) : DEFAULTS[k];
    };

    CCATheme.prototype.validHex = function (s) {
        if (typeof s !== 'string') { return false; }
        if (s.charAt(0) === '#') { s = s.substring(1); }
        if (s.length !== 6) { return false; }
        var i, c;
        for (i = 0; i < 6; i++) {
            c = s.charAt(i).toLowerCase();
            if ((c < '0' || c > '9') && (c < 'a' || c > 'f')) { return false; }
        }
        return true;
    };

    CCATheme.prototype.normalizeHex = function (s) {
        if (s.charAt(0) !== '#') { s = '#' + s; }
        return s.toLowerCase();
    };

    /** Oscurece un color hex (para fondos de panel derivados del marco). */
    CCATheme.prototype.darken = function (hex, amount) {
        var r = parseInt(hex.substring(1, 3), 16);
        var g = parseInt(hex.substring(3, 5), 16);
        var b = parseInt(hex.substring(5, 7), 16);
        r = Math.max(0, Math.round(r * (1 - amount)));
        g = Math.max(0, Math.round(g * (1 - amount)));
        b = Math.max(0, Math.round(b * (1 - amount)));
        return '#' + this._pad(r) + this._pad(g) + this._pad(b);
    };

    /** Aclara un color hex (para bordes internos). */
    CCATheme.prototype.lighten = function (hex, amount) {
        var r = parseInt(hex.substring(1, 3), 16);
        var g = parseInt(hex.substring(3, 5), 16);
        var b = parseInt(hex.substring(5, 7), 16);
        r = Math.min(255, Math.round(r + (255 - r) * amount));
        g = Math.min(255, Math.round(g + (255 - g) * amount));
        b = Math.min(255, Math.round(b + (255 - b) * amount));
        return '#' + this._pad(r) + this._pad(g) + this._pad(b);
    };

    CCATheme.prototype._pad = function (n) {
        var h = (n & 0xFF).toString(16);
        return h.length < 2 ? '0' + h : h;
    };

    /** Contraste de texto (pergamino u oscuridad) según luminancia. */
    CCATheme.prototype.textColorFor = function (hex) {
        var r = parseInt(hex.substring(1, 3), 16);
        var g = parseInt(hex.substring(3, 5), 16);
        var b = parseInt(hex.substring(5, 7), 16);
        var lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
        return lum > 0.55 ? '#241B10' : '#EDE0C8';
    };

    /** Escribe el <style id="custom-theme"> con los colores activos. */
    CCATheme.prototype.apply = function () {
        var frame = this.settings.frame;
        var button = this.settings.button;
        var frameLight = this.lighten(frame, 0.25);
        var frameDark = this.darken(frame, 0.45);
        var textOnButton = this.textColorFor(button);
        var ent = document.getElementById('entertainment');
        if (ent) {
            ent.style.color = ENT_COLORS[this.settings.ent] || ENT_COLORS.red;
        }
        var css =
            '.cc-btn { background-color: ' + button + ' !important; border-color: ' + frame + ' !important; color: ' + textOnButton + ' !important; }\n' +
            '.cc-btn.cc-btn-danger { color: #F0C8B8 !important; }\n' +
            '.cc-frame { border-color: ' + frame + ' !important; }\n' +
            '.cc-frame:before, .cc-frame:after { border-color: ' + frameLight + ' !important; }\n' +
            '.cc-input, .cc-select { border-color: ' + frame + ' !important; }\n' +
            '.cc-label { color: ' + frameLight + ' !important; }\n' +
            '.cc-panel-title { color: ' + frameLight + ' !important; }\n' +
            '.server-entry { border-color: ' + frameDark + ' !important; background-color: ' + frameDark + ' !important; }\n' +
            '#btn-fullscreen { border-color: ' + frameLight + ' !important; }\n' +
            '.load-stage.active .stage-mark { border-color: ' + frameLight + ' !important; }\n' +
            '.settings-cat { border-color: ' + frameDark + ' !important; }\n' +
            '.settings-cat.active { border-color: ' + frameLight + ' !important; color: ' + frameLight + ' !important; }\n' +
            '.vol-seg { border-color: ' + frameDark + ' !important; }\n' +
            '.vol-seg.on { background-color: ' + frameLight + ' !important; }\n' +
            '.settings-state { border-color: ' + frameDark + ' !important; }';
        this._writeStyle(css);
        this.persist();
    };

    /** Restablece TODOS los ajustes (colores, audio, cinemáticas, red). */
    CCATheme.prototype.resetAll = function () {
        this.settings.frame = DEFAULTS.frame;
        this.settings.button = DEFAULTS.button;
        this.settings.ent = DEFAULTS.ent;
        this.settings.music = true;
        this.settings.musicVol = DEFAULTS.musicVol;
        this.settings.clickVol = DEFAULTS.clickVol;
        this.settings.muteAll = false;
        this.settings.cinematics = true;
        this.settings.wsMode = 'auto';
        this.apply();
    };

    /** Restablece y limpia los estilos dinámicos. */
    CCATheme.prototype.reset = function () {
        this.settings.frame = DEFAULTS.frame;
        this.settings.button = DEFAULTS.button;
        this.settings.ent = DEFAULTS.ent;
        this._writeStyle('');
        var ent = document.getElementById('entertainment');
        if (ent) { ent.style.color = ENT_COLORS.red; }
        this.persist();
    };

    CCATheme.prototype._writeStyle = function (css) {
        var el = document.getElementById('custom-theme');
        if (!el) { return; }
        try {
            if (el.styleSheet) {
                el.styleSheet.cssText = css;      /* IE antiguo */
            } else if (typeof el.textContent === 'string') {
                el.textContent = css;
            } else {
                el.appendChild(document.createTextNode(css));
            }
        } catch (e) { /* sin estilos dinámicos: la paleta base del CSS queda */ }
    };

    CCATheme.prototype.persist = function () {
        var s = this.settings;
        var value = 'frame:' + s.frame + ' button:' + s.button +
                    ' ent:' + s.ent + ' music:' + (s.music ? 'true' : 'false') +
                    ' musicVol:' + s.musicVol + ' clickVol:' + s.clickVol +
                    ' muteAll:' + (s.muteAll ? 'true' : 'false') +
                    ' cinematics:' + (s.cinematics ? 'true' : 'false') +
                    ' discordRpc:' + ((s.discordRpc !== false) ? 'true' : 'false') +
                    ' wsMode:' + s.wsMode;
        CCAW.store.set('settings', value);
    };

    /** Serializa/deserializa la cuenta: "usuario\x01tokenHex". */
    CCATheme.prototype.tokenToHex = function (bytes) {
        var out = '', i;
        for (i = 0; i < bytes.length; i++) { out += this._pad(bytes[i]); }
        return out;
    };
    CCATheme.prototype.hexToToken = function (hex) {
        var out = [], i;
        for (i = 0; i + 1 < hex.length; i += 2) {
            out.push(parseInt(hex.substring(i, i + 2), 16));
        }
        return out;
    };

    CCAW.theme = new CCATheme();
    CCAW.SWATCHES = SWATCHES;
})(this);
