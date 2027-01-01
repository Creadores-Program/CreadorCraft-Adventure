#!/usr/bin/env bash
# Construye CreadorCraft-Adventure.app (bundle macOS) y lo empaqueta en ZIP.
# El .app no incluye JVM: el lanzador (Contents/MacOS) usa Java 8+ del
# sistema o descarga el JRE Zulu FX 8 para x64/arm64 en el primer arranque.
# LSMinimumSystemVersion=10.6: el bundle arranca en Mac OS X 10.6 (2009);
# Java 8 de terceros requiere 10.7.3+, asi que en 10.6 abre la web oficial.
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
APP_VERSION_DISPLAY="$RAW_VERSION"

mkdir -p "$OUT"
APP="$OUT/CreadorCraft-Adventure.app"
rm -rf "$APP"
mkdir -p "$APP/Contents/MacOS" "$APP/Contents/Java" "$APP/Contents/Resources"

install -m 644 "$JAR" "$APP/Contents/Java/CreadorCraft-Adventure-desktop.jar"
install -m 755 "$ROOT/packaging/linux/launcher.sh" "$APP/Contents/MacOS/CreadorCraft-Adventure"

# Icono .icns a partir del PNG (solo en macOS con sips/iconutil).
ICON_KEY=""
ICON_SRC="$ROOT/web/assets/icon.png"
if command -v sips >/dev/null 2>&1 && command -v iconutil >/dev/null 2>&1 && [ -f "$ICON_SRC" ]; then
    ICONSET="$OUT/AppIcon.iconset"
    rm -rf "$ICONSET"
    mkdir -p "$ICONSET"
    for s in 16 32 128 256 512; do
        sips -z "$s" "$s" "$ICON_SRC" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null
        d=$((s * 2))
        sips -z "$d" "$d" "$ICON_SRC" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null
    done
    if iconutil -c icns "$ICONSET" -o "$APP/Contents/Resources/AppIcon.icns" >/dev/null 2>&1; then
        ICON_KEY='    <key>CFBundleIconFile</key>
    <string>AppIcon</string>'
    fi
    rm -rf "$ICONSET"
fi

cat > "$APP/Contents/Info.plist" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
    <key>CFBundleDevelopmentRegion</key>
    <string>es</string>
    <key>CFBundleDisplayName</key>
    <string>CreadorCraft Adventure</string>
    <key>CFBundleExecutable</key>
    <string>CreadorCraft-Adventure</string>
    <key>CFBundleIdentifier</key>
    <string>org.creadoresprogram.creadorcraft</string>
    <key>CFBundleInfoDictionaryVersion</key>
    <string>6.0</string>
${ICON_KEY}
    <key>CFBundleName</key>
    <string>CreadorCraft Adventure</string>
    <key>CFBundlePackageType</key>
    <string>APPL</string>
    <key>CFBundleShortVersionString</key>
    <string>${APP_VERSION}</string>
    <key>CFBundleVersion</key>
    <string>${APP_VERSION_DISPLAY}</string>
    <key>LSMinimumSystemVersion</key>
    <string>10.6</string>
    <key>LSApplicationCategoryType</key>
    <string>public.app-category.role-playing-games</string>
    <key>NSHighResolutionCapable</key>
    <true/>
    <key>NSPrincipalClass</key>
    <string>NSApplication</string>
</dict>
</plist>
EOF

# Firma ad-hoc (sin certificado de desarrollador); Gatekeeper puede pedir
# abrir con clic derecho > Abrir en la primera ejecucion.
if command -v codesign >/dev/null 2>&1; then
    codesign --force --deep --sign - "$APP" >/dev/null 2>&1 || true
fi

ZIP_OUT="$OUT/CreadorCraft-Adventure-${APP_VERSION}-macOS-universal.app.zip"
rm -f "$ZIP_OUT"
if command -v ditto >/dev/null 2>&1; then
    ditto -c -k --sequesterRsrc --keepParent "$APP" "$ZIP_OUT"
else
    (cd "$OUT" && zip -qry "$(basename "$ZIP_OUT")" "$(basename "$APP")")
fi

size=$(stat -f%z "$ZIP_OUT" 2>/dev/null || stat -c%s "$ZIP_OUT")
echo "APP ZIP: $ZIP_OUT ($size bytes)"
if [ "$size" -gt 31457280 ]; then
    echo "ERROR: el ZIP supera 30 MB" >&2
    exit 1
fi
