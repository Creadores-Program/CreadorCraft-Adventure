/* ============================================================
 * 02-binary.js — Lector/Escritor binario Big-Endian
 * Alineado 1:1 con el protocolo CreadorCraft 2D:
 *   byte(int8) / ubyte(uint8) / short(int16) / ushort(uint16)
 *   boolean (0x01|0x00) / String (ushort len + bytes UTF-8)
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;

    /* ---------------- Lector ---------------- */
    function BinaryReader(buffer) {
        this._u8 = RD2D.u8(buffer);
        this._v = null;
        this._pos = 0;
        if (typeof DataView === 'function' && buffer && (buffer.byteLength !== undefined || buffer.buffer)) {
            try {
                this._v = new DataView(buffer.byteLength !== undefined ? buffer : buffer.buffer);
            } catch (ex) { this._v = null; }
        }
        this.length = this._u8.length;
    }

    BinaryReader.prototype.rewind = function () { this._pos = 0; return this; };
    BinaryReader.prototype.eof = function () { return this._pos >= this.length; };
    BinaryReader.prototype.remaining = function () { return this.length - this._pos; };

    BinaryReader.prototype.ubyte = function () {
        return this._u8[this._pos++] & 0xFF;
    };

    BinaryReader.prototype.byte = function () {
        var v = this.ubyte();
        return v > 127 ? v - 256 : v;
    };

    BinaryReader.prototype.ushort = function () {
        var hi = this.ubyte(), lo = this.ubyte();
        return (hi << 8) | lo;
    };

    BinaryReader.prototype.short = function () {
        var v = this.ushort();
        return v > 32767 ? v - 65536 : v;
    };

    /* Coordenada escalada: pos*100 (ushort) -> float */
    BinaryReader.prototype.coord = function () {
        return this.ushort() / 100;
    };

    BinaryReader.prototype.boolean = function () {
        return this.ubyte() === 0x01;
    };

    BinaryReader.prototype.string = function () {
        var len = this.ushort();
        var bytes = [], i;
        for (i = 0; i < len; i++) { bytes.push(this.ubyte()); }
        return RD2D.decodeUTF8(bytes);
    };

    BinaryReader.prototype.bytes = function (n) {
        var out = [], i;
        for (i = 0; i < n; i++) { out.push(this.ubyte()); }
        return out;
    };

    /* ushortArray(n): n opcional (si se omite lee primero un ushort de cantidad) */
    BinaryReader.prototype.ushortArray = function (n) {
        var count = typeof n === 'number' ? n : this.ushort(), i, out = [];
        for (i = 0; i < count; i++) { out.push(this.ushort()); }
        return out;
    };

    /* ---------------- Escritor ---------------- */
    function BinaryWriter() {
        this._bytes = [];
    }

    BinaryWriter.prototype.ubyte = function (v) {
        this._bytes.push(v & 0xFF);
        return this;
    };

    BinaryWriter.prototype.byte = function (v) {
        v = v < 0 ? v + 256 : v;
        return this.ubyte(v & 0xFF);
    };

    BinaryWriter.prototype.ushort = function (v) {
        v = Math.round(v) & 0xFFFF;
        return this.ubyte((v >> 8) & 0xFF).ubyte(v & 0xFF);
    };

    BinaryWriter.prototype.short = function (v) {
        return this.ushort(v);
    };

    /* Coordenada escalada: float -> pos*100 (ushort, clamp) */
    BinaryWriter.prototype.coord = function (v) {
        var c = Math.round(v * 100);
        if (c < 0) { c = 0; }
        if (c > 65535) { c = 65535; }
        return this.ushort(c);
    };

    BinaryWriter.prototype.boolean = function (v) {
        return this.ubyte(v ? 0x01 : 0x00);
    };

    BinaryWriter.prototype.string = function (s) {
        var bytes = RD2D.encodeUTF8('' + (s === null || typeof s === 'undefined' ? '' : s));
        this.ushort(bytes.length);
        var i, n = bytes.length;
        for (i = 0; i < n; i++) { this._bytes.push(bytes[i] & 0xFF); }
        return this;
    };

    BinaryWriter.prototype.byteArray = function (arr) {
        var i, n = arr.length;
        for (i = 0; i < n; i++) { this._bytes.push(arr[i] & 0xFF); }
        return this;
    };

    BinaryWriter.prototype.ushortArray = function (arr) {
        var i, n = arr.length;
        for (i = 0; i < n; i++) { this.ushort(arr[i]); }
        return this;
    };

    BinaryWriter.prototype.toBytes = function () {
        return this._bytes.slice(0);
    };

    /* Convierte a ArrayBuffer en navegadores que lo soporten, si no a array plano */
    BinaryWriter.prototype.toArrayBuffer = function () {
        if (typeof ArrayBuffer === 'function' && typeof Uint8Array === 'function') {
            return new Uint8Array(this._bytes).buffer;
        }
        return this.toBytes();
    };

    /* ---------------- UTF-8 (sin TextEncoder/TextDecoder, ES3) ---------------- */
    RD2D.encodeUTF8 = function (str) {
        var out = [], i, n = str.length, c, c2;
        for (i = 0; i < n; i++) {
            c = str.charCodeAt(i);
            if (c < 0x80) {
                out.push(c);
            } else if (c < 0x800) {
                out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
            } else {
                /* Pares sustitutos BMP -> 4 bytes */
                if (c >= 0xD800 && c <= 0xDBFF && i + 1 < n) {
                    c2 = str.charCodeAt(i + 1);
                    if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
                        var cp = ((c - 0xD800) << 10) + (c2 - 0xDC00) + 0x10000;
                        out.push(0xF0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3F),
                                 0x80 | ((cp >> 6) & 0x3F), 0x80 | (cp & 0x3F));
                        i++;
                        continue;
                    }
                }
                out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
            }
        }
        return out;
    };

    RD2D.decodeUTF8 = function (bytes) {
        var out = [], i = 0, n = bytes.length, c, c2, c3, c4, cp;
        while (i < n) {
            c = bytes[i++] & 0xFF;
            if (c < 0x80) {
                out.push(String.fromCharCode(c));
            } else if ((c & 0xE0) === 0xC0) {
                c2 = bytes[i++] & 0xFF;
                out.push(String.fromCharCode(((c & 0x1F) << 6) | (c2 & 0x3F)));
            } else if ((c & 0xF0) === 0xE0) {
                c2 = bytes[i++] & 0xFF; c3 = bytes[i++] & 0xFF;
                out.push(String.fromCharCode(((c & 0x0F) << 12) | ((c2 & 0x3F) << 6) | (c3 & 0x3F)));
            } else if ((c & 0xF8) === 0xF0) {
                c2 = bytes[i++] & 0xFF; c3 = bytes[i++] & 0xFF; c4 = bytes[i++] & 0xFF;
                cp = ((c & 0x07) << 18) | ((c2 & 0x3F) << 12) | ((c3 & 0x3F) << 6) | (c4 & 0x3F);
                cp -= 0x10000;
                out.push(String.fromCharCode(0xD800 + (cp >> 10), 0xDC00 + (cp & 0x3FF)));
            } else {
                out.push('\uFFFD');
            }
        }
        return out.join('');
    };

    RD2D.BinaryReader = BinaryReader;
    RD2D.BinaryWriter = BinaryWriter;

})(RD2D);
