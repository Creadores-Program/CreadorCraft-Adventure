#!/usr/bin/env bash
# Construye un AppImage x86_64 (tipo 2) con el JAR de escritorio.
# El AppImage NO incluye JVM: el lanzador usa Java del sistema o descarga
# Zulu FX 8 JRE en el primer arranque. Tamano resultante ~2 MB.
set -euo pipefail

if [ "$#" -lt 2 ]; then
    echo "Uso: $0 <jar> <outdir>" >&2
    exit 1
fi

JAR="$1"
OUT="$2"
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"

if [ ! -f "$JAR" ]; then
    echo "JAR no encontrado: $JAR" >&2
    exit 1
fi

RAW_VERSION=$(awk -F'[<>]' '/<version>/{print $3; exit}' "$ROOT/java/pom.xml")
APP_VERSION="${RAW_VERSION%%-*}"

mkdir -p "$OUT"
APPDIR="$OUT/AppDir"
rm -rf "$APPDIR"
install -d "$APPDIR/usr/bin" \
    "$APPDIR/usr/lib/creadorcraft" \
    "$APPDIR/usr/share/applications" \
    "$APPDIR/usr/share/pixmaps"

install -m 755 "$ROOT/packaging/linux/launcher.sh" "$APPDIR/usr/bin/creadorcraft"
install -m 644 "$JAR" "$APPDIR/usr/lib/creadorcraft/CreadorCraft-Adventure-desktop.jar"
install -m 644 "$ROOT/packaging/linux/creadorcraft-adventure.desktop" \
    "$APPDIR/creadorcraft-adventure.desktop"
install -m 644 "$ROOT/packaging/linux/creadorcraft-adventure.desktop" \
    "$APPDIR/usr/share/applications/creadorcraft-adventure.desktop"

# Iconos multi-tamaño del repo (packaging/linux/icons): el PNG de nivel
# superior (el que appimagetool incrusta en el AppImage y usa como
# .DirIcon) con tamaño EXACTO 256 — antes, sin ImageMagick, se copiaba
# el icono fuente 1080x1080 y algunos lanzadores lo rechanzaban.
# .DirIcon se materializa como ARCHIVO REAL (no symlink): algunos
# generadores de miniaturas no siguen enlaces.
# NOTA: el icono visible en el GESTOR DE ARCHIVOS depende del
# thumbnailer del sistema (AppImageLauncher/libappimage); sin él GNOME
# Files muestra el icono genérico para CUALQUIER AppImage.
ICON_ROOT="$ROOT/packaging/linux/icons"
install -m 644 "$ICON_ROOT/hicolor/256x256/apps/creadorcraft-adventure.png" \
    "$APPDIR/creadorcraft-adventure.png"
cp "$APPDIR/creadorcraft-adventure.png" "$APPDIR/.DirIcon"
chmod 644 "$APPDIR/.DirIcon"
install -m 644 "$ICON_ROOT/pixmaps/creadorcraft-adventure.png" \
    "$APPDIR/usr/share/pixmaps/creadorcraft-adventure.png"
for size in 16 24 32 48 64 96 128 256 512; do
    install -d "$APPDIR/usr/share/icons/hicolor/${size}x${size}/apps"
    install -m 644 \
        "$ICON_ROOT/hicolor/${size}x${size}/apps/creadorcraft-adventure.png" \
        "$APPDIR/usr/share/icons/hicolor/${size}x${size}/apps/creadorcraft-adventure.png"
done

cat > "$APPDIR/AppRun" <<'EOF'
#!/bin/sh
exec "$(dirname "$0")/usr/bin/creadorcraft" "$@"
EOF
chmod +x "$APPDIR/AppRun"

TOOL="$OUT/.tools/appimagetool-x86_64.AppImage"
if [ ! -x "$TOOL" ]; then
    mkdir -p "$OUT/.tools"
    TOOL_URL="${APPIMAGETOOL_URL:-https://github.com/AppImage/AppImageKit/releases/download/continuous/appimagetool-x86_64.AppImage}"
    curl -fsSL --retry 3 -o "$TOOL" "$TOOL_URL"
    chmod +x "$TOOL"
fi

APPIMAGE_OUT="$OUT/CreadorCraft-Adventure-${APP_VERSION}-x86_64.AppImage"
ARCH=x86_64 APPIMAGE_EXTRACT_AND_RUN=1 "$TOOL" --no-appstream "$APPDIR" "$APPIMAGE_OUT"
rm -rf "$APPDIR"

size=$(stat -c%s "$APPIMAGE_OUT")
echo "AppImage: $APPIMAGE_OUT ($size bytes)"
if [ "$size" -gt 31457280 ]; then
    echo "ERROR: el AppImage supera 30 MB" >&2
    exit 1
fi
