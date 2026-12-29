#!/usr/bin/env node
/* check-es3.js — Valida que el bundle del cliente web use solo sintaxis ES3.
 * Adaptado del validador de RetroDualJS, PERO permite el USO de fetch(),
 * .then() y .catch(): el cliente exige la cadena fetch > XHR > ActiveX
 * (solo se crean Promesas de terceros, nunca `new Promise`).
 * También exige el polyfill de Array de 01-compat.js para usar forEach/map. */
var fs = require('fs');
var file = process.argv[2];
if (!file) {
    console.error('uso: node check-es3.js <archivo.js>');
    process.exit(1);
}
var src = fs.readFileSync(file, 'utf8');

/* Quita comentarios y strings de forma segura para escanear tokens */
function strip(src) {
    var out = [], i = 0, n = src.length, c, q;
    var mode = 0; /* 0 normal, 1 line comment, 2 block comment, 3 string ', 4 string ", 5 regex-ish */
    while (i < n) {
        c = src.charAt(i);
        if (mode === 1) { if (c === '\n') { mode = 0; out.push(c); } i++; continue; }
        if (mode === 2) { if (c === '*' && src.charAt(i + 1) === '/') { mode = 0; i += 2; continue; } i++; continue; }
        if (mode === 3 || mode === 4) {
            q = mode === 3 ? "'" : '"';
            if (c === '\\') { i += 2; continue; }
            if (c === q || c === '\n') { mode = 0; }
            i++; continue;
        }
        if (c === '/' && src.charAt(i + 1) === '/') { mode = 1; continue; }
        if (c === '/' && src.charAt(i + 1) === '*') { mode = 2; continue; }
        if (c === "'" || c === '"') { mode = c === "'" ? 3 : 4; out.push('""'); i++; continue; }
        out.push(c); i++;
    }
    return out.join('');
}
var code = strip(src);

var errors = [];
var forbidden = [
    [/\blet\s+[A-Za-z_$]/, 'let'],
    [/\bconst\s+[A-Za-z_$]/, 'const'],
    [/\bclass\s+[A-Za-z_$]/, 'class (declaración)'],
    [/=>/, 'arrow function'],
    [/`/, 'template literal'],
    [/\bfor\s*\(\s*(var\s+)?[A-Za-z_$][\w$]*\s+of\s/, 'for..of'],
    [/\.\.\.(\[|[A-Za-z_$({])/, 'spread/rest'],
    [/\bexport\s+default\b/, 'export default'],
    [/\bimport\s+['"]/, 'import estático'],
    [/\basync\s+function\b/, 'async function'],
    [/\bawait\s+/, 'await'],
    [/\byield\s+/, 'yield'],
    [/\bSymbol\s*\(/, 'Symbol()'],
    [/\bnew\s+Promise\b/, 'new Promise'],
    [/\bObject\.assign\s*\(/, 'Object.assign()'],
    [/\bNumber\.isInteger\s*\(/, 'Number.isInteger()'],
    [/\bTextEncoder\b/, 'TextEncoder (prohibido: UTF-8 manual)'],
    [/\bTextDecoder\b/, 'TextDecoder (prohibido: UTF-8 manual)'],
    [/__proto__\s*=/, '__proto__ assignment']
];
var i, m;
for (i = 0; i < forbidden.length; i++) {
    m = code.match(forbidden[i][0]);
    if (m) {
        var line = code.substring(0, m.index).split('\n').length;
        errors.push('línea ~' + line + ': sintaxis prohibida ES3 -> ' + forbidden[i][1] + ' : ' + JSON.stringify(m[0]));
    }
}

/* forEach/map solo si el polyfill de 01-compat.js está en el bundle. */
if (!/Array\.prototype\.forEach\s*=/.test(code)) {
    if (/\b\.forEach\s*\(/.test(code) || /\b\.map\s*\(/.test(code)) {
        errors.push('Se usa .forEach/.map sin polyfill de Array.prototype (01-compat.js)');
    }
}

var acornPath = null;
try { acornPath = require.resolve('acorn'); } catch (e) { acornPath = null; }
if (acornPath) {
    var acorn = require(acornPath);
    try {
        acorn.parse(src, { ecmaVersion: 3 });
        console.log('   acorn: parse ES3 OK');
    } catch (e) {
        errors.push('acorn ES3 parse: ' + e.message);
    }
} else {
    console.log('   acorn no instalado: se omite el parse estricto (solo scan de tokens)');
}

if (errors.length > 0) {
    for (i = 0; i < errors.length; i++) {
        console.error('   ERROR: ' + errors[i]);
    }
    process.exit(2);
}
console.log('   check-es3: OK (sin sintaxis moderna)');
