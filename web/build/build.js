#!/usr/bin/env node
/* build.js — Build del cliente de CreadorCraft Adventure.
 *
 * Localización ESTÁTICA en tiempo de compilación: las traducciones de
 * web/lang/*.json se inyectan en web/index.tpl.html generando una página
 * por idioma (en, es, pt, it, fr). El cliente resultante NO parsea JSON
 * ni cambia de idioma en runtime: cada idioma vive en /<lang>/.
 *
 * Salida (web/dist):
 *   dist/index.html            -> redirección raíz por navigator.language
 *                                 (sin subetiquetas de país, respaldo a en)
 *   dist/<lang>/index.html     -> página minificada de producción
 *   dist/<lang>/manifest.webmanifest -> manifest PWA por idioma
 *   dist/<lang>/js/            -> ccaweb.min.js + retrodual2d.min.js
 *   dist/debug/<lang>/...      -> mismos archivos SIN minificar (depuración)
 *   dist/assets/               -> recursos compartidos (icon, title, audio)
 *
 * Nota: los .ogg de assets/audio aún no existen; el cliente tiene un
 * respaldo silencioso y este build solo avisa por consola.
 */
var fs = require('fs');
var path = require('path');

var ROOT = path.join(__dirname, '..');
var SRC_DIR = path.join(ROOT, 'src');
var LANG_DIR = path.join(ROOT, 'lang');
var ASSETS_DIR = path.join(ROOT, 'assets');
var ENGINE_DIR = path.join(ROOT, '..', 'RetroDualJS', 'dist');
var DIST = path.join(ROOT, 'dist');

/* Módulos ES3 en orden de concatenación. */
var SRC_ORDER = [
    '00-header.js', '01-compat.js', '02-buf.js', '03-http.js', '04-ws.js',
    '05-proto.js', '06-auth.js', '07-store.js', '08-audio.js', '09-theme.js',
    '10-ui.js', '11-game.js', '12-main.js', '13-cinematics.js',
    '14-discord.js'
];

var LANGS = ['en', 'es', 'pt', 'it', 'fr'];

function read(f) { return fs.readFileSync(f, 'utf8'); }
function mkdirs(p) { if (!fs.existsSync(p)) { fs.mkdirSync(p, { recursive: true }); } }
function copyFile(from, to) {
    mkdirs(path.dirname(to));
    fs.copyFileSync(from, to);
}
function copyTree(from, to) {
    if (!fs.existsSync(from)) { return; }
    var entries = fs.readdirSync(from);
    entries.forEach(function (e) {
        var s = path.join(from, e), d = path.join(to, e);
        if (fs.statSync(s).isDirectory()) { copyTree(s, d); }
        else { copyFile(s, d); }
    });
}

function escapeHtml(s) {
    return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;')
        .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/* ---------- 1) Bundle JS (concatenación ES3) ---------- */
var bundle = SRC_ORDER.map(function (f) {
    var p = path.join(SRC_DIR, f);
    if (!fs.existsSync(p)) { throw new Error('Falta módulo: ' + p); }
    return read(p);
}).join('\n');

mkdirs(path.join(DIST, '.build'));
var bundlePath = path.join(DIST, '.build-bundle.js');
fs.writeFileSync(bundlePath, bundle);
console.log('   bundle ES3: ' + SRC_ORDER.length + ' módulos -> ' + bundlePath);

/* ---------- 2) Chequeo de sintaxis ES3 ---------- */
var check = path.join(ROOT, 'build', 'check-es3.js');
require('child_process').execSync('node "' + check + '" "' + bundlePath + '"', { stdio: 'inherit' });

/* ---------- 3) Minificación (uglify-js; opcional si no está instalado) ---------- */
var minified = null;
try {
    var UglifyJS = require('uglify-js');
    var result = UglifyJS.minify(bundle, {
        compress: { arrows: false, loops: true, if_return: true, unsafe: false },
        mangle: true,
        output: { comments: /^!/ }
    });
    if (result.error) { throw result.error; }
    minified = result.code;
    console.log('   minificado con uglify-js');
} catch (e) {
    console.log('   AVISO: uglify-js no disponible (' + e.message + '); se usa el bundle sin minificar');
    minified = bundle;
}

/* ---------- 4) Traducciones ---------- */
var langs = {};
LANGS.forEach(function (code) {
    var p = path.join(LANG_DIR, code + '.json');
    if (!fs.existsSync(p)) { throw new Error('Falta idioma: ' + p); }
    langs[code] = JSON.parse(read(p));
});

/* Verifica que todos los idiomas tengan las mismas claves. */
(function verifyKeys() {
    var base = Object.keys(langs[LANGS[0]]).sort().join(',');
    LANGS.forEach(function (code) {
        var keys = Object.keys(langs[code]).sort().join(',');
        if (keys !== base) {
            throw new Error('Claves de traducción inconsistentes en ' + code);
        }
    });
})();

/* ---------- 5) Genera las páginas por idioma ---------- */
var tpl = read(path.join(ROOT, 'index.tpl.html'));
var stringsJson = {};

function renderPage(code, debug) {
    var dict = langs[code];
    var html = tpl;
    /* Objeto de cadenas para textos dinámicos (inline de build, sin JSON runtime). */
    var jsonLit = JSON.stringify(dict);
    html = html.split('{{STRINGS_JSON}}').join(jsonLit);
    /* Cadenas estáticas. */
    html = html.replace(/\{\{STR:([a-zA-Z0-9._-]+)\}\}/g, function (m, key) {
        var v = dict[key];
        if (v === undefined) { throw new Error('Falta traducción "' + key + '" en ' + code); }
        return escapeHtml(v);
    });
    html = html.split('{{LANG}}').join(code);
    html = html.split('{{ASSETS}}').join(debug ? '../../assets' : '../assets');
    html = html.split('{{JS}}').join('js');
    html = html.split('{{BUNDLE}}').join(debug ? 'ccaweb.js' : 'ccaweb.min.js');
    html = html.split('{{ENGINE}}').join(debug ? 'retrodual2d.js' : 'retrodual2d.min.js');
    html = html.split('{{DEBUGFLAG}}').join(debug ? 'true' : 'false');
    return html;
}

/* Manifest PWA por idioma (generado en build, no en runtime). */
function renderManifest(code) {
    var d = langs[code];
    return JSON.stringify({
        name: d['manifest.name'],
        short_name: d['manifest.shortName'],
        description: d['manifest.description'],
        lang: code,
        start_url: './',
        scope: './',
        display: 'fullscreen',
        orientation: 'landscape',
        background_color: '#16110B',
        theme_color: '#1A140C',
        icons: [
            { src: '../assets/icon.png', sizes: 'any', type: 'image/png', purpose: 'any' },
            { src: '../assets/icon.png', sizes: 'any', type: 'image/png', purpose: 'maskable' }
        ]
    }, null, 2);
}

LANGS.forEach(function (code) {
    var outDir = path.join(DIST, code);
    var dbgDir = path.join(DIST, 'debug', code);
    mkdirs(path.join(outDir, 'js'));
    mkdirs(path.join(dbgDir, 'js'));

    fs.writeFileSync(path.join(outDir, 'index.html'), renderPage(code, false));
    fs.writeFileSync(path.join(dbgDir, 'index.html'), renderPage(code, true));
    fs.writeFileSync(path.join(outDir, 'manifest.webmanifest'), renderManifest(code));
    fs.writeFileSync(path.join(dbgDir, 'manifest.webmanifest'), renderManifest(code));

    fs.writeFileSync(path.join(outDir, 'js', 'ccaweb.min.js'), minified);
    fs.writeFileSync(path.join(dbgDir, 'js', 'ccaweb.js'), bundle);
    console.log('   dist/' + code + '/ generado (prod + debug)');
});

/* ---------- 6) Motor RetroDual2D (desacoplado: si falta, solo aviso) ---------- */
var engineMin = path.join(ENGINE_DIR, 'retrodual2d.min.js');
var engineFull = path.join(ENGINE_DIR, 'retrodual2d.js');
if (fs.existsSync(engineMin) && fs.existsSync(engineFull)) {
    LANGS.forEach(function (code) {
        copyFile(engineMin, path.join(DIST, code, 'js', 'retrodual2d.min.js'));
        copyFile(engineFull, path.join(DIST, 'debug', code, 'js', 'retrodual2d.js'));
    });
    console.log('   motor RetroDual2D copiado desde RetroDualJS/dist');
} else {
    console.log('   AVISO: RetroDualJS/dist no encontrado (constrúyelo primero).');
    console.log('          El cliente seguirá funcionando; entrar a un servidor');
    console.log('          mostrará el aviso de motor no disponible.');
}

/* ---------- 7) Recursos compartidos ---------- */
copyTree(ASSETS_DIR, path.join(DIST, 'assets'));
copyTree(ASSETS_DIR, path.join(DIST, 'debug', 'assets'));
var audioDir = path.join(DIST, 'assets', 'audio');
['click.ogg', 'menu.ogg'].forEach(function (f) {
    if (!fs.existsSync(path.join(audioDir, f))) {
        console.log('   AVISO: falta assets/audio/' + f + ' (marcador pendiente; respaldo silencioso).');
    }
});

/* ---------- 8) Redirección raíz (sin subetiquetas de país) ---------- */
var redirect = [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<title>CreadorCraft Adventure</title>',
    '<script>',
    '/* Redirección de raíz: idioma del navegador sin subetiquetas de país. */',
    '(function () {',
    '    var supported = ["en", "es", "pt", "it", "fr"];',
    '    var nav = "en";',
    '    try {',
    '        nav = (navigator.language || navigator.userLanguage ||',
    '               navigator.browserLanguage || navigator.systemLanguage || "en");',
    '    } catch (e) { nav = "en"; }',
    '    var lang = String(nav).toLowerCase();',
    '    var dash = lang.indexOf("-");',
    '    if (dash > 0) { lang = lang.substring(0, dash); }',
    '    var supportedIdx = -1, i;',
    '    for (i = 0; i < supported.length; i++) {',
    '        if (supported[i] === lang) { supportedIdx = i; break; }',
    '    }',
    '    if (supportedIdx < 0) { lang = "en"; }',
    '    try { window.location.replace(lang + "/"); }',
    '    catch (e) { window.location.href = lang + "/"; }',
    '})();',
    '</script>',
    '<meta http-equiv="refresh" content="0;url=en/">',
    '</head>',
    '<body>',
    '<div style="font-family: serif; color: #EDE0C8; background: #16110B; text-align: center; padding: 40px;">',
    '<a href="en/">English</a> &middot; <a href="es/">Espa&ntilde;ol</a> &middot; ' +
    '<a href="pt/">Portugu&ecirc;s</a> &middot; <a href="it/">Italiano</a> &middot; ' +
    '<a href="fr/">Fran&ccedil;ais</a>',
    '</div>',
    '</body>',
    '</html>',
    ''
].join('\n');
fs.writeFileSync(path.join(DIST, 'index.html'), redirect);
console.log('   dist/index.html (redirección de raíz) generado');

/* ---------- 9) Limpieza de temporales ---------- */
try { fs.unlinkSync(bundlePath); } catch (e) { }
try { fs.rmdirSync(path.join(DIST, '.build')); } catch (e) { }

console.log('== Build Web OK ==');
