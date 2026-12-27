/* ============================================================
 * 16-uiframe.js — UI modulares del protocolo (UIDatapacket)
 * ModalUI (confirmación), SimpleUI (botones), CustomUI
 * (texto/imagen/checks/inputs/botones). Render 100% DOM ES3.
 * Respuestas serializables con BinaryWriter para la red.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function UIFrame(engine) {
        this.engine = engine;
        this.el = null;
        this.current = null;   /* { type, data } */
        this._cb = null;
    }

    UIFrame.prototype.isOpen = function () { return !!this.current; };

    /* Muestra una UI del protocolo. ui = {type, data}; cb(respuesta) */
    UIFrame.prototype.show = function (ui, cb) {
        /* Cerrar la UI anterior SIN tocar current (recién asignado) */
        if (this.el && this.el.parentNode) { this.el.parentNode.removeChild(this.el); }
        this.el = null;
        this.current = ui;
        this._cb = cb || null;
        this._render();
        return this;
    };

    UIFrame.prototype.close = function (sendClose) {
        if (!this.current) { return; }
        this.current = null;
        if (this.el && this.el.parentNode) { this.el.parentNode.removeChild(this.el); }
        this.el = null;
        if (sendClose && this._cb) { this._cb(null); }
        this._cb = null;
    };

    UIFrame.prototype._render = function () {
        var self = this;
        var ui = self.current;
        if (!ui) { return; }

        var panel = document.createElement('div');
        panel.className = 'rd2d-panel';
        panel.style.width = '280px';
        var html = '', i;

        if (ui.type === C.UI_TYPE.MODAL) {
            var d = ui.data;
            html = '<div style="font-size:16px;margin-bottom:8px">' + U.escapeHTML(d.title) + '</div>' +
                   '<div style="margin-bottom:12px">' + U.escapeHTML(d.content) + '</div>' +
                   '<div style="text-align:center">' +
                   '<span class="rd2d-btn rd2d-modal-no">' + U.escapeHTML(d.negative) + '</span> ' +
                   '<span class="rd2d-btn rd2d-modal-yes">' + U.escapeHTML(d.positive) + '</span></div>';
        } else if (ui.type === C.UI_TYPE.SIMPLE) {
            var s = ui.data;
            html = '<div style="font-size:16px;margin-bottom:8px">' + U.escapeHTML(s.title) + '</div>' +
                   '<div style="margin-bottom:12px">' + U.escapeHTML(s.content) + '</div>';
            for (i = 0; i < s.buttons.length; i++) {
                html += '<div style="margin:4px 0"><span class="rd2d-btn rd2d-simple-btn" data-i="' + i + '">' +
                        U.escapeHTML(s.buttons[i]) + '</span></div>';
            }
        } else if (ui.type === C.UI_TYPE.CUSTOM) {
            var cu = ui.data;
            html = '<div style="font-size:16px;margin-bottom:8px">' + U.escapeHTML(cu.title) + '</div>';
            var el, k;
            self._inputs = {};
            self._checks = {};
            for (i = 0; i < cu.elements.length; i++) {
                el = cu.elements[i];
                if (el.type === C.UI_ELEMENT.TEXT) {
                    html += '<div style="margin:6px 0">' + U.escapeHTML(el.text) + '</div>';
                } else if (el.type === C.UI_ELEMENT.IMAGE) {
                    html += '<div style="margin:6px 0"><img class="rd2d-ui-img" data-asset="' + el.assetId + '" alt=""></div>';
                } else if (el.type === C.UI_ELEMENT.BUTTON) {
                    html += '<div style="margin:4px 0"><span class="rd2d-btn rd2d-custom-btn" data-i="' + i + '">' +
                            U.escapeHTML(el.text) + '</span></div>';
                } else if (el.type === C.UI_ELEMENT.CHECK) {
                    html += '<div style="margin:6px 0">';
                    for (k = 0; k < el.options.length; k++) {
                        html += '<label style="display:block"><input type="' + (el.single ? 'radio' : 'checkbox') +
                                '" class="rd2d-check" data-el="' + i + '" data-k="' + k + '"> ' +
                                U.escapeHTML(el.options[k]) + '</label>';
                    }
                    html += '</div>';
                } else if (el.type === C.UI_ELEMENT.INPUT) {
                    html += '<div style="margin:6px 0"><div>' + U.escapeHTML(el.text) + '</div>' +
                            '<input type="text" class="rd2d-ui-input" data-el="' + i + '" placeholder="' +
                            U.escapeHTML(el.placeholder) + '" value="' + U.escapeHTML(el.def) + '"></div>';
                }
            }
            html += '<div style="margin-top:10px;text-align:center"><span class="rd2d-btn rd2d-custom-send">Enviar</span></div>';
        }

        panel.innerHTML = html;
        self.engine.container.appendChild(panel);
        self.el = panel;

        /* --- Bindings --- */
        function q(cls) {
            var all = panel.getElementsByTagName('span'), out = [], i;
            for (i = 0; i < all.length; i++) {
                if (all[i].className.indexOf(cls) >= 0) { out.push(all[i]); }
            }
            return out;
        }

        if (ui.type === C.UI_TYPE.MODAL) {
            RD2D.onEvent(q('rd2d-modal-yes')[0], 'click', function () {
                self._respond({ type: C.UI_RESPONSE.MODAL, positive: true });
            });
            RD2D.onEvent(q('rd2d-modal-no')[0], 'click', function () {
                self._respond({ type: C.UI_RESPONSE.MODAL, positive: false });
            });
        } else if (ui.type === C.UI_TYPE.SIMPLE) {
            var btns = q('rd2d-simple-btn'), j;
            for (j = 0; j < btns.length; j++) {
                (function (b) {
                    RD2D.onEvent(b, 'click', function () {
                        self._respond({ type: C.UI_RESPONSE.SIMPLE, button: b.innerHTML });
                    });
                })(btns[j]);
            }
        } else if (ui.type === C.UI_TYPE.CUSTOM) {
            var cbs = q('rd2d-custom-btn'), m;
            for (m = 0; m < cbs.length; m++) {
                (function (b) {
                    RD2D.onEvent(b, 'click', function () {
                        self._collectAndRespond(b.innerHTML);
                    });
                })(cbs[m]);
            }
            RD2D.onEvent(q('rd2d-custom-send')[0], 'click', function () {
                self._collectAndRespond('Enviar');
            });
            /* Imágenes de assets tipo bloque */
            var imgs = panel.getElementsByTagName('img'), n;
            for (n = 0; n < imgs.length; n++) {
                if (imgs[n].className.indexOf('rd2d-ui-img') >= 0) {
                    (function (img) {
                        var assetId = parseInt(img.getAttribute('data-asset'), 10);
                        var tex = self.engine.textures.get(C.ASSET_TYPE.BLOCK + ':' + assetId);
                        if (tex && tex.ready && tex.img) { img.src = tex.img.src; img.style.width = '32px'; img.style.height = '32px'; }
                        else if (tex) { self.engine.textures.request(C.ASSET_TYPE.BLOCK, assetId); }
                    })(imgs[n]);
                }
            }
        }
    };

    UIFrame.prototype._respond = function (resp) {
        var cb = this._cb;
        this.close();
        if (cb) { cb(resp); }
        this.engine.emit('uiResponse', resp);
    };

    UIFrame.prototype._collectAndRespond = function (pressed) {
        var ui = this.current, C2 = C;
        var checks = [], inputs = [], i;
        if (ui && ui.type === C2.UI_TYPE.CUSTOM) {
            var el;
            for (i = 0; i < ui.data.elements.length; i++) {
                el = ui.data.elements[i];
                if (el.type === C2.UI_ELEMENT.INPUT) {
                    var inp = this.el.getElementsByTagName('input'), j, found = null;
                    for (j = 0; j < inp.length; j++) {
                        if (inp[j].className.indexOf('rd2d-ui-input') >= 0 &&
                            parseInt(inp[j].getAttribute('data-el'), 10) === i) { found = inp[j]; break; }
                    }
                    if (found) { inputs.push({ text: el.text, value: found.value }); }
                } else if (el.type === C2.UI_ELEMENT.CHECK) {
                    var boxes = this.el.getElementsByTagName('input'), k, sel = [];
                    for (k = 0; k < boxes.length; k++) {
                        if (boxes[k].className.indexOf('rd2d-check') >= 0 &&
                            parseInt(boxes[k].getAttribute('data-el'), 10) === i && boxes[k].checked) {
                            sel.push(el.options[parseInt(boxes[k].getAttribute('data-k'), 10)]);
                        }
                    }
                    if (sel.length > 0) { checks.push({ options: sel }); }
                }
            }
        }
        this._respond({
            type: C.UI_RESPONSE.CUSTOM,
            checks: checks,
            inputs: inputs,
            button: pressed || 'Enviar'
        });
    };

    RD2D.UIFrame = UIFrame;

})(RD2D);
