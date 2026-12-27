/* ============================================================
 * tests/assert.js — Micro-framework de aserciones estilo JUnit
 * assertEqual, assertTrue, assertFalse, assertNull, assertNotNull,
 * assertSame, assertArrayEquals, fail, assertEqualsDelta (floats)
 * Salida estilo JUnit: [OK] / FAILURE con diff y contador final.
 * ES3 puro.
 * ============================================================ */
function RD2D_Assert() {
    this.runCount = 0;
    this.passCount = 0;
    this.failCount = 0;
    this.errors = [];
    this.currentTest = '';
}

RD2D_Assert.prototype._fail = function (msg, expected, actual) {
    this.failCount++;
    var line = 'FALLO en "' + this.currentTest + '": ' + msg +
        (expected !== undefined ? (' | esperado: ' + JSON.stringify(expected)) : '') +
        (actual !== undefined ? (' | obtenido: ' + JSON.stringify(actual)) : '');
    this.errors.push(line);
    print('   [X] ' + line);
    return false;
};

RD2D_Assert.prototype._pass = function () {
    this.passCount++;
    return true;
};

/* --- API de aserciones (llamables como funciones sueltas vía assert.*) --- */
RD2D_Assert.prototype.assertTrue = function (cond, msg) {
    this.runCount++;
    if (cond === true) { return this._pass(); }
    return this._fail(msg || 'se esperaba true', true, cond);
};

RD2D_Assert.prototype.assertFalse = function (cond, msg) {
    this.runCount++;
    if (cond === false) { return this._pass(); }
    return this._fail(msg || 'se esperaba false', false, cond);
};

RD2D_Assert.prototype.assertEqual = function (expected, actual, msg) {
    this.runCount++;
    if (expected === actual) { return this._pass(); }
    return this._fail(msg || 'valores distintos', expected, actual);
};

RD2D_Assert.prototype.assertEqualsDelta = function (expected, actual, delta, msg) {
    this.runCount++;
    if (typeof expected === 'number' && typeof actual === 'number' &&
        Math.abs(expected - actual) <= delta) { return this._pass(); }
    return this._fail(msg || 'fuera de tolerancia', expected, actual);
};

RD2D_Assert.prototype.assertNull = function (v, msg) {
    this.runCount++;
    if (v === null || typeof v === 'undefined') { return this._pass(); }
    return this._fail(msg || 'se esperaba null', null, v);
};

RD2D_Assert.prototype.assertNotNull = function (v, msg) {
    this.runCount++;
    if (v !== null && typeof v !== 'undefined') { return this._pass(); }
    return this._fail(msg || 'se esperaba un valor no nulo', 'non-null', v);
};

RD2D_Assert.prototype.assertSame = RD2D_Assert.prototype.assertEqual;

RD2D_Assert.prototype.assertArrayEquals = function (expected, actual, msg) {
    this.runCount++;
    var ok = expected.length === actual.length, i;
    if (ok) {
        for (i = 0; i < expected.length; i++) {
            if (expected[i] !== actual[i]) { ok = false; break; }
        }
    }
    if (ok) { return this._pass(); }
    return this._fail(msg || 'arrays distintos', expected, actual);
};

RD2D_Assert.prototype.fail = function (msg) {
    this.runCount++;
    return this._fail(msg || 'fail() explícito');
};

/* --- Gestión de tests --- */
RD2D_Assert.prototype.beginTest = function (name) {
    this.currentTest = name;
    print('-> ' + name);
};

RD2D_Assert.prototype.summary = function () {
    print('');
    print('====================================================');
    print(' RESULTADO: ' + this.passCount + '/' + this.runCount + ' aserciones OK, ' +
          this.failCount + ' fallos');
    if (this.errors.length > 0) {
        var i;
        print('----------------------------------------------------');
        for (i = 0; i < this.errors.length; i++) { print(' ' + this.errors[i]); }
        print('====================================================');
        return false;
    }
    print(' TODOS LOS TESTS PASARON');
    print('====================================================');
    return true;
};

/* Instancia global compartida por la suite */
var assert = new RD2D_Assert();

/* print: en Node process.stdout, en navegadores un <pre> */
if (typeof print !== 'function') {
    if (typeof console !== 'undefined' && console.log) {
        print = function (s) { console.log(s); };
    } else if (typeof document !== 'undefined') {
        print = function (s) {
            var pre = document.getElementById('rd2d-test-output');
            if (pre) { pre.innerHTML += s + '\n'; }
        };
    } else {
        print = function () {};
    }
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { assert: assert, RD2D_Assert: RD2D_Assert, print: print };
}
