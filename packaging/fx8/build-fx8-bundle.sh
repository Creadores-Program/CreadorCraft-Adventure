#!/usr/bin/env bash
# Construye un paquete "ccafx8-<plataforma>": el runtime JavaFX 8 EXTERNO
# del juego (jfxrt.jar + nativos recortados), extraido del Zulu FX 8 JRE.
#
# El launcher de escritorio lo descarga de la release (URL estable
# releases/latest/download/ccafx8-<tag>.zip) y lo usa con el Java 8 que
# ya exista en el sistema (o con un JRE Temurin 8 de ~42 MB): la primera
# ejecucion ya no baja un "Java 8 completo" con JavaFX (~106 MB) salvo
# como ultimo recurso.
#
# Recorte: SOLO lo que usa CreadorCraft Adventure — glass (gtk3, sin
# gtk2), prism (es2+sw), decora, fuentes, iio, WebKit (jfxwebkit) y
# media (jfxmedia + gstreamer-lite + fxplugins; los avplugin-* son para
# contenedores extra via ffmpeg del sistema y el juego solo reproduce
# MP3, que gstreamer-lite decodifica solo). Los ELF se limpian de
# simbolos de depuracion (jfxwebkit pasa de 148 MB a 116 MB sin
# debug_info).
#
# Uso: build-fx8-bundle.sh <sufijo-zulu> <tag> <salida.zip>
#   p.ej.: build-fx8-bundle.sh linux_x64.tar.gz ccafx8-linux-x64 out.zip
set -euo pipefail

if [ "$#" -lt 3 ]; then
    echo "Uso: $0 <sufijo-zulu> <tag> <salida.zip>" >&2
    exit 1
fi

SUFFIX="$1"
TAG="$2"
OUT="$3"
MAX_BYTES="${CCAFX8_MAX_BYTES:-104857600}"   # 100 MB de techo de control

# NORMALIZAR OUT a ruta ABSOLUTA antes de tocar nada: el zip final corre
# desde el directorio temporal de trabajo, y con la ruta relativa que usa
# el workflow ("dist/fx8/<tag>.zip") la resolvia DENTRO del temporal,
# que no existe -> "zip error: Could not create output file" (fallaban
# los 7 jobs de package-fx8). En las pruebas locales siempre fueron
# rutas absolutas y el bug quedo invisible.
OUT_DIR="$(dirname "$OUT")"
mkdir -p "$OUT_DIR"
OUT="$(cd "$OUT_DIR" && pwd)/$(basename "$OUT")"

BASE="https://cdn.azul.com/zulu/bin/"

# Fuentes candidatas: dos builds x {JRE, JDK}. La extraccion localiza
# jfxrt.jar y los nativos POR CONTENIDO, asi que JRE y JDK sirven igual.
# La lista es tolerante a que Azul retire/reorganice un artefacto
# concreto: en CI se vio un 404 TRANSITORIO de cdn.azul.com para
# linux_aarch64 con la 8u514 (re-verificado despues: 206, application/
# gzip, ~105 MB). Con una sola URL eso mataba el job; ahora se prueba
# el siguiente candidato y, si toda la pasada falla, se reintenta la
# lista completa tras una pausa (los 404 de borde de CDN se curan solos
# en segundos).
CANDIDATES=(
    "zulu8.98.0.201-ca-fx-jre8.0.514-$SUFFIX"
    "zulu8.94.0.17-ca-fx-jre8.0.492-$SUFFIX"
    "zulu8.98.0.201-ca-fx-jdk8.0.514-$SUFFIX"
    "zulu8.94.0.17-ca-fx-jdk8.0.492-$SUFFIX"
)
if [ -n "${CCAFX8_SOURCE_URL:-}" ]; then
    # Override para pruebas locales (p. ej. file:///ruta/zulu.tar.gz).
    CANDIDATES=("${CCAFX8_SOURCE_URL}")
fi

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT
mkdir -p "$WORK/x" "$WORK/$TAG/natives"

FETCHED=""
for attempt in 1 2; do
    for cand in "${CANDIDATES[@]}"; do
        case "$cand" in
            http://*|https://*|file://*) url="$cand" ;;
            *) url="$BASE$cand" ;;
        esac
        case "$cand" in
            *.zip) out="$WORK/src.zip" ;;
            *)     out="$WORK/src.tar.gz" ;;
        esac
        rm -f "$out"
        # --retry-all-errors: cubre tambien los 404 transitorios de CDN
        # (el --retry clasico solo reintenta errores de red y 5xx).
        if curl -fsSL --retry 3 --retry-delay 5 --retry-all-errors \
                --connect-timeout 20 --max-time 900 -o "$out" "$url"; then
            FETCHED="$out"
            break
        fi
        echo "::warning::No se pudo descargar $url (pasada $attempt)" >&2
    done
    [ -n "$FETCHED" ] && break
    if [ "$attempt" -eq 1 ]; then
        echo "::warning::Ninguna fuente responde; reintentando en 15 s" >&2
        sleep 15
    fi
done
[ -n "$FETCHED" ] || { echo "ERROR: ninguna fuente Zulu FX disponible" >&2; exit 1; }

# La extension del archivo YA descargado decide el extractor (el
# override puede traer un .tar.gz aunque el sufijo sea de Windows).
case "$FETCHED" in
    *.zip) unzip -q "$FETCHED" -d "$WORK/x" ;;
    *)     tar -xzf "$FETCHED" -C "$WORK/x" ;;
esac

# jfxrt.jar y el directorio de nativos (se localizan por contenido: la
# disposition exacta varia entre JRE/JDK y plataformas).
JFXRT="$(find "$WORK/x" -name jfxrt.jar -type f | head -n 1)"
if [ -z "$JFXRT" ]; then
    echo "ERROR: jfxrt.jar no encontrado en el artefacto Zulu" >&2
    exit 1
fi
cp "$JFXRT" "$WORK/$TAG/jfxrt.jar"

GLASS="$(find "$WORK/x" \( -name 'libglass.so' -o -name 'glass.dll' -o -name 'libglass.dylib' \) -type f | head -n 1)"
if [ -z "$GLASS" ]; then
    echo "ERROR: nativos glass no encontrados en el artefacto Zulu" >&2
    exit 1
fi
NATDIR="$(dirname "$GLASS")"

# Copia del set recortado (patrones tolerantes: lo que falte, se omite).
case "$SUFFIX" in
    win_*.zip)
        for pat in glass.dll prism_*.dll decora*.dll javafx_*.dll \
                   jfxmedia.dll jfxwebkit.dll gstream-lite.dll fxplugins.dll; do
            for f in "$NATDIR"/$pat; do
                [ -f "$f" ] && cp "$f" "$WORK/$TAG/natives/" || true
            done
        done
        ;;
    macosx_*)
        for pat in libglass.dylib libprism_*.dylib libdecora*.dylib \
                   libjavafx_*.dylib libjfxmedia.dylib libjfxwebkit.dylib \
                   libgstreamer-lite.dylib libfxplugins.dylib; do
            for f in "$NATDIR"/$pat; do
                [ -f "$f" ] && cp "$f" "$WORK/$TAG/natives/" || true
            done
        done
        ;;
    *)
        for pat in libglass.so libglassgtk3.so libglassgtk2.so libprism_*.so \
                   libdecora*.so libjavafx_*.so libjfxmedia.so libjfxwebkit.so \
                   libgstreamer-lite.so libfxplugins.so; do
            for f in "$NATDIR"/$pat; do
                [ -f "$f" ] && cp "$f" "$WORK/$TAG/natives/" || true
            done
        done
        ;;
esac

NATIVES=$(ls "$WORK/$TAG/natives" | wc -l)
if [ "$NATIVES" -lt 8 ]; then
    echo "ERROR: recorte sospechoso ($NATIVES nativos < 8)" >&2
    exit 1
fi

# Limpieza de simbolos de depuracion SOLO en ELF (Linux). En Mach-O/PE
# el strip del runner no aplica y se conservan tal cual (funcional).
if command -v strip >/dev/null 2>&1; then
    for f in "$WORK/$TAG/natives"/*.so; do
        [ -f "$f" ] && strip --strip-unneeded "$f" 2>/dev/null || true
    done
fi

# Verificaciones de contenido antes de empaquetar.
test -f "$WORK/$TAG/jfxrt.jar"
for critico in glass jfxwebkit; do
    if ! ls "$WORK/$TAG/natives/" | grep -q "$critico"; then
        echo "ERROR: nativo critico ausente: $critico" >&2
        exit 1
    fi
done

(cd "$WORK" && zip -qr "$OUT" "$TAG")

SIZE=$(stat -c%s "$OUT")
if [ "$SIZE" -gt "$MAX_BYTES" ]; then
    echo "ERROR: $OUT supera $MAX_BYTES bytes" >&2
    exit 1
fi
echo "FX8 bundle: $OUT ($SIZE bytes, $NATIVES nativos)"
