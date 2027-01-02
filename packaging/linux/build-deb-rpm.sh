#!/usr/bin/env bash
# Construye el paquete .deb (Architecture: all) y el .rpm (noarch) a partir
# del JAR de escritorio. Los paquetes NO incluyen JVM (limite de 30 MB):
# el lanzador usa Java del sistema o descarga Zulu FX 8 JRE en el primer
# arranque. Al ser "all"/noarch funcionan en x86, x86_64 y ARM.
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
APP_SUFFIX="${RAW_VERSION#*-}"
if [ "$APP_SUFFIX" = "$RAW_VERSION" ]; then
    APP_SUFFIX=""
fi
DEB_VERSION="$APP_VERSION"
if [ -n "$APP_SUFFIX" ]; then
    DEB_VERSION="${APP_VERSION}~${APP_SUFFIX}"
    RPM_RELEASE="0.1.${APP_SUFFIX}"
else
    RPM_RELEASE="1"
fi

mkdir -p "$OUT"
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

install -d "$STAGE/usr/lib/creadorcraft" \
    "$STAGE/usr/bin" \
    "$STAGE/usr/share/applications" \
    "$STAGE/usr/share/icons/hicolor/256x256/apps" \
    "$STAGE/usr/share/pixmaps" \
    "$STAGE/DEBIAN"

install -m 644 "$JAR" "$STAGE/usr/lib/creadorcraft/CreadorCraft-Adventure-desktop.jar"
install -m 755 "$ROOT/packaging/linux/launcher.sh" "$STAGE/usr/lib/creadorcraft/launcher.sh"
ln -s /usr/lib/creadorcraft/launcher.sh "$STAGE/usr/bin/creadorcraft"
install -m 644 "$ROOT/packaging/linux/creadorcraft-adventure.desktop" \
    "$STAGE/usr/share/applications/creadorcraft-adventure.desktop"

# Iconos multi-tamaño YA generados en el repo (packaging/linux/icons):
# cada directorio hicolor/<N>x<N> lleva SIEMPRE la imagen del tamaño
# exacto (antes se copiaba un PNG 1080x1080 dentro de 256x256 si
# ImageMagick no estaba — icono inválido que varios lanzadores
# rechanzan). Se añade /usr/share/pixmaps como ruta de respaldo que
# consultan gestores ligeros.
ICON_ROOT="$ROOT/packaging/linux/icons"
for size in 16 24 32 48 64 96 128 256 512; do
    install -d "$STAGE/usr/share/icons/hicolor/${size}x${size}/apps"
    install -m 644 \
        "$ICON_ROOT/hicolor/${size}x${size}/apps/creadorcraft-adventure.png" \
        "$STAGE/usr/share/icons/hicolor/${size}x${size}/apps/creadorcraft-adventure.png"
done
install -m 644 "$ICON_ROOT/pixmaps/creadorcraft-adventure.png" \
    "$STAGE/usr/share/pixmaps/creadorcraft-adventure.png"

INSTALLED_SIZE=$(du -sk "$STAGE" | awk '{print $1}')

# ---------------- DEB ----------------
cat > "$STAGE/DEBIAN/control" <<EOF
Package: creadorcraft-adventure
Version: ${DEB_VERSION}
Section: games
Priority: optional
Architecture: all
Depends: ca-certificates, hicolor-icon-theme
Recommends: default-jre | java8-runtime | java11-runtime | java17-runtime | java21-runtime, curl | wget
Installed-Size: ${INSTALLED_SIZE}
Maintainer: Creadores Program <creadores-program@users.noreply.github.com>
Homepage: https://creadores-program.github.io/CreadorCraft-Adventure
Description: CreadorCraft Adventure desktop client
 Open-source indie medieval sandbox RPG (desktop JavaFX client).
 Uses system Java 8+ or downloads a Zulu FX 8 JRE on first start.
EOF

# Mantainer-scripts: hicolor-icon-theme garantiza index.theme (sin él GTK
# ignora el directorio y el icono no aparece). update-icon-caches es el
# disparador oficial de Debian (actualiza TODOS los temas); si no existe,
# gtk-update-icon-cache. "-q" de update-desktop-database no existe: la
# herramienta lo trataba como directorio y la base de datos de escritorio
# no se llegaba a regenerar.
cat > "$STAGE/DEBIAN/postinst" <<'EOF'
#!/bin/sh
set -e
update-desktop-database /usr/share/applications 2>/dev/null || true
if command -v update-icon-caches >/dev/null 2>&1; then
    update-icon-caches /usr/share/icons/hicolor 2>/dev/null || true
else
    gtk-update-icon-cache -q -f -t /usr/share/icons/hicolor 2>/dev/null || true
fi
exit 0
EOF
chmod 755 "$STAGE/DEBIAN/postinst"

cat > "$STAGE/DEBIAN/postrm" <<'EOF'
#!/bin/sh
set -e
update-desktop-database /usr/share/applications 2>/dev/null || true
if command -v update-icon-caches >/dev/null 2>&1; then
    update-icon-caches /usr/share/icons/hicolor 2>/dev/null || true
else
    gtk-update-icon-cache -q -f -t /usr/share/icons/hicolor 2>/dev/null || true
fi
exit 0
EOF
chmod 755 "$STAGE/DEBIAN/postrm"

DEB_OUT="$OUT/CreadorCraft-Adventure_${DEB_VERSION}_all.deb"
dpkg-deb --root-owner-group --build "$STAGE" "$DEB_OUT" >/dev/null
echo "DEB: $DEB_OUT"

# ---------------- RPM ----------------
if ! command -v rpmbuild >/dev/null 2>&1; then
    echo "rpmbuild no disponible; se omite el RPM" >&2
    exit 1
fi

RPMBUILD=$(mktemp -d)
trap 'rm -rf "$STAGE" "$RPMBUILD"' EXIT
mkdir -p "$RPMBUILD/SPECS" "$RPMBUILD/RPMS" "$RPMBUILD/SOURCES" "$RPMBUILD/BUILD" "$RPMBUILD/BUILDROOT"

SPEC="$RPMBUILD/SPECS/creadorcraft-adventure.spec"
cat > "$SPEC" <<EOF
Name:           creadorcraft-adventure
Version:        ${APP_VERSION}
Release:        ${RPM_RELEASE}
Summary:        CreadorCraft Adventure desktop client
License:        MIT
URL:            https://creadores-program.github.io/CreadorCraft-Adventure
BuildArch:      noarch
AutoReqProv:    no

Requires:       ca-certificates
Requires:       hicolor-icon-theme
Recommends:     java >= 1.8
Recommends:     curl

%description
Open-source indie medieval sandbox RPG (desktop JavaFX client).
Uses system Java 8+ or downloads a Zulu FX 8 JRE on first start.

%install
rm -rf %{buildroot}
mkdir -p %{buildroot}
cp -a %{_ccstage}/usr %{buildroot}/

%files
/usr/lib/creadorcraft
/usr/bin/creadorcraft
/usr/share/applications/creadorcraft-adventure.desktop
/usr/share/pixmaps/creadorcraft-adventure.png
/usr/share/icons/hicolor/*/apps/creadorcraft-adventure.png

%post
update-desktop-database /usr/share/applications 2>/dev/null || :
gtk-update-icon-cache -q -f -t /usr/share/icons/hicolor 2>/dev/null || :

%postun
update-desktop-database /usr/share/applications 2>/dev/null || :
gtk-update-icon-cache -q -f -t /usr/share/icons/hicolor 2>/dev/null || :
EOF

# _rpmformat 4: rpm 6 (Ubuntu 26.04) genera por defecto paquetes v6 con
# payload zstd; fijar v4 mantiene compatibilidad con distros antiguas.
rpmbuild -bb --quiet \
    --define "_topdir $RPMBUILD" \
    --define "_ccstage $STAGE" \
    --define "_build_id_links none" \
    --define "_rpmformat 4" \
    "$SPEC"

RPM_FILE=$(find "$RPMBUILD/RPMS" -name '*.rpm' | head -n 1)
if [ -z "$RPM_FILE" ]; then
    echo "No se genero el RPM" >&2
    exit 1
fi
cp "$RPM_FILE" "$OUT/"
echo "RPM: $OUT/$(basename "$RPM_FILE")"

# Verificacion de tamano (maximo 30 MB por archivo).
for f in "$OUT"/*.deb "$OUT"/*.rpm; do
    size=$(stat -c%s "$f")
    echo "$(basename "$f"): $size bytes"
    if [ "$size" -gt 31457280 ]; then
        echo "ERROR: $f supera 30 MB" >&2
        exit 1
    fi
done
