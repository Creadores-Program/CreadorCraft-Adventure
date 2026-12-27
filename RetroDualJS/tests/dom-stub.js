/* ============================================================
 * tests/dom-stub.js — DOM mínimo ES3 para Node (entorno de tests)
 * Stub de document/window/Image/canvas/Audio/XMLHttpRequest para
 * poder ejecutar la suite sin navegador real.
 * ES3 puro para ejecutarse también en JS shells antiguos.
 * ============================================================ */
function RD2D_TestDOM() {
    var self = this;

    function StubElement(tag) {
        this.tagName = (tag || 'div').toUpperCase();
        this.children = [];
        this.style = {};
        this.attributes = {};
        this.className = '';
        this._innerHTML = '';
        this._listeners = {};
        this.parentNode = null;
        this.width = 300;
        this.height = 200;
        this.clientX = 0;
        this.clientY = 0;
    }
    /* innerHTML con parseo mínimo: crea hijos con id y tags conocidos
     * (el HUD usa getElementById + getElementsByTagName tras asignar HTML).
     * Soporta un nivel de anidamiento (ej. <span><img></span>). */
    StubElement.prototype._syncFromHTML = function () {
        var html = this._innerHTML;
        if (!html) { return; }
        var tagRe = /<(\/?)(span|div|input|img|label)(\s[^>]*)?>/g, m;
        var self2 = this;
        var stack = [self2];
        while ((m = tagRe.exec(html)) !== null) {
            var closing = m[1] === '/', tag = m[2], attrs = m[3] || '';
            if (closing) {
                if (stack.length > 1) { stack.pop(); }
                continue;
            }
            var child = new StubElement(tag);
            child.ownerDocument = self2.ownerDocument || self.document;
            var idM = attrs.match(/id="([^"]+)"/);
            if (idM) {
                child.id = idM[1];
                child.setAttribute('id', idM[1]);
            }
            var clsM = attrs.match(/class="([^"]*)"/);
            if (clsM) { child.className = clsM[1]; }
            var idxM = attrs.match(/data-idx="([^"]+)"/);
            if (idxM) { child.setAttribute('data-idx', idxM[1]); }
            var assetM = attrs.match(/data-asset="([^"]+)"/);
            if (assetM) { child.setAttribute('data-asset', assetM[1]); }
            var typeM = attrs.match(/type="([^"]+)"/);
            if (typeM) { child.setAttribute('type', typeM[1]); }
            var phM = attrs.match(/placeholder="([^"]+)"/);
            if (phM) { child.placeholder = phM[1]; }
            stack[stack.length - 1].children.push(child);
            child.parentNode = stack[stack.length - 1];
            if (tag !== 'img' && tag !== 'input') { stack.push(child); }
        }
    };
    /* innerHTML como propiedad con setter que registra ids (necesario para
     * que el HUD del motor funcione sobre el stub igual que en navegador) */
    if (typeof Object.defineProperty === 'function' && Object.defineProperty) {
        try {
            Object.defineProperty(StubElement.prototype, 'innerHTML', {
                get: function () { return this._innerHTML; },
                set: function (v) {
                    this._innerHTML = v || '';
                    this.children = [];
                    this._syncFromHTML();
                },
                configurable: true
            });
        } catch (e) { /* fallback: propiedad normal */ }
    }
    StubElement.prototype.appendChild = function (c) {
        c.parentNode = this;
        c.ownerDocument = this.ownerDocument || self.document;
        this.children.push(c);
        /* Los hijos con id se registran para getElementById */
        if (c.id && c.ownerDocument) { c.ownerDocument._elements[c.id] = c; }
        return c;
    };
    StubElement.prototype.removeChild = function (c) {
        var i = this.children.indexOf(c);
        if (i >= 0) { this.children.splice(i, 1); }
        c.parentNode = null;
        return c;
    };
    StubElement.prototype.setAttribute = function (k, v) { this.attributes[k] = v; if (k === 'id') { this.id = v; if (this.ownerDocument) { this.ownerDocument._elements[v] = this; } } };
    StubElement.prototype.getAttribute = function (k) {
        return this.attributes.hasOwnProperty(k) ? this.attributes[k] : '';
    };
    StubElement.prototype.removeAttribute = function (k) { delete this.attributes[k]; };
    StubElement.prototype.addEventListener = function (t, fn) {
        if (!this._listeners[t]) { this._listeners[t] = []; }
        this._listeners[t].push(fn);
    };
    StubElement.prototype.removeEventListener = function (t, fn) {
        var a = this._listeners[t], i;
        if (!a) { return; }
        for (i = a.length - 1; i >= 0; i--) { if (a[i] === fn) { a.splice(i, 1); } }
    };
    StubElement.prototype.attachEvent = function (t, fn) { this.addEventListener(t.replace(/^on/, ''), fn); };
    StubElement.prototype.detachEvent = function (t, fn) { this.removeEventListener(t.replace(/^on/, ''), fn); };
    StubElement.prototype.getElementsByTagName = function (tag) {
        var out = [], i, ch;
        function walk(el) {
            var j;
            for (j = 0; j < el.children.length; j++) {
                ch = el.children[j];
                if (ch.tagName === tag.toUpperCase()) { out.push(ch); }
                if (ch.children && ch.children.length > 0) { walk(ch); }
            }
        }
        walk(this);
        return out;
    };
    StubElement.prototype.getElementById = function (id) {
        var found = null, i;
        for (i = 0; i < this.children.length; i++) {
            if (this.children[i].id === id) { return this.children[i]; }
            found = this.children[i].getElementById ? this.children[i].getElementById(id) : null;
            if (found) { return found; }
        }
        return null;
    };
    StubElement.prototype.fire = function (type, ev) {
        var a = this._listeners[type], i;
        if (!a) { return; }
        ev = ev || {};
        ev.type = type;
        if (!ev.target) { ev.target = this; }
        if (!ev.preventDefault) { ev.preventDefault = function () {}; }
        if (!ev.stopPropagation) { ev.stopPropagation = function () {}; }
        for (i = 0; i < a.length; i++) { a[i](ev); }
    };
    StubElement.prototype.focus = function () { this.focused = true; };
    StubElement.prototype.getContext = function (kind) {
        if (kind === '2d') {
            if (!this._ctx) { this._ctx = new StubContext(this); }
            return this._ctx;
        }
        return null;
    };
    StubElement.prototype.getBoundingClientRect = function () {
        return { left: 0, top: 0, width: this.width, height: this.height };
    };

    /* --- Contexto 2D que registra operaciones (para asserts de render) --- */
    function StubContext(canvas) {
        this.canvas = canvas;
        this.fillStyle = '';
        this.font = '';
        this.textAlign = '';
        this.strokeStyle = '';
        this.lineWidth = 1;
        this.ops = [];       /* registro de operaciones */
        this._imageData = null;
        /* Prefijos vendor de imageSmoothingEnabled (registro para asserts) */
        this.imageSmoothingEnabled = true;
        this.webkitImageSmoothingEnabled = true;
        this.mozImageSmoothingEnabled = true;
        this.msImageSmoothingEnabled = true;
        this.oImageSmoothingEnabled = true;
    }
    StubContext.prototype._op = function (name, args) {
        this.ops.push({ op: name, args: args });
        if (this.ops.length > 4000) { this.ops.shift(); }
    };
    StubContext.prototype.fillRect = function (x, y, w, h) { this._op('fillRect', [x, y, w, h]); };
    StubContext.prototype.clearRect = function (x, y, w, h) { this._op('clearRect', [x, y, w, h]); };
    StubContext.prototype.drawImage = function (img, a, b, c, d, e, f, g, h) {
        this._op('drawImage', [img && img.src ? img.src : 'img', a, b, c, d, e, f, g, h]);
        /* Copiar píxeles de la imagen stub (para getImageData de analyzeImage) */
        var src = null;
        if (img && img._stubCanvas && img._stubCanvas._ctx && img._stubCanvas._ctx._imageData) {
            src = img._stubCanvas._ctx._imageData;
        } else if (img && img._quadCanvas && img._quadCanvas._ctx && img._quadCanvas._ctx._imageData) {
            src = img._quadCanvas._ctx._imageData;
        } else if (img && img.getContext) {
            /* La fuente es un canvas stub: usar sus propios píxeles */
            var sctx = img.getContext('2d');
            if (sctx && sctx._imageData) { src = sctx._imageData; }
        }
        if (src) {
            /* Caso 9 args: drawImage(img, sx,sy,sw,sh, dx,dy,dw,dh) -> recortar */
            if (arguments.length === 9) {
                var sx = a, sy = b, sw = c, sh = d;
                var W = src.width, out = [], x, y, row;
                if (sw === W && sh === src.height) {
                    this._imageData = src; /* copia completa */
                    return;
                }
                for (y = sy; y < sy + sh && y < src.height; y++) {
                    row = y * W * 4;
                    for (x = sx; x < sx + sw && x < W; x++) {
                        out.push(src.data[row + x * 4], src.data[row + x * 4 + 1],
                                 src.data[row + x * 4 + 2], src.data[row + x * 4 + 3]);
                    }
                }
                this._imageData = { width: sw, height: sh, data: out };
            } else {
                this._imageData = src;
            }
        }
    };
    StubContext.prototype.fillText = function (t, x, y) { this._op('fillText', [t, x, y]); };
    StubContext.prototype.save = function () { this._op('save', []); };
    StubContext.prototype.restore = function () { this._op('restore', []); };
    StubContext.prototype.translate = function (x, y) { this._op('translate', [x, y]); };
    StubContext.prototype.scale = function (x, y) { this._op('scale', [x, y]); };
    StubContext.prototype.beginPath = function () { this._op('beginPath', []); };
    StubContext.prototype.moveTo = function (x, y) { this._op('moveTo', [x, y]); };
    StubContext.prototype.lineTo = function (x, y) { this._op('lineTo', [x, y]); };
    StubContext.prototype.stroke = function () { this._op('stroke', []); };
    StubContext.prototype.createLinearGradient = function (x1, y1, x2, y2) {
        this._op('createLinearGradient', [x1, y1, x2, y2]);
        return { addColorStop: function () {} };
    };

    /* --- getImageData sintético controlable para tests de RGBA --- */
    StubContext.prototype.setImageData = function (w, h, pixels) {
        /* pixels: array de RGBA plano */
        this._imageData = { width: w, height: h, data: pixels };
    };
    StubContext.prototype.getImageData = function (x, y, w, h) {
        this._op('getImageData', [x, y, w, h]);
        if (this._imageData) { return this._imageData; }
        return { width: w, height: h, data: [] };
    };

    /* --- Image: el test controla el momento de carga --- */
    function StubImage() {
        this.width = 0; this.height = 0; this.src = '';
        this.onload = null; this.onerror = null;
    }
    StubImage.prototype._load = function (w, h, pixels) {
        this.width = w; this.height = h;
        /* Registra los píxeles para analyzeImage vía canvas stub asociado */
        var cv = self.document.createElement('canvas');
        cv.width = w; cv.height = h;
        cv.getContext('2d').setImageData(w, h, pixels || []);
        this._stubCanvas = cv;
        var img = this;
        if (img.onload) { img.onload(); }
    };
    StubImage.prototype._fail = function () {
        if (this.onerror) { this.onerror(); }
    };

    /* --- document / window --- */
    self.document = {
        _elements: {},
        createElement: function (tag) {
            var el = new StubElement(tag);
            el.ownerDocument = self.document;
            return el;
        },
        createElementNS: function (ns, tag) { return new StubElement(tag); },
        createTextNode: function (t) { var e = new StubElement('#text'); e.innerHTML = t; return e; },
        getElementById: function (id) {
            if (!self.document._elements[id]) {
                /* Buscar en innerHTML pendientes de hijos ya creados y,
                   si no existe, crear un elemento con ese id (los ids del
                   HUD se registran al asignarse innerHTML) */
                var found = null, k, els = self.document._elements;
                for (k in els) {
                    if (els.hasOwnProperty(k) && els[k]._innerHTML && els[k]._innerHTML.indexOf('id="' + id + '"') >= 0) {
                        found = els[k];
                        break;
                    }
                }
                if (found) {
                    found._syncFromHTML();
                    return self.document._elements[id] || (self.document._elements[id] = found);
                }
                var el = new StubElement('div');
                el.id = id;
                el.ownerDocument = self.document;
                self.document._elements[id] = el;
            }
            return self.document._elements[id];
        },
        getElementsByTagName: function (tag) {
            var out = [], k, els = self.document._elements;
            for (k in els) {
                if (els.hasOwnProperty(k) && els[k].tagName === tag.toUpperCase()) { out.push(els[k]); }
            }
            /* head/body implícitos */
            if (tag === 'head' || tag === 'body') { out.push(self.document[tag] || (self.document[tag] = new StubElement(tag))); }
            return out;
        },
        addEventListener: function (t, fn) {
            if (!this._docListeners) { this._docListeners = {}; }
            if (!this._docListeners[t]) { this._docListeners[t] = []; }
            this._docListeners[t].push(fn);
        },
        removeEventListener: function (t, fn) {
            var a = this._docListeners && this._docListeners[t], i;
            if (!a) { return; }
            for (i = a.length - 1; i >= 0; i--) { if (a[i] === fn) { a.splice(i, 1); } }
        },
        attachEvent: function (t, fn) { this.addEventListener(t.replace(/^on/, ''), fn); },
        detachEvent: function (t, fn) { this.removeEventListener(t.replace(/^on/, ''), fn); },
        head: null,
        body: null
    };
    self.document.head = new StubElement('head');
    self.document.body = new StubElement('body');
    /* documentElement con style para detectar prefijos vendor (cssTransform) */
    self.document.documentElement = new StubElement('html');
    self.document.documentElement.style.transform = '';

    self.window = {
        Image: StubImage,
        setTimeout: setTimeout,
        clearTimeout: clearTimeout,
        addEventListener: function () {},
        removeEventListener: function () {},
        navigator: { language: 'es' }
    };
    self.Image = StubImage;
    self.navigator = self.window.navigator;

    self.StubElement = StubElement;
    self.StubContext = StubContext;
    self.StubImage = StubImage;

    /* Registra el contenedor del juego con tamaño conocido */
    self.createContainer = function (id, w, h) {
        var el = new StubElement('div');
        el.id = id;
        el.width = w || 800;
        el.height = h || 500;
        el.clientWidth = w || 800;
        el.clientHeight = h || 500;
        self.document._elements[id] = el;
        return el;
    };
}

module.exports = RD2D_TestDOM;
if (typeof exports === 'undefined') { this.RD2D_TestDOM = RD2D_TestDOM; }
