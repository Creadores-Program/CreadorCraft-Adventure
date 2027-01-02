#!/bin/sh
# Lanzador de escritorio POSIX para CreadorCraft Adventure (Linux y macOS).
#
# Se usa en los paquetes: deb, rpm, AppImage, snap, flatpak y .app de macOS.
# El paquete NO incluye Java (limite de 30 MB); este script usa, por orden:
#   1. CREADORCRAFT_JAVA (si esta definido y es Java >= 8)
#   2. CREADORCRAFT_JAVAFX_HOME o cache ~/.creadorcraft/javafx-8/jdk
#   3. java del sistema (>= 8)
#   4. descarga de un JRE 8 LIGERO (~40-45 MB, Temurin de Adoptium o Zulu
#      JRE plano, SIN JavaFX) para SO/arquitectura actual
#   5. navegador del sistema con la web oficial (fallo silencioso)
# El JAR usa DesktopLauncher: si el Java no trae JavaFX, descarga SOLO el
# paquete FX de CreadorCraft (ccafx8-<plataforma>.zip, ~55 MB) y relanza
# con jfxrt.jar externo — el esquema Temurin 8 + JavaFX externo del CI.

set -u

APP_NAME="CreadorCraft Adventure"
WEB_URL="https://creadores-program.github.io/CreadorCraft-Adventure"
JAR_NAME="CreadorCraft-Adventure-desktop.jar"

SCRIPT_PATH="$0"
case "$SCRIPT_PATH" in
    */*) SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$SCRIPT_PATH")" 2>/dev/null && pwd -P) ;;
    *)   SCRIPT_DIR=$(pwd -P) ;;
esac
[ -n "${SCRIPT_DIR:-}" ] || SCRIPT_DIR="."

# Localizar el JAR en las distintas disposiciones de paquete.
JAR=""
for cand in \
    "${CREADORCRAFT_JAR:-}" \
    "$SCRIPT_DIR/$JAR_NAME" \
    "$SCRIPT_DIR/../Java/$JAR_NAME" \
    "$SCRIPT_DIR/../lib/creadorcraft/$JAR_NAME" \
    "$SCRIPT_DIR/../share/creadorcraft/$JAR_NAME" \
    "${APPDIR:+$APPDIR/usr/lib/creadorcraft/$JAR_NAME}" \
    "${SNAP:+$SNAP/usr/lib/creadorcraft/$JAR_NAME}" \
    "/app/share/creadorcraft/$JAR_NAME" \
    "/usr/lib/creadorcraft/$JAR_NAME" \
    "/usr/local/lib/creadorcraft/$JAR_NAME"; do
    if [ -n "$cand" ] && [ -f "$cand" ]; then
        JAR="$cand"
        break
    fi
done

if [ -z "$JAR" ]; then
    echo "$APP_NAME: no se encontro $JAR_NAME" >&2
    exit 1
fi

CACHE_DIR="${CREADORCRAFT_JAVAFX_CACHE:-$HOME/.creadorcraft/javafx-8}"
JDK_DIR="${CREADORCRAFT_JAVAFX_HOME:-$CACHE_DIR/jdk}"
# Cache del JRE 8 ligero (sin JavaFX): la MISMA que usa DesktopLauncher
# (~/.creadorcraft/jre8/jre), para no descargarlo dos veces.
JRE8_CACHE="${CREADORCRAFT_JRE8_HOME:-$HOME/.creadorcraft/jre8}"
JRE8_DIR="$JRE8_CACHE/jre"

is_java8plus() {
    [ -n "${1:-}" ] && [ -x "$1" ] || return 1
    ver=$("$1" -version 2>&1 | sed -n 's/.*version "\([^"]*\)".*/\1/p' | head -n 1)
    case "$ver" in
        1.8.*) return 0 ;;
        1.*) return 1 ;;
        [1-9]*) return 0 ;;
        *) return 1 ;;
    esac
}

find_cached_java() {
    for cand in \
        "$JDK_DIR/bin/java" \
        "$JDK_DIR/jre/bin/java" \
        "$JDK_DIR/Contents/Home/bin/java" \
        "$JDK_DIR/Contents/Home/jre/bin/java" \
        "$JRE8_DIR/bin/java" \
        "$JRE8_DIR/jre/bin/java"; do
        if is_java8plus "$cand"; then
            printf '%s\n' "$cand"
            return 0
        fi
    done
    return 1
}

download_cmd() {
    URL="$1"
    DEST="$2"
    if command -v curl >/dev/null 2>&1; then
        if curl -fsSL --connect-timeout 15 --retry 2 -o "$DEST" "$URL" 2>/dev/null; then
            return 0
        fi
    fi
    if command -v wget >/dev/null 2>&1; then
        if wget -q -T 30 -O "$DEST" "$URL" 2>/dev/null; then
            return 0
        fi
    fi
    return 1
}

platform_suffix() {
    os=$(uname -s 2>/dev/null)
    arch=$(uname -m 2>/dev/null)
    case "$os" in
        Linux)
            case "$arch" in
                x86_64|amd64) echo "linux_x64.tar.gz" ;;
                i386|i486|i586|i686|x86) echo "linux_i686.tar.gz" ;;
                aarch64|arm64) echo "linux_aarch64.tar.gz" ;;
                *) return 1 ;;
            esac
            ;;
        Darwin)
            case "$arch" in
                x86_64|amd64) echo "macosx_x64.tar.gz" ;;
                arm64|aarch64) echo "macosx_aarch64.tar.gz" ;;
                *) return 1 ;;
            esac
            ;;
        *) return 1 ;;
    esac
}

# Token os/arch de la API de Adoptium para el JRE Temurin 8, vacio donde
# Temurin no publica Java 8 (macOS y Linux x86: alli manda el Zulu plano).
adoptium_suffix() {
    os=$(uname -s 2>/dev/null)
    arch=$(uname -m 2>/dev/null)
    case "$os" in
        Linux)
            case "$arch" in
                x86_64|amd64) echo "linux/x64" ;;
                aarch64|arm64) echo "linux/aarch64" ;;
                *) return 1 ;;
            esac
            ;;
        *) return 1 ;;
    esac
}

# ---- Progreso simple cuando NO hay Java en el sistema ----
# Caso "sin ningun Java": el JAR todavia no puede ejecutarse, asi que su
# ventana de Setup no existe todavia. Aqui un aviso minimo con zenity
# (Linux) u osascript (macOS); sin ellos, silencio como siempre. Cuando
# SI hay algun Java >= 8, este script arranca el JAR y toda la descarga
# la muestra la propia ventana de Setup del JAR (SetupUi, con porcentaje
# y carpeta elegible).
UI_PROG_PID=""
UI_PROG_FIFO=""

ui_progress_start() {
    _text="$1"
    UI_PROG_PID=""
    UI_PROG_FIFO=""
    if command -v zenity >/dev/null 2>&1; then
        UI_PROG_FIFO="$JRE8_CACHE/.ui-$$"
        rm -f "$UI_PROG_FIFO" 2>/dev/null
        mkfifo "$UI_PROG_FIFO" 2>/dev/null || UI_PROG_FIFO=""
        if [ -n "$UI_PROG_FIFO" ]; then
            zenity --progress --pulsate --no-cancel \
                --title="CreadorCraft Adventure - Setup" \
                --text="$_text" < "$UI_PROG_FIFO" >/dev/null 2>&1 &
            UI_PROG_PID=$!
            # Mantener el FIFO abierto: zenity vive hasta que cerramos fd 9.
            exec 9>"$UI_PROG_FIFO" 2>/dev/null || UI_PROG_PID=""
        fi
    elif command -v osascript >/dev/null 2>&1; then
        osascript -e "display dialog \"$_text\" with title \"CreadorCraft Adventure - Setup\" buttons {\"\"} default button \"\" giving up after 600" >/dev/null 2>&1 &
        UI_PROG_PID=$!
    fi
}

ui_progress_stop() {
    [ -n "$UI_PROG_PID" ] || return 0
    exec 9>&- 2>/dev/null
    kill "$UI_PROG_PID" 2>/dev/null
    wait "$UI_PROG_PID" 2>/dev/null
    UI_PROG_PID=""
    [ -n "$UI_PROG_FIFO" ] && rm -f "$UI_PROG_FIFO" 2>/dev/null
    UI_PROG_FIFO=""
    return 0
}

download_jre() {
    suffix=$(platform_suffix) || return 1
    mkdir -p "$JRE8_CACHE" 2>/dev/null || return 1

    # Bloqueo simple entre instancias concurrentes.
    lock="$JRE8_CACHE/.lock"
    tries=0
    while ! mkdir "$lock" 2>/dev/null; do
        if find_cached_java >/dev/null 2>&1; then
            return 0
        fi
        tries=$((tries + 1))
        if [ "$tries" -gt 120 ]; then
            return 1
        fi
        sleep 1
    done

    rc=1
    staging="$JRE8_CACHE/.staging-$$"
    archive="$JRE8_CACHE/.download-$$.tar.gz"
    if find_cached_java >/dev/null 2>&1; then
        rc=0
    else
        ui_progress_start "Descargando Java 8 (~45 MB)...
El juego se abrirá automáticamente al terminar."
        # JRE 8 LIGERO sin JavaFX (el paquete FX lo resuelve el propio
        # JAR): Temurin via Adoptium donde existe, Zulu JRE plano como
        # respaldo (y via unica en macOS y Linux x86). ~40-45 MB.
        base="https://cdn.azul.com/zulu/bin/"
        urls="${CREADORCRAFT_JRE8_URLS:-}"
        if [ -n "$urls" ]; then
            old_ifs=$IFS
            IFS=','
            # shellcheck disable=SC2086
            set -- $urls
            IFS=$old_ifs
        else
            if adoptium_token=$(adoptium_suffix); then
                set -- \
                    "https://api.adoptium.net/v3/binary/latest/8/ga/${adoptium_token}/jre/hotspot/normal/eclipse" \
                    "${base}zulu8.98.0.201-ca-jre8.0.514-${suffix}" \
                    "${base}zulu8.94.0.17-ca-jre8.0.492-${suffix}"
            else
                set -- \
                    "${base}zulu8.98.0.201-ca-jre8.0.514-${suffix}" \
                    "${base}zulu8.94.0.17-ca-jre8.0.492-${suffix}"
            fi
        fi
        for url in "$@"; do
            [ -n "$url" ] || continue
            rm -rf "$staging" "$archive"
            mkdir -p "$staging" || continue
            if ! download_cmd "$url" "$archive"; then
                rm -rf "$staging" "$archive"
                continue
            fi
            # Tamano minimo razonable (un JRE 8 ronda 40-50 MB).
            size=$(wc -c < "$archive" 2>/dev/null | tr -d ' ')
            if [ -z "$size" ] || [ "$size" -lt 1000000 ]; then
                rm -rf "$staging" "$archive"
                continue
            fi
            if ! tar -xzf "$archive" -C "$staging" 2>/dev/null; then
                rm -rf "$staging" "$archive"
                continue
            fi
            java_bin=$(find "$staging" -type f -path '*/bin/java' 2>/dev/null | head -n 1)
            if [ -z "$java_bin" ]; then
                rm -rf "$staging" "$archive"
                continue
            fi
            java_home=$(dirname -- "$(dirname -- "$java_bin")")
            # El JRE ligero (sin FX) va a SU cache (jre8), no a la legada
            # de Zulu FX: DesktopLauncher distingue una de otra.
            mkdir -p "$JRE8_CACHE" 2>/dev/null || true
            rm -rf "$JRE8_DIR"
            if mv "$java_home" "$JRE8_DIR" 2>/dev/null; then
                chmod +x "$JRE8_DIR"/bin/* 2>/dev/null || true
                chmod +x "$JRE8_DIR"/jre/bin/* 2>/dev/null || true
                printf 'ok\n' > "$JRE8_DIR/.ready" 2>/dev/null || true
                if find_cached_java >/dev/null 2>&1; then
                    rc=0
                    rm -rf "$staging" "$archive"
                    break
                fi
            fi
            rm -rf "$staging" "$archive"
        done
        ui_progress_stop
    fi
    rm -rf "$staging" "$archive"
    rmdir "$lock" 2>/dev/null || true
    return "$rc"
}

# 1) Java explicito
JAVA=""
if [ -n "${CREADORCRAFT_JAVA:-}" ] && is_java8plus "$CREADORCRAFT_JAVA"; then
    JAVA="$CREADORCRAFT_JAVA"
fi

# 2) Cache de JavaFX 8 (Zulu FX JRE)
if [ -z "$JAVA" ]; then
    if cached=$(find_cached_java); then
        JAVA="$cached"
    fi
fi

# 3) Java del sistema
if [ -z "$JAVA" ]; then
    sysjava=$(command -v java 2>/dev/null || true)
    if [ -n "$sysjava" ] && is_java8plus "$sysjava"; then
        JAVA="$sysjava"
    fi
fi

# 4) Descarga de JRE Zulu FX 8
if [ -z "$JAVA" ]; then
    if download_jre; then
        if cached=$(find_cached_java); then
            JAVA="$cached"
        fi
    fi
fi

if [ -n "$JAVA" ]; then
    # shellcheck disable=SC2086
    exec "$JAVA" ${CREADORCRAFT_JAVA_OPTS:-} -jar "$JAR" "$@"
fi

# 5) Fallback final: abrir la web oficial sin errores ni dialogos.
if command -v xdg-open >/dev/null 2>&1; then
    xdg-open "$WEB_URL" >/dev/null 2>&1 &
elif command -v open >/dev/null 2>&1; then
    open "$WEB_URL" >/dev/null 2>&1 &
elif command -v gio >/dev/null 2>&1; then
    gio open "$WEB_URL" >/dev/null 2>&1 &
fi
echo "$APP_NAME: no se pudo iniciar Java. Abre $WEB_URL" >&2
exit 0
