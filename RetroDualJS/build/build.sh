#!/bin/bash
# build.sh — Concatena módulos ES3, verifica sintaxis y minifica
set -e
cd "$(dirname "$0")/.."

echo "== RetroDual2D build =="
mkdir -p dist

# 1) Concatenar todos los módulos en orden
cat src/00-header.js \
    src/00-polyfills.js \
    src/01-utils.js \
    src/02-binary.js \
    src/03-config.js \
    src/03-types.js \
    src/04-eventemitter.js \
    src/05-textures.js \
    src/06-audio.js \
    src/07-world.js \
    src/08-collision.js \
    src/09-physics.js \
    src/10-camera.js \
    src/11-entities.js \
    src/12-input.js \
    src/13-renderer.js \
    src/14-hud.js \
    src/15-interact.js \
    src/16-uiframe.js \
    src/17-engine.js > dist/retrodual2d.js

echo "   dist/retrodual2d.js generado"

# 2) Verificar sintaxis ES5-strict-as-ES3-parseable (sin let/const/=>/class/...)
node build/check-es3.js dist/retrodual2d.js

# 3) Minificar con uglify-js. arrows:false evita que el compresor
#    transforme IIFEs a arrow functions (la salida debe seguir ES3).
node node_modules/uglify-js/bin/uglifyjs dist/retrodual2d.js \
    --compress "arrows=false,loops=true,if_return=true,unsafe=false" \
    --mangle --output dist/retrodual2d.min.js

# 4) Validar que el min.js también sea ES3 puro
node build/check-es3.js dist/retrodual2d.min.js
# banner de licencia
sed -i '1i /*! RetroDual2D Engine v1.0.0 | (c) 2026 Creadores Program Entertainment | ES3 (ECMA-262 3rd ed.) | https://github.com/Creadores-Program */' dist/retrodual2d.min.js

echo "   dist/retrodual2d.min.js generado"
ls -la dist/
echo "== Build OK =="
