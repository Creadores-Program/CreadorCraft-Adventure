/* ============================================================
 * 06-audio.js — Audio 3D posicional con degradación elegante
 * Cadena: Web Audio (PannerNode | StereoPanner | GainNode)
 *         -> <audio> con volumen/estéreo no soportado -> silencio
 * La atenuación y paneo respetan la distancia X mínima por
 * wrap-around del mundo.
 * ============================================================ */
(function (RD2D) {

    var U = RD2D.util;
    var C = RD2D.config;

    function AudioSystem() {
        this.ctx = null;             /* AudioContext */
        this.master = null;          /* GainNode maestro */
        this.mode = 'none';          /* webaudio | htmlaudio | none */
        this._sounds = {};           /* id -> { url, buffer: ArrayBuffer|null, el: audio|null } */
        this._playing = {};          /* id -> instancia activa */
        this._idSeed = 1;
        this.baseUrl = '';
        this.enabled = true;
        this._unlockBound = false;
    }

    /* --- Inicialización perezosa (requiere gesto del usuario en móviles) --- */
    AudioSystem.prototype._init = function () {
        if (this.ctx || !this.enabled) { return; }
        var AC = window.AudioContext || window.webkitAudioContext ||
                 window.mozAudioContext || window.oAudioContext ||
                 window.msAudioContext;
        if (AC) {
            try {
                this.ctx = new AC();
                this.master = this.ctx.createGain();
                this.master.gain.value = 1;
                this.master.connect(this.ctx.destination);
                this.mode = 'webaudio';
            } catch (ex) {
                this.ctx = null;
                this.mode = typeof Audio !== 'undefined' || typeof document.createElement('audio').canPlayType === 'function' ? 'htmlaudio' : 'none';
            }
        } else {
            this.mode = 'none';
            /* <audio> básico como fallback aceptable */
            if (typeof Audio !== 'undefined') { this.mode = 'htmlaudio'; }
        }
    };

    /* Desbloqueo en primer gesto (iOS/Android requieren interacción) */
    AudioSystem.prototype.unlock = function () {
        var self = this;
        self._init();
        if (self.mode === 'webaudio' && self.ctx && self.ctx.state === 'suspended' && self.ctx.resume) {
            try { self.ctx.resume(); } catch (ex) {}
        }
        self._unlockBound = true;
    };

    AudioSystem.prototype.setVolume = function (v) {
        if (this.master) { this.master.gain.value = U.clamp(v, 0, 1); }
        this._htmlVolume = U.clamp(v, 0, 1);
        return this;
    };

    /* --- Registro de assets de audio (AssetsDatapacket) --- */
    AudioSystem.prototype.registerSound = function (id, url) {
        if (!this._sounds[id]) {
            this._sounds[id] = { url: url, buffer: null, decoded: false, el: null };
        } else {
            this._sounds[id].url = url;
        }
        return this;
    };

    /* Decodificación asíncrona del buffer (Web Audio) */
    AudioSystem.prototype._decode = function (snd, cb) {
        var self = this;
        if (self.mode !== 'webaudio') { if (cb) { cb(false); } return; }
        if (snd.decoded && snd.buffer) { if (cb) { cb(true); } return; }
        if (snd.decoding) { return; }
        snd.decoding = true;
        /* Descarga con XHR (no fetch: ES3) */
        var xhr = new XMLHttpRequest();
        xhr.open('GET', snd.url, true);
        xhr.responseType = 'arraybuffer';
        xhr.onreadystatechange = function () {
            if (xhr.readyState === 4) {
                snd.decoding = false;
                if (xhr.status >= 200 && xhr.status < 300 && xhr.response) {
                    try {
                        self.ctx.decodeAudioData(xhr.response, function (buf) {
                            snd.buffer = buf;
                            snd.decoded = true;
                            if (cb) { cb(true); }
                        }, function () { if (cb) { cb(false); } });
                    } catch (ex) { if (cb) { cb(false); } }
                } else { if (cb) { cb(false); } }
            }
        };
        try { xhr.send(); } catch (ex) { if (cb) { cb(false); } }
    };

    /* --- Reproducción posicional ---
     * x, y: posición del emisor en bloques (mundo)
     * listener: {x, y} posición del jugador local
     * maxX: para distancia mínima por wrap-around
     * id: id de asset de audio; instanceKey: clave para detener después
     */
    AudioSystem.prototype.playAt = function (id, x, y, listener, maxX, loop, instanceKey) {
        var self = this;
        if (!self.enabled) { return 0; }
        self._init();
        var snd = self._sounds[id];
        if (!snd) { return 0; }

        /* Distancia mínima con wrap-around en X */
        var dx = U.deltaWrapX(listener.x, x, maxX);
        var dy = (y - listener.y);
        var dist = Math.sqrt(dx * dx + dy * dy);
        if (dist > C.ENGINE.AUDIO_MAX_DIST) { return 0; } /* fuera de alcance */
        var gain = U.distGain(dist);
        if (gain <= 0) { return 0; }
        var pan = U.panFromDeltaX(dx);

        if (self.mode === 'webaudio') {
            self._decode(snd, function (ok) {
                if (!ok) { return; }
                var src = self.ctx.createBufferSource();
                src.buffer = snd.buffer;
                src.loop = !!loop;
                var gainNode = self.ctx.createGain();
                gainNode.gain.value = gain;
                var out = gainNode;
                /* PannerNode (3D) -> StereoPannerNode -> seco */
                if (typeof self.ctx.createPanner === 'function') {
                    var panner = self.ctx.createPanner();
                    panner.panningModel = 'equalpower';
                    try {
                        panner.setPosition(dx, -dy, 0);
                        panner.setOrientation(0, 0, 1);
                    } catch (ex) {
                        try { panner.positionX.value = dx; panner.positionY.value = -dy; panner.positionZ.value = 0; } catch (ex2) {}
                    }
                    gainNode.connect(panner);
                    out = panner;
                } else if (typeof self.ctx.createStereoPanner === 'function') {
                    var sp = self.ctx.createStereoPanner();
                    sp.pan.value = pan;
                    gainNode.connect(sp);
                    out = sp;
                }
                out.connect(self.master);
                src.connect(gainNode);
                src.start ? src.start(0) : src.noteOn(0);
                var inst = { src: src, gain: gainNode, stopped: false };
                self._track(instanceKey, inst);
                src.onended = function () { self._untrack(instanceKey, inst); };
            });
            return self._idSeed++;
        }

        if (self.mode === 'htmlaudio') {
            /* <audio> sin paneo: solo atenuación por distancia */
            var el = null;
            if (!snd.el) {
                el = document.createElement('audio');
                el.src = snd.url;
                el.preload = 'auto';
                snd.el = el;
            } else { el = snd.el; }
            el.volume = U.clamp(gain * (self._htmlVolume || 1), 0, 1);
            el.loop = !!loop;
            try {
                if (el.currentTime > 0) { el.currentTime = 0; }
                el.play();
            } catch (ex) {}
            var inst2 = { el: el, stopped: false };
            self._track(instanceKey, inst2);
            return self._idSeed++;
        }
        return 0;
    };

    /* Reproducción no posicional (UI, clicks) */
    AudioSystem.prototype.playGlobal = function (id, loop, instanceKey) {
        return this.playAt(id, 0, 0, { x: 0, y: 0 }, 1, loop, instanceKey);
    };

    AudioSystem.prototype._track = function (key, inst) {
        if (!key) { return; }
        if (!this._playing[key]) { this._playing[key] = []; }
        this._playing[key].push(inst);
    };

    AudioSystem.prototype._untrack = function (key, inst) {
        var arr = this._playing[key], i;
        if (!arr) { return; }
        for (i = arr.length - 1; i >= 0; i--) {
            if (arr[i] === inst) { arr.splice(i, 1); }
        }
    };

    AudioSystem.prototype.stop = function (key) {
        var arr = this._playing[key], i, inst;
        if (!arr) { return; }
        for (i = arr.length - 1; i >= 0; i--) {
            inst = arr[i];
            if (inst.stopped) { continue; }
            inst.stopped = true;
            if (inst.src) {
                try { inst.src.stop ? inst.src.stop(0) : inst.src.noteOff(0); } catch (ex) {}
            } else if (inst.el) {
                try { inst.el.pause(); } catch (ex) {}
            }
        }
        delete this._playing[key];
    };

    AudioSystem.prototype.stopAll = function () {
        var key;
        for (key in this._playing) {
            if (this._playing.hasOwnProperty(key)) { this.stop(key); }
        }
    };

    /* Cálculo audible puro (para tests): ganancia y pan de un emisor */
    AudioSystem.computeSpatial = function (listenerX, listenerY, x, y, maxX) {
        var dx = U.deltaWrapX(listenerX, x, maxX);
        var dy = y - listenerY;
        var dist = Math.sqrt(dx * dx + dy * dy);
        return {
            dist: dist,
            gain: U.distGain(dist),
            pan: U.panFromDeltaX(dx),
            audible: dist <= C.ENGINE.AUDIO_MAX_DIST && U.distGain(dist) > 0
        };
    };

    RD2D.AudioSystem = AudioSystem;

})(RD2D);
