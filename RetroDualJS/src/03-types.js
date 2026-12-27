/* ============================================================
 * 03-types.js — Tipos base: Point, Size, Rect, Color, AssetDef
 * ============================================================ */
(function (RD2D) {

    /* --------- Point --------- */
    function Point(x, y) { this.x = x || 0; this.y = y || 0; }
    Point.prototype.set = function (x, y) { this.x = x; this.y = y; return this; };
    Point.prototype.clone = function () { return new Point(this.x, this.y); };
    RD2D.Point = Point;

    /* --------- Size --------- */
    function Size(w, h) { this.w = w || 0; this.h = h || 0; }
    Size.prototype.set = function (w, h) { this.w = w; this.h = h; return this; };
    RD2D.Size = Size;

    /* --------- Rect --------- */
    function Rect(x, y, w, h) { this.x = x || 0; this.y = y || 0; this.w = w || 0; this.h = h || 0; }
    Rect.prototype.set = function (x, y, w, h) { this.x = x; this.y = y; this.w = w; this.h = h; return this; };
    Rect.prototype.contains = function (px, py) {
        return px >= this.x && px <= this.x + this.w && py >= this.y && py <= this.y + this.h;
    };
    Rect.prototype.intersects = function (r) {
        return RD2D.util.aabb(this.x, this.y, this.w, this.h, r.x, r.y, r.w, r.h);
    };
    RD2D.Rect = Rect;

    /* --------- Color --------- */
    function Color(r, g, b, a) {
        this.r = r || 0; this.g = g || 0; this.b = b || 0; this.a = (typeof a === 'number') ? a : 255;
    }
    Color.prototype.css = function () {
        function h2(n) { var s = (n & 255).toString(16); return s.length < 2 ? '0' + s : s; }
        return '#' + h2(this.r) + h2(this.g) + h2(this.b);
    };
    Color.prototype.rgba = function () {
        return 'rgba(' + (this.r & 255) + ',' + (this.g & 255) + ',' + (this.b & 255) + ',' + (this.a / 255) + ')';
    };
    Color.prototype.clone = function () { return new Color(this.r, this.g, this.b, this.a); };
    RD2D.Color = Color;

    /* --------- AssetDef (de AssetsDatapacket) ---------
     * { id: ushort, version: ubyte, type: AssetType }
     * ----------------------------------------------- */
    function AssetDef(id, version, type) {
        this.id = id;
        this.version = version;
        this.type = type;
    }
    AssetDef.prototype.key = function () { return this.type + ':' + this.id; };
    RD2D.AssetDef = AssetDef;

})(RD2D);
