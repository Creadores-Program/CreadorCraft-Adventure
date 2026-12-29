/* 02-buf.js — CCABuf: lector/escritor binario Big-Endian alineado con
 * ByteBuf de CreadorCraft-Adventure-ProtocolLib (TypeScript).
 *
 * - Escrituras: byte/ubyte, short/ushort, int/uint, float, double, boolean,
 *   string (ushort de longitud + bytes UTF-8) y arrays de bytes/ushorts.
 * - Almacenamiento interno: Array de números 0..255 (ES3 puro).
 * - UTF-8 codificado/decodificado a mano: SIN TextEncoder/TextDecoder.
 */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    function hasTypedArrays() {
        return typeof window.Uint8Array === 'function' && typeof window.ArrayBuffer !== 'undefined';
    }

    /* ---------- UTF-8 manual ---------- */
    function utf8Encode(str) {
        var out = [], i, c, c2, c3, len = str.length;
        for (i = 0; i < len; i++) {
            c = str.charCodeAt(i);
            if (c < 0x80) {
                out.push(c);
            } else if (c < 0x800) {
                out.push(0xC0 | (c >> 6), 0x80 | (c & 0x3F));
            } else if (c >= 0xD800 && c <= 0xDBFF && i + 1 < len) {
                /* par sustituto UTF-16 -> punto de código completo */
                c2 = str.charCodeAt(i + 1);
                if (c2 >= 0xDC00 && c2 <= 0xDFFF) {
                    c3 = 0x10000 + ((c - 0xD800) << 10) + (c2 - 0xDC00);
                    out.push(
                        0xF0 | (c3 >> 18),
                        0x80 | ((c3 >> 12) & 0x3F),
                        0x80 | ((c3 >> 6) & 0x3F),
                        0x80 | (c3 & 0x3F)
                    );
                    i++;
                } else {
                    out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
                }
            } else {
                out.push(0xE0 | (c >> 12), 0x80 | ((c >> 6) & 0x3F), 0x80 | (c & 0x3F));
            }
        }
        return out;
    }

    function utf8Decode(bytes, from, to) {
        var out = [], i = from, c, c2, c3, c4;
        while (i < to) {
            c = bytes[i];
            if (c < 0x80) {
                out.push(String.fromCharCode(c));
                i++;
            } else if ((c & 0xE0) === 0xC0) {
                c2 = (i + 1 < to) ? bytes[i + 1] : 0;
                out.push(String.fromCharCode(((c & 0x1F) << 6) | (c2 & 0x3F)));
                i += 2;
            } else if ((c & 0xF0) === 0xE0) {
                c2 = (i + 1 < to) ? bytes[i + 1] : 0;
                c3 = (i + 2 < to) ? bytes[i + 2] : 0;
                out.push(String.fromCharCode(((c & 0x0F) << 12) | ((c2 & 0x3F) << 6) | (c3 & 0x3F)));
                i += 3;
            } else {
                c2 = (i + 1 < to) ? bytes[i + 1] : 0;
                c3 = (i + 2 < to) ? bytes[i + 2] : 0;
                c4 = (i + 3 < to) ? bytes[i + 3] : 0;
                out.push(String.fromCharCode((((c & 0x07) << 18) | ((c2 & 0x3F) << 12) | ((c3 & 0x3F) << 6) | (c4 & 0x3F))));
                i += 4;
            }
        }
        return out.join('');
    }

    /* ---------- Conversión de tipos de entrada ---------- */
    /** Convierte Array | ArrayBuffer | Uint8Array a Array de números. */
    function toByteArray(data) {
        var i, len, out, view;
        if (!data) { return []; }
        if (typeof data === 'string') { return utf8Encode(data); }
        if (data instanceof Array || (typeof data === 'object' && typeof data.length === 'number' && !(data.buffer))) {
            out = [];
            for (i = 0, len = data.length; i < len; i++) { out.push(data[i] & 0xFF); }
            return out;
        }
        if (typeof window.Uint8Array === 'function' && data instanceof window.Uint8Array) {
            out = [];
            for (i = 0, len = data.length; i < len; i++) { out.push(data[i] & 0xFF); }
            return out;
        }
        if (typeof window.ArrayBuffer !== 'undefined' && data instanceof window.ArrayBuffer && typeof window.Uint8Array === 'function') {
            view = new window.Uint8Array(data);
            out = [];
            for (i = 0, len = view.length; i < len; i++) { out.push(view[i] & 0xFF); }
            return out;
        }
        return [];
    }

    /** Convierte un Array de bytes a ArrayBuffer (o null si no existen typed arrays). */
    function toArrayBuffer(bytes) {
        var i, len, view;
        if (!hasTypedArrays()) { return null; }
        view = new window.Uint8Array(bytes.length);
        for (i = 0, len = bytes.length; i < len; i++) { view[i] = bytes[i] & 0xFF; }
        return view.buffer;
    }

    /* ---------- CCABuf ---------- */
    function CCABuf(dataOrCapacity) {
        this.bytes = [];
        this.offset = 0;
        if (dataOrCapacity !== undefined && dataOrCapacity !== null) {
            if (typeof dataOrCapacity === 'number') {
                /* capacidad inicial: solo reservamos posiciones si es grande */
            } else {
                this.bytes = toByteArray(dataOrCapacity);
            }
        }
    }

    CCABuf.hasTypedArrays = hasTypedArrays;
    CCABuf.toByteArray = toByteArray;
    CCABuf.toArrayBuffer = toArrayBuffer;
    CCABuf.utf8Encode = utf8Encode;
    CCABuf.utf8Decode = utf8Decode;

    CCABuf.prototype.readableBytes = function () {
        return this.bytes.length - this.offset;
    };
    CCABuf.prototype.getOffset = function () { return this.offset; };
    CCABuf.prototype.setOffset = function (o) { this.offset = o; };
    CCABuf.prototype.getArray = function () { return this.bytes; };

    /* ---- Escritura (aplica en el offset actual; append puro) ---- */
    CCABuf.prototype.writeByte = function (v) {
        this.bytes.push(v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeUnsignedByte = function (v) {
        this.bytes.push(v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeShort = function (v) {
        v = v << 0; /* coerce a int32 */
        this.bytes.push((v >> 8) & 0xFF, v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeUnsignedShort = function (v) {
        v = v >>> 0;
        this.bytes.push((v >> 8) & 0xFF, v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeInt = function (v) {
        v = v << 0;
        this.bytes.push((v >> 24) & 0xFF, (v >> 16) & 0xFF, (v >> 8) & 0xFF, v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeUnsignedInt = function (v) {
        v = v >>> 0;
        this.bytes.push((v >>> 24) & 0xFF, (v >>> 16) & 0xFF, (v >>> 8) & 0xFF, v & 0xFF);
        return this;
    };
    CCABuf.prototype.writeFloat = function (v) {
        return this.writeDouble(v === v ? v : 0);
    };
    CCABuf.prototype.writeDouble = function (v) {
        /* IEEE754 little-endian a mano (los bytes se escriben en un buffer
         * temporal DataView y se reordenan a Big-Endian). */
        if (typeof window.DataView === 'function' && typeof window.ArrayBuffer !== 'undefined') {
            var ab = new window.ArrayBuffer(8);
            var dv = new window.DataView(ab);
            dv.setFloat64(0, v === v ? v : 0, false); /* false = big-endian */
            var view = new window.Uint8Array(ab), i;
            for (i = 0; i < 8; i++) { this.bytes.push(view[i]); }
        } else {
            /* Respaldo ES3: solo enteros (suficiente para este protocolo,
             * que no usa float/double en el wire actual). */
            var iv = Math.round(v === v ? v : 0);
            iv = iv < 0 ? iv : iv;
            var hi = Math.floor(iv / 0x100000000);
            var lo = iv - hi * 0x100000000;
            this.writeUnsignedInt(hi);
            this.writeUnsignedInt(lo);
        }
        return this;
    };
    CCABuf.prototype.writeBoolean = function (v) {
        this.bytes.push(v ? 1 : 0);
        return this;
    };
    CCABuf.prototype.writeString = function (str) {
        str = String(str === undefined || str === null ? '' : str);
        var enc = utf8Encode(str);
        this.writeUnsignedShort(enc.length);
        var i, len = enc.length;
        for (i = 0; i < len; i++) { this.bytes.push(enc[i]); }
        return this;
    };
    CCABuf.prototype.writeBytes = function (src) {
        var arr = toByteArray(src), i, len = arr.length;
        for (i = 0; i < len; i++) { this.bytes.push(arr[i] & 0xFF); }
        return this;
    };
    CCABuf.prototype.writeUnsignedShorts = function (src) {
        var i, len = src.length;
        for (i = 0; i < len; i++) { this.writeUnsignedShort(src[i]); }
        return this;
    };

    /* ---- Lectura ---- */
    CCABuf.prototype._need = function (n, who) {
        if (this.offset + n > this.bytes.length) {
            throw new Error('CCABuf: no hay bytes suficientes para leer ' + who + ' (offset=' + this.offset + ')');
        }
    };
    CCABuf.prototype.readByte = function () {
        this._need(1, 'byte');
        return (this.bytes[this.offset++] << 24) >> 24;
    };
    CCABuf.prototype.readUnsignedByte = function () {
        this._need(1, 'ubyte');
        return this.bytes[this.offset++] & 0xFF;
    };
    CCABuf.prototype.readShort = function () {
        this._need(2, 'short');
        var v = (this.bytes[this.offset] << 8) | this.bytes[this.offset + 1];
        this.offset += 2;
        return (v << 16) >> 16;
    };
    CCABuf.prototype.readUnsignedShort = function () {
        this._need(2, 'ushort');
        var v = (this.bytes[this.offset] << 8) | this.bytes[this.offset + 1];
        this.offset += 2;
        return v & 0xFFFF;
    };
    CCABuf.prototype.readInt = function () {
        this._need(4, 'int');
        var v = (this.bytes[this.offset] << 24) | (this.bytes[this.offset + 1] << 16) |
                (this.bytes[this.offset + 2] << 8) | this.bytes[this.offset + 3];
        this.offset += 4;
        return v << 0;
    };
    CCABuf.prototype.readUnsignedInt = function () {
        this._need(4, 'uint');
        var v = ((this.bytes[this.offset] << 24) | (this.bytes[this.offset + 1] << 16) |
                (this.bytes[this.offset + 2] << 8) | this.bytes[this.offset + 3]) >>> 0;
        this.offset += 4;
        return v;
    };
    CCABuf.prototype.readBoolean = function () {
        this._need(1, 'boolean');
        return this.bytes[this.offset++] !== 0;
    };
    CCABuf.prototype.readBytes = function (n) {
        this._need(n, 'byte[' + n + ']');
        var out = this.bytes.slice(this.offset, this.offset + n);
        this.offset += n;
        return out;
    };
    CCABuf.prototype.readUnsignedShorts = function (n) {
        var out = [], i;
        this._need(n * 2, 'ushort[' + n + ']');
        for (i = 0; i < n; i++) { out.push(this.readUnsignedShort()); }
        return out;
    };
    CCABuf.prototype.readString = function () {
        var len = this.readUnsignedShort();
        if (len === 0) { return ''; }
        this._need(len, 'string');
        var s = utf8Decode(this.bytes, this.offset, this.offset + len);
        this.offset += len;
        return s;
    };

    CCAW.CCABuf = CCABuf;
})(this);
