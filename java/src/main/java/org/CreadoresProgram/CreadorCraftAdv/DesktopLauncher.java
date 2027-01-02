package org.CreadoresProgram.CreadorCraftAdv;

import java.awt.Desktop;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.Closeable;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.zip.GZIPInputStream;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

/**
 * Lanzador de escritorio (Java 8) SIN referencias directas a JavaFX.
 *
 * <p>Flujo (zero-interface, fallo silencioso):
 * <ol>
 *   <li>Si JavaFX (Application + WebView) ya esta en el runtime actual,
 *       arranca {@link MainActivity} por reflexion.</li>
 *   <li>Cache LEGADO de un Zulu FX completo (javafx-8/jdk, versiones
 *       anteriores del juego): reusarla tal cual, sin re-descargar
 *       nada.</li>
 *   <li>Ruta "micro": si el Java actual ES 8 (Temurin 8, java de
 *       sistema...), basta el PAQUETE FX de CreadorCraft
 *       ({@code ccafx8-<plataforma>.zip}: jfxrt.jar + nativos
 *       recortados, ~55 MB frente a ~106 MB del JRE Zulu FX completo).
 *       Se descarga de la release (URL estable
 *       {@code releases/latest/download/}, configurable con
 *       {@code CREADORCRAFT_FX_URLS}) y se RELANZA EL MISMO java con el
 *       jfxrt.jar en el classpath y los nativos via
 *       {@code -Djava.library.path} — el mismo esquema de la accion de
 *       CI (Temurin 8 + jfxrt externo).</li>
 *   <li>Si el Java actual no es 8 (o no existe): JRE Temurin 8
 *       (~42 MB, API de Adoptium; Zulu JRE plano de respaldo donde
 *       Temurin no publica Java 8 — macOS y Linux x86) y se vuelve al
 *       paso 3.</li>
 *   <li>Ultimo recurso: JRE Zulu FX 8 COMPLETO (~106 MB) como siempre —
 *       cubre redes donde la release no esta accesible pero Azul si.</li>
 *   <li>Si todo falla, abre la web oficial en el navegador del sistema
 *       y termina sin excepciones visibles ni hilos colgados.</li>
 * </ol>
 *
 * <p>PANTALLA DE SETUP ({@link SetupUi}): antes de la primera descarga
 * aparece una ventana "Descargando e Instalando Setup..." — que se va a
 * instalar y con porcentaje de progreso — con la CARPETA donde guardar
 * los runtimes, elegible (p. ej. un SSD externo) y persistida en
 * {@code ~/.creadorcraft/setup.properties}. Cubre Temurin 8, el paquete
 * FX y el Zulu FX completo; sin entorno grafico se degrada a lineas de
 * progreso por consola con el mismo flujo.
 */
public final class DesktopLauncher {

    private static final String WEB_URL =
            "https://creadores-program.github.io/CreadorCraft-Adventure";

    private static final String MAIN_CLASS =
            "org.CreadoresProgram.CreadorCraftAdv.MainActivity";

    /** Clase con la que se RELANZA al verificar FX por classpath externo. */
    private static final String SELF_CLASS =
            DesktopLauncher.class.getName();

    /** URL estable del paquete FX en las releases del repositorio. */
    private static final String FX_BUNDLE_BASE_URL =
            "https://github.com/Creadores-Program/CreadorCraft-Adventure/releases/latest/download/";

    /**
     * Marca de que este proceso YA fue relanzado con el paquete FX (la
     * propiedad la fija relaunchWithFx): si FX sigue sin verse, no hay
     * que reintentar en bucle — al navegador.
     */
    private static final String FX_BUNDLE_PROP = "creadorcraft.fx.bundle";

    private static final String JFX_APP_CLASS = "javafx.application.Application";
    private static final String JFX_WEBVIEW_CLASS = "javafx.scene.web.WebView";

    private static final long MAX_DOWNLOAD_BYTES = 500L * 1024L * 1024L;
    private static final int CONNECT_TIMEOUT_MS = 15000;
    private static final int READ_TIMEOUT_MS = 30000;

    private DesktopLauncher() {
    }

    public static void main(final String[] args) {
        /* 1) JavaFX ya presente en este runtime: arrancar directo. */
        if (isJavaFxAvailable()) {
            try {
                launchMainActivity(args);
                return;
            } catch (Throwable ignored) {
                /* JavaFX incompleto (p. ej. falta WebView): seguir al fallback. */
            }
        }

        /* 2) Ya relanzamos con paquete FX y sigue sin verse: no insistir. */
        if (System.getProperty(FX_BUNDLE_PROP) != null) {
            SetupUi.close();
            openBrowserFallback();
            return;
        }

        /* 3) Cache LEGADO (Zulu FX completo de versiones anteriores):
         *    arranque instantaneo, pero SOLO si no hay paquete FX ya
         *    instalado — el paquete pesa menos en disco y usarlo es lo
         *    que permite reclamar los ~200 MB del Zulu completo. */
        if (findCachedFxBundle() == null) {
            File legacy = findCachedJdk();
            if (legacy != null && relaunchWithJdk(legacy, args)) {
                return;
            }
        }

        /* 4) Java 8 actual sin JavaFX (Temurin 8, java de sistema):
         *    solo hace falta el paquete FX externo (~55 MB). */
        if (isJava8()) {
            File bundle = findCachedFxBundle();
            if (bundle == null) {
                if (!confirmSetup("<html><b>CreadorCraft Adventure</b><br><br>"
                        + "Se va a descargar e instalar el runtime del juego:<br>"
                        + "\u2022 Runtime JavaFX: ~55 MB (hasta ~106 MB si a\u00FAn "
                        + "no hay paquete recortado publicado)<br><br>"
                        + "Se guardar\u00E1 en la carpeta indicada abajo "
                        + "(puedes cambiarla, p. ej. a un disco externo).</html>")) {
                    return;
                }
                SetupUi.beginStep("Descargando runtime JavaFX...", -1L);
                bundle = ensureFxBundle();
            }
            if (bundle != null) {
                SetupUi.close();
                /* El paquete FX verificado hace REDUNDANTE la cache del
                 * Zulu FX completo (~200 MB extraidos) de versiones
                 * anteriores: reclamar el espacio. Solo la nuestra, y
                 * solo si el jugador no la fijo con CREADORCRAFT_JAVAFX_HOME. */
                cleanupLegacyZuluCache();
                if (relaunchWithFx(bundle, args)) {
                    return;
                }
            }
            /* El paquete fallo (sin release accesible, sin red): probar
             * el JRE completo de Zulu mas abajo. */
        } else {
            /* 5) Java moderno (o raro): hacerse con un Java 8 ligero. */
            File jre = findCachedJre8();
            if (jre != null && !runningOn(jre)) {
                SetupUi.close();
                if (relaunchWithJdk(jre, args)) {
                    return; /* dentro sera java 8 -> paso 4 -> paquete FX */
                }
            } else if (jre == null) {
                if (!confirmSetup("<html><b>CreadorCraft Adventure</b><br><br>"
                        + "Se va a descargar e instalar el runtime del juego:<br>"
                        + "\u2022 Java 8 (Temurin): ~42 MB<br>"
                        + "\u2022 Runtime JavaFX: ~55 MB (hasta ~106 MB si a\u00FAn "
                        + "no hay paquete recortado publicado)<br><br>"
                        + "Se guardar\u00E1 en la carpeta indicada abajo "
                        + "(puedes cambiarla, p. ej. a un disco externo).</html>")) {
                    return;
                }
                SetupUi.beginStep("Descargando Java 8 (Temurin)...", -1L);
                jre = ensureTemurin8Jre();
            }
            if (jre != null) {
                SetupUi.close();
                if (relaunchWithJdk(jre, args)) {
                    return;
                }
            }
        }

        /* 6) Ultimo recurso: JRE Zulu FX 8 completo (~106 MB), como
         *    siempre. Cubre el caso "release inaccesible pero Azul no". */
        File jdkHome = findCachedJdk();
        if (jdkHome == null) {
            if (!confirmSetup("<html><b>CreadorCraft Adventure</b><br><br>"
                    + "Se va a descargar e instalar el runtime del juego:<br>"
                    + "\u2022 Java 8 completo con JavaFX: ~106 MB<br><br>"
                    + "Se guardar\u00E1 en la carpeta indicada abajo "
                    + "(puedes cambiarla, p. ej. a un disco externo).</html>")) {
                return;
            }
            SetupUi.beginStep("Descargando Java 8 completo (Zulu FX)...", -1L);
            jdkHome = downloadAndExtractJdk();
        }
        if (jdkHome != null) {
            SetupUi.close();
            if (relaunchWithJdk(jdkHome, args)) {
                return;
            }
        }

        /* 7) Fallback final: navegador del sistema (sin dialogo ni error). */
        SetupUi.close();
        openBrowserFallback();
    }

    /**
     * Dialogo "Descargando e Instalando Setup..." antes de la primera
     * descarga: muestra los componentes y la CARPETA donde guardarlos
     * (elegible; se persiste en ~/.creadorcraft/setup.properties). Una
     * sola confirmacion por proceso: el relevo relanzado hereda la marca
     * creadorcraft.setup.confirmed y solo muestra el progreso.
     *
     * @return false si el jugador cancelo (ya se mostro el aviso con la
     *         URL del navegador).
     */
    private static boolean confirmSetup(String messageHtml) {
        if (!SetupUi.available()) {
            return true; /* headless: como siempre, silencio */
        }
        if (SetupUi.confirmedByParent() || SetupUi.markedConfirmed()) {
            return true;
        }
        SetupUi.Choice choice = SetupUi.confirm(messageHtml, effectiveBaseDir(), WEB_URL);
        if (choice == null) {
            return true; /* la UI no pudo mostrarse: seguir en consola */
        }
        if (!choice.install) {
            return false; /* ya se mostro el aviso con la URL web */
        }
        SetupUi.markConfirmed();
        if (choice.baseChanged && choice.baseDir != null) {
            persistBaseDir(choice.baseDir);
        }
        return true;
    }

    /** Carpeta base efectiva de los runtimes (persistida o por defecto). */
    static File effectiveBaseDir() {
        String persisted = persistedBasePath();
        if (persisted != null && !persisted.isEmpty()) {
            return new File(persisted);
        }
        return new File(System.getProperty("user.home", "."), ".creadorcraft");
    }

    private static File setupPropsFile() {
        return new File(new File(System.getProperty("user.home", "."), ".creadorcraft"),
                "setup.properties");
    }

    private static String persistedBasePath() {
        try {
            File f = setupPropsFile();
            if (!f.isFile()) {
                return null;
            }
            java.util.Properties props = new java.util.Properties();
            java.io.FileInputStream in = new java.io.FileInputStream(f);
            try {
                props.load(in);
            } finally {
                in.close();
            }
            String base = props.getProperty("base");
            return (base != null && !base.trim().isEmpty()) ? base.trim() : null;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void persistBaseDir(File dir) {
        try {
            File f = setupPropsFile();
            File parent = f.getParentFile();
            if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
                return;
            }
            java.util.Properties props = new java.util.Properties();
            props.setProperty("base", dir.getAbsolutePath());
            java.io.FileOutputStream out = new java.io.FileOutputStream(f);
            try {
                props.store(out, "CreadorCraft Adventure - carpeta de runtimes elegida por el jugador");
            } finally {
                out.close();
            }
        } catch (Throwable ignored) {
            /* Sin persistencia: esta ejecucion usa la carpeta igual. */
        }
    }

    /* ================= JavaFX / MainActivity ================= */

    private static boolean isJavaFxAvailable() {
        try {
            ClassLoader cl = DesktopLauncher.class.getClassLoader();
            Class.forName(JFX_APP_CLASS, false, cl);
            Class.forName(JFX_WEBVIEW_CLASS, false, cl);
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static void launchMainActivity(String[] args) throws Exception {
        Class<?> main = Class.forName(MAIN_CLASS);
        java.lang.reflect.Method m = main.getMethod("main", String[].class);
        m.invoke(null, (Object) args);
    }

    /* ================= Cache / configuracion ================= */

    /** Directorio de la cache LEGADA (Zulu FX completo). La carpeta
     *  elegida por el jugador en la pantalla de Setup (persistida en
     *  setup.properties) manda sobre el default; el env/prop explicito
     *  manda sobre todo. */
    private static File cacheDir() {
        String override = getConfig("CREADORCRAFT_JAVAFX_CACHE", "creadorcraft.javafx.cache");
        if (override != null && !override.isEmpty()) {
            return new File(override);
        }
        String persisted = persistedBasePath();
        if (persisted != null && !persisted.isEmpty()) {
            return new File(new File(persisted), "javafx-8");
        }
        return new File(new File(System.getProperty("user.home", "."), ".creadorcraft"), "javafx-8");
    }

    /**
     * Borra la cache LEGADA del Zulu FX completo (~200 MB extraidos)
     * cuando el paquete FX recortado ya esta verificado: era el peso
     * duplicado que veian los jugadores que pasaron por la via antigua.
     * Nunca toca un home fijado por el jugador con
     * CREADORCRAFT_JAVAFX_HOME, y un fallo aqui no interrumpe nada
     * (una version ANTIGUA del juego que la necesitara simplemente la
     * volveria a descargar).
     */
    private static void cleanupLegacyZuluCache() {
        try {
            String explicit = getConfig("CREADORCRAFT_JAVAFX_HOME", "creadorcraft.javafx.home");
            if (explicit != null && !explicit.isEmpty()) {
                return; /* gestionada por el jugador */
            }
            File legacy = new File(cacheDir(), "jdk");
            if (legacy.isDirectory()) {
                deleteRecursively(legacy);
            }
        } catch (Throwable ignored) {
        }
    }

    private static File findCachedJdk() {
        String explicit = getConfig("CREADORCRAFT_JAVAFX_HOME", "creadorcraft.javafx.home");
        if (explicit != null && !explicit.isEmpty()) {
            File home = new File(explicit);
            if (locateJavaBinary(home) != null && hasEmbeddedJfxrt(home)) {
                return home;
            }
        }
        File cached = new File(cacheDir(), "jdk");
        if (new File(cached, ".ready").isFile() && locateJavaBinary(cached) != null
                && hasEmbeddedJfxrt(cached)) {
            return cached;
        }
        return null;
    }

    /**
     * ¿El home es un Java CON JavaFX embebido (Zulu FX / Oracle 8)?
     * La cache legada solo vale si trae su propio jfxrt.jar: relanzar
     * MainActivity sobre un JRE sin FX (p. ej. el ligero de la ruta
     * "micro") moriria con NoClassDefFoundError.
     */
    private static boolean hasEmbeddedJfxrt(File home) {
        if (home == null) {
            return false;
        }
        File[] candidates = new File[] {
                new File(new File(new File(new File(home, "jre"), "lib"), "ext"), "jfxrt.jar"),
                new File(new File(new File(home, "lib"), "ext"), "jfxrt.jar"),
                new File(new File(new File(new File(new File(new File(home, "Contents"), "Home"), "jre"), "lib"), "ext"), "jfxrt.jar")
        };
        for (File candidate : candidates) {
            if (candidate.isFile()) {
                return true;
            }
        }
        return false;
    }

    /* ================= Ruta "micro": paquete FX + Temurin 8 ================= */

    /** ¿El JVM actual es Java 8? (1.8.0_x o estilos "8"). */
    private static boolean isJava8() {
        String v = System.getProperty("java.version", "");
        return v.startsWith("1.8") || v.equals("8") || v.startsWith("8.0");
    }

    /** ¿Estamos YA corriendo sobre ese home? (evita relanzamientos en bucle). */
    private static boolean runningOn(File home) {
        if (home == null) {
            return false;
        }
        try {
            File current = new File(System.getProperty("java.home", ""));
            return current.getCanonicalPath().equals(home.getCanonicalPath());
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** Raiz de los paquetes FX (~/.creadorcraft/fx8, o la carpeta
     *  elegida por el jugador + /fx8). */
    private static File fxCacheDir() {
        String override = getConfig("CREADORCRAFT_FX_HOME", "creadorcraft.fx.home");
        if (override != null && !override.isEmpty()) {
            return new File(override);
        }
        String persisted = persistedBasePath();
        if (persisted != null && !persisted.isEmpty()) {
            return new File(new File(persisted), "fx8");
        }
        return new File(new File(System.getProperty("user.home", "."), ".creadorcraft"), "fx8");
    }

    /** Directorio del paquete FX ya instalado y VERIFICADO, o null. */
    private static File findCachedFxBundle() {
        Platform platform = Platform.detect();
        if (platform == null) {
            return null;
        }
        String explicit = getConfig("CREADORCRAFT_FX_HOME", "creadorcraft.fx.home");
        File dir = (explicit != null && !explicit.isEmpty())
                ? new File(explicit)
                : new File(fxCacheDir(), platform.bundleTag());
        if (isValidFxBundle(dir)) {
            return dir;
        }
        return null;
    }

    /** Un paquete FX valido tiene jfxrt.jar, .ready y los nativos
     *  criticos (glass para la ventana, WebKit para el WebView). */
    private static boolean isValidFxBundle(File dir) {
        if (dir == null || !new File(dir, ".ready").isFile()) {
            return false;
        }
        if (!new File(dir, "jfxrt.jar").isFile()) {
            return false;
        }
        File natives = new File(dir, "natives");
        File[] files = natives.isDirectory() ? natives.listFiles() : null;
        if (files == null || files.length == 0) {
            return false;
        }
        boolean hasGlass = false;
        boolean hasWebKit = false;
        for (File f : files) {
            String n = f.getName().toLowerCase(Locale.ROOT);
            if (n.contains("glass")) {
                hasGlass = true;
            }
            if (n.contains("webkit")) {
                hasWebKit = true;
            }
        }
        return hasGlass && hasWebKit;
    }

    /** URLs del paquete FX: override CREADORCRAFT_FX_URLS o la release. */
    private static List<String> fxBundleUrls(Platform platform) {
        List<String> urls = new ArrayList<String>();
        String override = getConfig("CREADORCRAFT_FX_URLS", "creadorcraft.fx.urls");
        if (override != null) {
            for (String part : override.split(",")) {
                String u = part.trim();
                if (!u.isEmpty()) {
                    urls.add(u);
                }
            }
        }
        if (!urls.isEmpty()) {
            return urls;
        }
        urls.add(FX_BUNDLE_BASE_URL + platform.bundleTag() + ".zip");
        return urls;
    }

    /**
     * Descarga e instala el paquete FX (zip con jfxrt.jar + natives/).
     * Retorna el directorio del bundle listo para usar, o null.
     */
    private static File ensureFxBundle() {
        Platform platform = Platform.detect();
        if (platform == null) {
            return null;
        }
        File cache = fxCacheDir();
        if (!cache.isDirectory() && !cache.mkdirs()) {
            return null;
        }
        Closeable lock = acquireLock(new File(cache, ".lock"));
        if (lock == null) {
            return findCachedFxBundle(); /* otra instancia esta descargando */
        }
        File staging = new File(cache, ".staging-" + System.nanoTime());
        File archive = new File(cache, ".download-" + System.nanoTime() + ".zip");
        File target = new File(cache, platform.bundleTag());
        try {
            File existing = findCachedFxBundle();
            if (existing != null) {
                return existing;
            }
            for (String url : fxBundleUrls(platform)) {
                if (!download(url, archive) || !verifyChecksum(archive, "CREADORCRAFT_FX_SHA256", "creadorcraft.fx.sha256")) {
                    continue;
                }
                SetupUi.installing();
                if (!extractArchive(archive, staging, true)) {
                    deleteRecursively(staging);
                    continue;
                }
                /* Localizar el jfxrt.jar dentro de lo extraido (el zip
                 * lleva un directorio raiz ccafx8-<plataforma>). */
                File extractedRoot = findDirWithFile(staging, "jfxrt.jar");
                if (extractedRoot == null) {
                    deleteRecursively(staging);
                    continue;
                }
                deleteRecursively(target);
                if (!moveIntoPlace(extractedRoot, target)) {
                    deleteRecursively(staging);
                    continue;
                }
                writeMarker(target);
                if (isValidFxBundle(target)) {
                    return target;
                }
                deleteRecursively(target);
            }
            /* Sin bundle publicable (p. ej. todavia NO hay releases con
             * los assets ccafx8): ensamblarlo localmente desde el Zulu
             * FX. Descarga mas grande (~106 MB) pero SOLO UNA vez y sin
             * dejar el JRE completo (~200 MB) en disco. */
            File assembled = assembleFxBundleFromZulu(platform, cache, target);
            if (assembled != null) {
                return assembled;
            }
            return null;
        } catch (Throwable ignored) {
            return null;
        } finally {
            deleteRecursively(staging);
            deleteRecursively(archive);
            closeQuietly(lock);
        }
    }

    /**
     * FALLBACK cuando el paquete FX no esta publicado (el repositorio
     * puede no tener releases todavia): descargar un Zulu FX (los
     * mismos candidatos de la via legada), extraerlo y RECORTARLO al
     * formato del paquete ccafx8 — jfxrt.jar + natives/ con solo los
     * nativos de JavaFX (sin avplugin/ffmpeg: el juego reproduce MP3,
     * que gstreamer-lite decodifica solo). El JRE completo (~200 MB
     * extraidos) se descarta: solo queda el recorte (~157 MB, con el
     * jfxwebkit sin stripar) y las siguientes ejecuciones no descargan
     * nada. Cuando haya un release con los assets ccafx8 (recortados y
     * stripados por el CI, ~55 MB), esa via vuelve a ser la primera.
     */
    private static File assembleFxBundleFromZulu(Platform platform, File cache, File target) {
        File staging = new File(cache, ".assemble-" + System.nanoTime());
        String suffix = platform.isZip() ? ".zip" : ".tar.gz";
        File archive = new File(cache, ".assemble-arc-" + System.nanoTime() + suffix);
        try {
            for (String url : resolveUrls(platform)) {
                SetupUi.beginStep("Descargando runtime JavaFX (espejo completo, solo esta vez)...", -1L);
                if (!download(url, archive)
                        || !verifyChecksum(archive, "CREADORCRAFT_JAVAFX_SHA256", "creadorcraft.javafx.sha256")) {
                    deleteRecursively(archive);
                    continue;
                }
                SetupUi.installing();
                if (!extractArchive(archive, staging, platform.isZip())) {
                    deleteRecursively(staging);
                    deleteRecursively(archive);
                    continue;
                }
                File jfxrtDir = findDirWithFile(staging, "jfxrt.jar");
                File glassFile = findFirstFileNamed(staging, platform.glassNativeName());
                if (jfxrtDir == null || glassFile == null) {
                    deleteRecursively(staging);
                    deleteRecursively(archive);
                    continue;
                }
                deleteRecursively(target);
                File nativesDir = new File(target, "natives");
                if (!nativesDir.mkdirs()) {
                    deleteRecursively(staging);
                    deleteRecursively(archive);
                    continue;
                }
                java.nio.file.Files.copy(
                        new File(jfxrtDir, "jfxrt.jar").toPath(),
                        new File(target, "jfxrt.jar").toPath(),
                        java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                copyFxNatives(glassFile.getParentFile(), nativesDir, platform);
                writeMarker(target);
                deleteRecursively(staging);
                deleteRecursively(archive);
                if (isValidFxBundle(target)) {
                    return target;
                }
                deleteRecursively(target);
            }
            return null;
        } catch (Throwable ignored) {
            return null;
        } finally {
            deleteRecursively(staging);
            deleteRecursively(archive);
        }
    }

    /** Busca recursivamente un archivo por nombre exacto. */
    private static File findFirstFileNamed(File root, String fileName) {
        if (root == null || !root.isDirectory() || fileName == null) {
            return null;
        }
        File[] children = root.listFiles();
        if (children == null) {
            return null;
        }
        for (File child : children) {
            if (child.isDirectory()) {
                File found = findFirstFileNamed(child, fileName);
                if (found != null) {
                    return found;
                }
            } else if (fileName.equals(child.getName())) {
                return child;
            }
        }
        return null;
    }

    /**
     * Copia los nativos de JavaFX del directorio del Zulu al bundle:
     * por extension (.so/.dll/.dylib) excluyendo los avplugin/ffmpeg
     * (contenedores extra que el juego no usa). El resto (glass, prism,
     * decora, fuentes, iio, WebKit, media/gstreamer-lite) se conserva.
     */
    /**
     * Copia SOLO los nativos de JavaFX (el mismo recorte que el job
     * package-fx8 del CI): glass, prism, decora, fuentes, iio, tk,
     * WebKit, media (jfxmedia + gstreamer-lite + fxplugins). Los
     * avplugin/ffmpeg (contenedores extra que el juego no usa) y los
     * nativos del PROPIO JRE (libjvm, libjava, libawt, libattach...)
     * se quedan fuera: el JVM que ejecuta el juego ya trae los suyos,
     * y eran ~35 MB de lastre en el ensamblado local.
     */
    private static void copyFxNatives(File fromDir, File toDir, Platform platform) {
        File[] children = fromDir.listFiles();
        if (children == null) {
            return;
        }
        String ext = platform.isZip() ? ".dll" : (platform == Platform.MACOS_X64 || platform == Platform.MACOS_ARM64 ? ".dylib" : ".so");
        for (File child : children) {
            String name = child.getName();
            if (!child.isFile() || !name.toLowerCase(Locale.ROOT).endsWith(ext)) {
                continue;
            }
            String lower = name.toLowerCase(Locale.ROOT);
            boolean isFxNative =
                    lower.contains("glass") || lower.contains("prism")
                    || lower.contains("decora") || lower.contains("javafx")
                    || lower.contains("jfx") || lower.contains("gstream")
                    || lower.contains("fxplugins");
            if (!isFxNative) {
                continue; /* nativos del JRE (jvm/java/awt/...) o extras */
            }
            try {
                java.nio.file.Files.copy(child.toPath(),
                        new File(toDir, name).toPath(),
                        java.nio.file.StandardCopyOption.REPLACE_EXISTING);
            } catch (Throwable ignored) {
                /* un nativo que no se pueda copiar no debe tumbar el
                 * bundle; isValidFxBundle exige los criticos */
            }
        }
        /* Limpieza de simbolos de depuracion OPORTUNISTA (como el CI):
         * el libjfxwebkit de Azul trae debug_info (148 MB -> ~116 MB).
         * Solo si el comando strip existe (Linux/macOS suelen tenerlo;
         * en Windows no y se conserva tal cual, que funciona igual). */
        if (stripAvailable()) {
            File[] copied = toDir.listFiles();
            if (copied != null) {
                for (File f : copied) {
                    runStripQuietly(f);
                }
            }
        }
    }

    private static volatile Boolean stripCache;

    /** ¿El comando strip esta en el PATH? (se sondea una sola vez) */
    private static boolean stripAvailable() {
        Boolean cached = stripCache;
        if (cached != null) {
            return cached.booleanValue();
        }
        boolean available = false;
        try {
            Process p = new ProcessBuilder("strip", "--version")
                    .redirectErrorStream(true).start();
            available = p.waitFor() == 0;
        } catch (Throwable ignored) {
            available = false;
        }
        stripCache = Boolean.valueOf(available);
        return available;
    }

    /** strip --strip-unneeded sobre un nativo; cualquier fallo se ignora. */
    private static void runStripQuietly(File file) {
        try {
            new ProcessBuilder("strip", "--strip-unneeded", file.getAbsolutePath())
                    .redirectErrorStream(true).start().waitFor();
        } catch (Throwable ignored) {
        }
    }

    /** Primer directorio (profundidad limitada) que contiene el archivo. */
    private static File findDirWithFile(File root, String fileName) {
        if (root == null || !root.isDirectory()) {
            return null;
        }
        if (new File(root, fileName).isFile()) {
            return root;
        }
        File[] children = root.listFiles();
        if (children == null) {
            return null;
        }
        for (File child : children) {
            if (child.isDirectory()) {
                File found = findDirWithFile(child, fileName);
                if (found != null) {
                    return found;
                }
            }
        }
        return null;
    }

    /**
     * Relanza ESTE MISMO java (ya es 8) con el jfxrt.jar del paquete en
     * el classpath y los nativos via -Djava.library.path — el esquema
     * Temurin 8 + JavaFX externo de la accion de CI. El proceso
     * relanzado vuelve a entrar por main(): al ver FX disponible arranca
     * MainActivity; si el paquete estuviera roto, la marca
     * creadorcraft.fx.bundle lleva al fallback del navegador sin bucles.
     */
    private static boolean relaunchWithFx(File bundle, String[] args) {
        File javaHome = new File(System.getProperty("java.home", ""));
        File java = locateJavaBinary(javaHome, true);
        if (java == null) {
            return false;
        }
        String classpath = System.getProperty("java.class.path", "");
        if (classpath.isEmpty()) {
            try {
                File jar = new File(DesktopLauncher.class.getProtectionDomain()
                        .getCodeSource().getLocation().toURI());
                classpath = jar.getAbsolutePath();
            } catch (Throwable ignored) {
                return false;
            }
        }
        File fxJar = new File(bundle, "jfxrt.jar");
        File natives = new File(bundle, "natives");
        List<String> cmd = new ArrayList<String>();
        cmd.add(java.getAbsolutePath());
        cmd.add("-D" + SetupUi.CONFIRM_PROP + "=1");
        cmd.add("-Djava.library.path=" + natives.getAbsolutePath());
        cmd.add("-D" + FX_BUNDLE_PROP + "=" + bundle.getAbsolutePath());
        cmd.add("-cp");
        cmd.add(fxJar.getAbsolutePath() + File.pathSeparator + classpath);
        cmd.add(SELF_CLASS);
        if (args != null) {
            cmd.addAll(Arrays.asList(args));
        }
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.inheritIO();
            Process process = pb.start();
            /* Un relevo que muere AL INSTANTE no arranco nada: con el
             * execvp de glibc, un binario corrupto (o vacio) se ejecuta
             * como script de shell y sale en milisegundos con cualquier
             * codigo — eso NO es el juego corriendo. El relevo legitimo
             * (instalar + jugar) dura minutos; el que abre el navegador
             * y sale tambien se trata como fallo para que el llamador
             * pruebe la siguiente via antes de rendirse. */
            long startedAt = System.currentTimeMillis();
            process.waitFor();
            if (System.currentTimeMillis() - startedAt < 3000L) {
                return false;
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** Raiz del JRE 8 ligero (~/.creadorcraft/jre8). */
    private static File jre8CacheDir() {
        String override = getConfig("CREADORCRAFT_JRE8_HOME", "creadorcraft.jre8.home");
        if (override != null && !override.isEmpty()) {
            return new File(override);
        }
        String persisted = persistedBasePath();
        if (persisted != null && !persisted.isEmpty()) {
            return new File(new File(persisted), "jre8");
        }
        return new File(new File(System.getProperty("user.home", "."), ".creadorcraft"), "jre8");
    }

    /** JRE 8 ligero ya cacheado y verificado, o null. */
    private static File findCachedJre8() {
        File cached = new File(jre8CacheDir(), "jre");
        if (new File(cached, ".ready").isFile() && locateJavaBinary(cached) != null) {
            return cached;
        }
        return null;
    }

    /**
     * JRE 8 ligero para el SO/arquitectura actuales: Temurin (Adoptium,
     * ~42 MB) con Zulu JRE plano de respaldo (~40-45 MB) donde Temurin
     * no publica Java 8 (macOS y Linux x86). SIN JavaFX: el paquete FX
     * se encarga de esa parte.
     */
    private static File ensureTemurin8Jre() {
        Platform platform = Platform.detect();
        if (platform == null) {
            return null;
        }
        File cache = jre8CacheDir();
        if (!cache.isDirectory() && !cache.mkdirs()) {
            return null;
        }
        Closeable lock = acquireLock(new File(cache, ".lock"));
        if (lock == null) {
            return findCachedJre8();
        }
        File staging = new File(cache, ".staging-" + System.nanoTime());
        String suffix = platform.isZip() ? ".zip" : ".tar.gz";
        File archive = new File(cache, ".download-" + System.nanoTime() + suffix);
        File target = new File(cache, "jre");
        try {
            File existing = findCachedJre8();
            if (existing != null) {
                return existing;
            }
            for (String url : temurinUrls(platform)) {
                if (!download(url, archive) || !verifyChecksum(archive, "CREADORCRAFT_JRE8_SHA256", "creadorcraft.jre8.sha256")) {
                    continue;
                }
                SetupUi.installing();
                if (!extractArchive(archive, staging, platform.isZip())) {
                    deleteRecursively(staging);
                    continue;
                }
                File extractedRoot = findRootWithJava(staging);
                if (extractedRoot == null) {
                    deleteRecursively(staging);
                    continue;
                }
                deleteRecursively(target);
                if (!moveIntoPlace(extractedRoot, target)) {
                    deleteRecursively(staging);
                    continue;
                }
                writeMarker(target);
                pruneRuntimeExtras(target);
                if (locateJavaBinary(target) != null) {
                    return target;
                }
                deleteRecursively(target);
            }
            return null;
        } catch (Throwable ignored) {
            return null;
        } finally {
            deleteRecursively(staging);
            deleteRecursively(archive);
            closeQuietly(lock);
        }
    }

    /**
     * URLs del JRE 8 ligero: API estable de Adoptium (latest/ga) y, de
     * respaldo, Zulu JRE plano (sin FX, ~40-45 MB). Temurin 8 no existe
     * para macOS ni Linux x86: alli el respaldo es la via principal.
     */
    private static List<String> temurinUrls(Platform platform) {
        List<String> urls = new ArrayList<String>();
        String override = getConfig("CREADORCRAFT_JRE8_URLS", "creadorcraft.jre8.urls");
        if (override != null) {
            for (String part : override.split(",")) {
                String u = part.trim();
                if (!u.isEmpty()) {
                    urls.add(u);
                }
            }
        }
        if (!urls.isEmpty()) {
            return urls;
        }
        String adoptium = platform.adoptiumToken();
        if (adoptium != null) {
            urls.add("https://api.adoptium.net/v3/binary/latest/8/ga/"
                    + adoptium + "/jre/hotspot/normal/eclipse");
        }
        String base = "https://cdn.azul.com/zulu/bin/";
        urls.add(base + "zulu8.98.0.201-ca-jre8.0.514-" + platform.zuluSuffix());
        urls.add(base + "zulu8.94.0.17-ca-jre8.0.492-" + platform.zuluSuffix());
        return urls;
    }

    private static String getConfig(String envName, String propName) {
        String prop = System.getProperty(propName);
        if (prop != null && !prop.trim().isEmpty()) {
            return prop.trim();
        }
        String env = System.getenv(envName);
        if (env != null && !env.trim().isEmpty()) {
            return env.trim();
        }
        return null;
    }

    /* ================= Descarga / extraccion ================= */

    private static File downloadAndExtractJdk() {
        Platform platform = Platform.detect();
        if (platform == null) {
            return null; /* SO/arquitectura no soportados */
        }
        File cache = cacheDir();
        if (!cache.isDirectory() && !cache.mkdirs()) {
            return null;
        }

        Closeable lock = acquireLock(new File(cache, ".lock"));
        if (lock == null) {
            /* Otra instancia esta descargando: reintentar solo la cache. */
            return findCachedJdk();
        }
        File staging = new File(cache, ".staging-" + System.nanoTime());
        File archive = new File(cache, ".download-" + System.nanoTime() + platform.archiveSuffix());
        try {
            File existing = findCachedJdk();
            if (existing != null) {
                return existing;
            }
            List<String> urls = resolveUrls(platform);
            for (String url : urls) {
                if (!download(url, archive)) {
                    continue;
                }
                if (!verifyChecksum(archive, "CREADORCRAFT_JAVAFX_SHA256", "creadorcraft.javafx.sha256")) {
                    deleteRecursively(archive);
                    continue;
                }
                SetupUi.installing();
                if (!extractArchive(archive, staging, platform.isZip())) {
                    deleteRecursively(staging);
                    deleteRecursively(archive);
                    continue;
                }
                File extractedJdk = findRootWithJava(staging);
                if (extractedJdk == null) {
                    deleteRecursively(staging);
                    deleteRecursively(archive);
                    continue;
                }
                File target = new File(cache, "jdk");
                deleteRecursively(target);
                if (!moveIntoPlace(extractedJdk, target)) {
                    deleteRecursively(staging);
                    deleteRecursively(archive);
                    continue;
                }
                writeMarker(target);
                pruneRuntimeExtras(target);
                deleteRecursively(staging);
                deleteRecursively(archive);
                if (locateJavaBinary(target) != null && hasEmbeddedJfxrt(target)) {
                    return target;
                }
                deleteRecursively(target);
            }
            return null;
        } catch (Throwable ignored) {
            return null;
        } finally {
            deleteRecursively(staging);
            deleteRecursively(archive);
            closeQuietly(lock);
        }
    }

    private static List<String> resolveUrls(Platform platform) {
        List<String> urls = new ArrayList<String>();
        String override = getConfig("CREADORCRAFT_JAVAFX_URLS", "creadorcraft.javafx.urls");
        if (override != null) {
            for (String part : override.split(",")) {
                String u = part.trim();
                if (!u.isEmpty()) {
                    urls.add(u);
                }
            }
        }
        if (!urls.isEmpty()) {
            return urls;
        }
        /* Mirrors por defecto: Azul Zulu FX 8 JRE (JRE 8 con JavaFX embebido).
         * 8.98.0.201 (8u514) es el primario; 8.94.0.17 (8u492) el espejo.
         * Los JRE pesan ~80 MB (frente a ~160 MB del JDK). */
        String base = "https://cdn.azul.com/zulu/bin/";
        /* JRE y luego JDK de dos builds: la extraccion es por contenido
         * (find), asi que ambas variantes sirven; la lista tolera que
         * Azul retire o un borde de CDN 404-e un artefacto concreto
         * (visto en CI con el fx-jre linux_aarch64 de la 8u514). */
        urls.add(base + "zulu8.98.0.201-ca-fx-jre8.0.514-" + platform.zuluSuffix());
        urls.add(base + "zulu8.94.0.17-ca-fx-jre8.0.492-" + platform.zuluSuffix());
        urls.add(base + "zulu8.98.0.201-ca-fx-jdk8.0.514-" + platform.zuluSuffix());
        urls.add(base + "zulu8.94.0.17-ca-fx-jdk8.0.492-" + platform.zuluSuffix());
        return urls;
    }

    private static boolean download(String urlString, File target) {
        InputStream in = null;
        OutputStream out = null;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlString);
            String protocol = url.getProtocol();
            if (!"https".equalsIgnoreCase(protocol) && !"http".equalsIgnoreCase(protocol)) {
                return false;
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(CONNECT_TIMEOUT_MS);
            conn.setReadTimeout(READ_TIMEOUT_MS);
            conn.setRequestProperty("User-Agent", "CreadorCraftLauncher/1.0");
            int code = conn.getResponseCode();
            if (code != HttpURLConnection.HTTP_OK) {
                return false;
            }
            long expected = conn.getContentLengthLong();
            if (expected > MAX_DOWNLOAD_BYTES) {
                return false;
            }
            SetupUi.expectTotal(expected);
            in = new BufferedInputStream(conn.getInputStream(), 65536);
            out = new BufferedOutputStream(new FileOutputStream(target), 65536);
            byte[] buf = new byte[65536];
            long total = 0L;
            int r;
            while ((r = in.read(buf)) != -1) {
                total += r;
                if (total > MAX_DOWNLOAD_BYTES) {
                    return false;
                }
                out.write(buf, 0, r);
                SetupUi.progress(total);
            }
            out.flush();
            if (expected > 0 && total != expected) {
                return false; /* descarga truncada */
            }
            return total > 0;
        } catch (Throwable ignored) {
            return false;
        } finally {
            closeQuietly(in);
            closeQuietly(out);
            if (conn != null) {
                conn.disconnect();
            }
        }
    }

    /**
     * Checksum SHA-256 OPCIONAL de una descarga, por variable de entorno
     * (p. ej. CREADORCRAFT_FX_SHA256 / CREADORCRAFT_JRE8_SHA256). Sin
     * valor configurado se aprueba (la validacion real es tamano +
     * extraccion + verificacion de contenido).
     */
    private static boolean verifyChecksum(File file, String envName, String propName) {
        String expected = getConfig(envName, propName);
        if (expected == null || expected.trim().isEmpty()) {
            return true;
        }
        String exp = expected.trim().toLowerCase(Locale.ROOT);
        if (exp.startsWith("sha256:")) {
            exp = exp.substring("sha256:".length());
        }
        InputStream in = null;
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            in = new BufferedInputStream(new FileInputStream(file), 65536);
            byte[] buf = new byte[65536];
            int r;
            while ((r = in.read(buf)) != -1) {
                digest.update(buf, 0, r);
            }
            byte[] hash = digest.digest();
            StringBuilder sb = new StringBuilder(hash.length * 2);
            for (byte b : hash) {
                sb.append(String.format("%02x", b & 0xff));
            }
            return sb.toString().equals(exp);
        } catch (Throwable ignored) {
            return false;
        } finally {
            closeQuietly(in);
        }
    }

    private static boolean extractArchive(File archive, File targetDir, boolean zip) {
        if (!targetDir.mkdirs() && !targetDir.isDirectory()) {
            return false;
        }
        try {
            if (zip) {
                return extractZip(archive, targetDir);
            }
            return extractTarGz(archive, targetDir);
        } catch (Throwable ignored) {
            return false;
        }
    }

    private static boolean extractZip(File archive, File targetDir) throws IOException {
        ZipInputStream zin = null;
        int entries = 0;
        long totalBytes = 0L;
        try {
            zin = new ZipInputStream(new BufferedInputStream(new FileInputStream(archive), 65536));
            ZipEntry entry;
            byte[] buf = new byte[65536];
            while ((entry = zin.getNextEntry()) != null) {
                if (++entries > 20000) {
                    return false;
                }
                File out = safeChild(targetDir, entry.getName());
                if (out == null) {
                    return false;
                }
                if (entry.isDirectory()) {
                    if (!out.isDirectory() && !out.mkdirs()) {
                        return false;
                    }
                    continue;
                }
                File parent = out.getParentFile();
                if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
                    return false;
                }
                FileOutputStream fos = new FileOutputStream(out);
                try {
                    int r;
                    while ((r = zin.read(buf)) != -1) {
                        totalBytes += r;
                        if (totalBytes > 1024L * 1024L * 1024L) {
                            return false;
                        }
                        fos.write(buf, 0, r);
                    }
                } finally {
                    closeQuietly(fos);
                }
            }
            return entries > 0;
        } finally {
            if (zin != null) {
                try {
                    zin.close();
                } catch (IOException ignored) {
                }
            }
        }
    }

    /** Extractor tar.gz minimo (ustar/gnu) con proteccion contra zip-slip. */
    private static boolean extractTarGz(File archive, File targetDir) throws IOException {
        GZIPInputStream gin = null;
        int entries = 0;
        long totalBytes = 0L;
        try {
            gin = new GZIPInputStream(new BufferedInputStream(new FileInputStream(archive), 65536), 65536);
            byte[] header = new byte[512];
            String longName = null;
            String paxPath = null;
            while (readBlock(gin, header)) {
                if (isZeroBlock(header)) {
                    break;
                }
                String name = cString(header, 0, 100);
                String prefix = cString(header, 345, 155);
                long size = parseOctal(header, 124, 12);
                long mode = parseOctal(header, 100, 8);
                if (size < 0) {
                    return false;
                }
                char type = (char) (header[156] & 0xff);
                if (type == 'x' || type == 'g') {
                    byte[] data = readExact(gin, (int) size);
                    if (data == null) {
                        return false;
                    }
                    skipPadding(gin, size);
                    if (type == 'x') {
                        paxPath = parsePaxPath(data);
                    }
                    continue;
                }
                if (type == 'L') {
                    byte[] data = readExact(gin, (int) size);
                    if (data == null) {
                        return false;
                    }
                    skipPadding(gin, size);
                    longName = cString(data, 0, data.length);
                    continue;
                }
                String effectiveName = name;
                if (longName != null && !longName.isEmpty()) {
                    effectiveName = longName;
                } else if (paxPath != null && !paxPath.isEmpty()) {
                    effectiveName = paxPath;
                } else if (!prefix.isEmpty()) {
                    effectiveName = prefix + "/" + name;
                }
                longName = null;
                paxPath = null;

                boolean isFile = (type == '0' || type == '\0' || type == '7');
                boolean isDir = (type == '5');
                if (!isFile && !isDir) {
                    /* symlinks, hardlinks, dispositivos: se omiten */
                    skipFully(gin, size + paddingFor(size));
                    continue;
                }
                if (++entries > 20000) {
                    return false;
                }
                File out = safeChild(targetDir, effectiveName);
                if (out == null) {
                    return false;
                }
                if (isDir) {
                    if (!out.isDirectory() && !out.mkdirs()) {
                        return false;
                    }
                    if (mode >= 0 && (mode & 0111L) != 0L) {
                        out.setExecutable(true, false);
                    }
                    skipFully(gin, paddingFor(size));
                    continue;
                }
                File parent = out.getParentFile();
                if (parent != null && !parent.isDirectory() && !parent.mkdirs()) {
                    return false;
                }
                if (size > MAX_DOWNLOAD_BYTES) {
                    return false;
                }
                byte[] buf = new byte[8192];
                long remaining = size;
                FileOutputStream fos = new FileOutputStream(out);
                try {
                    while (remaining > 0) {
                        int want = (int) Math.min(buf.length, remaining);
                        int r = gin.read(buf, 0, want);
                        if (r < 0) {
                            return false;
                        }
                        totalBytes += r;
                        if (totalBytes > 1024L * 1024L * 1024L) {
                            return false;
                        }
                        fos.write(buf, 0, r);
                        remaining -= r;
                    }
                } finally {
                    closeQuietly(fos);
                }
                if (mode >= 0 && (mode & 0111L) != 0L) {
                    out.setExecutable(true, false);
                }
                skipFully(gin, paddingFor(size));
            }
            return entries > 0;
        } finally {
            closeQuietly(gin);
        }
    }

    private static boolean readBlock(InputStream in, byte[] block) throws IOException {
        int off = 0;
        while (off < block.length) {
            int r = in.read(block, off, block.length - off);
            if (r < 0) {
                if (off == 0) {
                    return false;
                }
                throw new IOException("tar truncado");
            }
            off += r;
        }
        return true;
    }

    private static boolean isZeroBlock(byte[] block) {
        for (int i = 0; i < 512; i++) {
            if (block[i] != 0) {
                return false;
            }
        }
        return true;
    }

    private static String cString(byte[] data, int off, int len) {
        int end = off;
        int max = Math.min(data.length, off + len);
        while (end < max && data[end] != 0) {
            end++;
        }
        return new String(data, off, end - off, StandardCharsets.UTF_8);
    }

    private static long parseOctal(byte[] data, int off, int len) {
        String s = cString(data, off, len).trim();
        if (s.isEmpty()) {
            return 0L;
        }
        try {
            return Long.parseLong(s, 8);
        } catch (NumberFormatException e) {
            return -1L;
        }
    }

    private static byte[] readExact(InputStream in, int len) throws IOException {
        byte[] data = new byte[len];
        int off = 0;
        while (off < len) {
            int r = in.read(data, off, len - off);
            if (r < 0) {
                return null;
            }
            off += r;
        }
        return data;
    }

    private static long paddingFor(long size) {
        long rem = size % 512L;
        return rem == 0L ? 0L : 512L - rem;
    }

    private static void skipPadding(InputStream in, long size) throws IOException {
        skipFully(in, paddingFor(size));
    }

    private static void skipFully(InputStream in, long count) throws IOException {
        long remaining = count;
        byte[] buf = new byte[4096];
        while (remaining > 0) {
            int r = in.read(buf, 0, (int) Math.min(buf.length, remaining));
            if (r < 0) {
                return;
            }
            remaining -= r;
        }
    }

    private static String parsePaxPath(byte[] data) {
        String text = new String(data, StandardCharsets.UTF_8);
        int i = 0;
        while (i < text.length()) {
            int sp = text.indexOf(' ', i);
            if (sp < 0) {
                break;
            }
            int len;
            try {
                len = Integer.parseInt(text.substring(i, sp));
            } catch (NumberFormatException e) {
                break;
            }
            if (len <= 0 || i + len > text.length()) {
                break;
            }
            String record = text.substring(sp + 1, i + len);
            if (record.endsWith("\n")) {
                record = record.substring(0, record.length() - 1);
            }
            if (record.startsWith("path=")) {
                return record.substring("path=".length());
            }
            i += len;
        }
        return null;
    }

    private static File safeChild(File base, String name) throws IOException {
        if (name == null) {
            return null;
        }
        String normalized = name.replace('\\', '/');
        while (normalized.startsWith("/")) {
            normalized = normalized.substring(1);
        }
        if (normalized.isEmpty()) {
            return base;
        }
        File out = new File(base, normalized);
        String basePath = base.getCanonicalPath();
        String outPath = out.getCanonicalPath();
        if (!outPath.equals(basePath) && !outPath.startsWith(basePath + File.separator)) {
            return null;
        }
        return out;
    }

    private static File findRootWithJava(File dir) {
        if (locateJavaBinary(dir) != null) {
            return dir;
        }
        File[] children = dir.listFiles();
        if (children == null) {
            return null;
        }
        for (File child : children) {
            if (child.isDirectory()) {
                File found = findRootWithJava(child);
                if (found != null) {
                    return found;
                }
            }
        }
        return null;
    }

    private static File locateJavaBinary(File home) {
        return locateJavaBinary(home, false);
    }

    /**
     * Localiza el binario java dentro de un home (JRE, JDK o .app de macOS).
     * En Windows, {@code preferWindowless} elige {@code javaw.exe} para
     * relanzar sin abrir una consola.
     */
    private static File locateJavaBinary(File home, boolean preferWindowless) {
        if (home == null || !home.isDirectory()) {
            return null;
        }
        String[] names;
        if (isWindows()) {
            names = preferWindowless
                    ? new String[] {"javaw.exe", "java.exe"}
                    : new String[] {"java.exe", "javaw.exe"};
        } else {
            names = new String[] {"java"};
        }
        File[] binDirs = new File[] {
                new File(home, "bin"),
                new File(new File(home, "jre"), "bin"),
                new File(new File(new File(home, "Contents"), "Home"), "bin"),
                new File(new File(new File(new File(home, "Contents"), "Home"), "jre"), "bin")
        };
        for (File binDir : binDirs) {
            for (String name : names) {
                File candidate = new File(binDir, name);
                if (candidate.isFile()) {
                    return candidate;
                }
            }
        }
        return null;
    }

    private static boolean moveIntoPlace(File source, File target) {
        try {
            Files.move(source.toPath(), target.toPath(), StandardCopyOption.REPLACE_EXISTING);
            return target.isDirectory();
        } catch (Throwable ignored) {
            return false;
        }
    }

    /**
     * "Java limpio": poda de un runtime recien instalado (Temurin o Zulu
     * FX) — demos, ejemplos, paginas man, src.zip del JDK y los
     * README/.md del tope. Los archivos LEGALES se conservan
     * (LICENSE, COPYRIGHT, NOTICE, THIRD_PARTY*): el juego respeta las
     * licencias y ocupa poco. Nunca toca bin/ ni lib/ del runtime.
     */
    private static void pruneRuntimeExtras(File home) {
        if (home == null || !home.isDirectory()) {
            return;
        }
        try {
            pruneOneLevel(home);
            File jre = new File(home, "jre");
            if (jre.isDirectory()) {
                pruneOneLevel(jre);
            }
        } catch (Throwable ignored) {
            /* la poda es best-effort: si algo falla, el runtime queda
             * con sus extras y funciona exactamente igual */
        }
    }

    private static void pruneOneLevel(File dir) {
        File[] children = dir.listFiles();
        if (children == null) {
            return;
        }
        for (File child : children) {
            String lower = child.getName().toLowerCase(Locale.ROOT);
            if (child.isDirectory()) {
                if (lower.equals("demo") || lower.equals("demos")
                        || lower.equals("sample") || lower.equals("samples")
                        || lower.equals("man") || lower.equals("man_pages")) {
                    deleteRecursively(child);
                }
                continue;
            }
            /* src.zip solo existe en JDKs; los JRE ya vienen limpios. */
            if (lower.equals("src.zip")) {
                deleteRecursively(child);
                continue;
            }
            /* README y .md del tope; NUNCA licencias/avisos. */
            boolean legalish = lower.startsWith("license")
                    || lower.startsWith("copyright")
                    || lower.startsWith("notice")
                    || lower.startsWith("third_party");
            if (!legalish && (lower.endsWith(".md")
                    || lower.startsWith("readme") || lower.equals("authors"))) {
                deleteRecursively(child);
            }
        }
    }

    private static void writeMarker(File dir) {
        FileOutputStream fos = null;
        try {
            fos = new FileOutputStream(new File(dir, ".ready"));
            fos.write("ok\n".getBytes(StandardCharsets.UTF_8));
        } catch (Throwable ignored) {
        } finally {
            closeQuietly(fos);
        }
    }

    /* ================= Relanzamiento ================= */

    private static boolean relaunchWithJdk(File jdkHome, String[] args) {
        /* En Windows, javaw.exe evita abrir una ventana de consola. */
        File java = locateJavaBinary(jdkHome, true);
        if (java == null) {
            return false;
        }
        if (!isWindows() && !java.canExecute()) {
            java.setExecutable(true, false);
        }
        String classpath = System.getProperty("java.class.path", "");
        if (classpath.isEmpty()) {
            try {
                File jar = new File(DesktopLauncher.class.getProtectionDomain()
                        .getCodeSource().getLocation().toURI());
                classpath = jar.getAbsolutePath();
            } catch (Throwable ignored) {
                return false;
            }
        }
        List<String> cmd = new ArrayList<String>();
        cmd.add(java.getAbsolutePath());
        cmd.add("-D" + SetupUi.CONFIRM_PROP + "=1");
        cmd.add("-Dcreadorcraft.javafx.home=" + jdkHome.getAbsolutePath());
        if (!classpath.isEmpty()) {
            cmd.add("-cp");
            cmd.add(classpath);
        }
        /* Re-entrar por DesktopLauncher (NO directamente en MainActivity):
         * este metodo se usa tanto para un Zulu FX (trae su jfxrt en ext y
         * al re-evaluar arranca al momento) como para el JRE 8 LIGERO sin
         * JavaFX, que necesita el paso del paquete FX externo. Lanzar
         * MainActivity aqui sin mas moriria con NoClassDefFoundError en el
         * JRE ligero. */
        cmd.add(SELF_CLASS);
        if (args != null) {
            cmd.addAll(Arrays.asList(args));
        }
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.inheritIO();
            Process process = pb.start();
            /* Un relevo que muere AL INSTANTE no arranco nada: con el
             * execvp de glibc, un binario corrupto (o vacio) se ejecuta
             * como script de shell y sale en milisegundos con cualquier
             * codigo — eso NO es el juego corriendo. El relevo legitimo
             * (instalar + jugar) dura minutos; el que abre el navegador
             * y sale tambien se trata como fallo para que el llamador
             * pruebe la siguiente via antes de rendirse. */
            long startedAt = System.currentTimeMillis();
            process.waitFor();
            if (System.currentTimeMillis() - startedAt < 3000L) {
                return false;
            }
            return true;
        } catch (Throwable ignored) {
            return false;
        }
    }

    /* ================= Fallback final ================= */

    private static void openBrowserFallback() {
        try {
            if (Desktop.isDesktopSupported()
                    && Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) {
                Desktop.getDesktop().browse(URI.create(WEB_URL));
                return;
            }
        } catch (Throwable ignored) {
        }
        /* Sin navegador disponible: aviso minimo, sin dialogos ni hilos. */
        try {
            System.err.println("CreadorCraft Adventure: " + WEB_URL);
        } catch (Throwable ignored) {
        }
    }

    /* ================= Utilidades ================= */

    private static boolean isWindows() {
        return System.getProperty("os.name", "").toLowerCase(Locale.ROOT).contains("win");
    }

    private static Closeable acquireLock(File lockFile) {
        try {
            final java.io.RandomAccessFile raf = new java.io.RandomAccessFile(lockFile, "rw");
            final java.nio.channels.FileLock lock = raf.getChannel().tryLock();
            if (lock == null) {
                closeQuietly(raf);
                return null;
            }
            return new Closeable() {
                @Override
                public void close() throws IOException {
                    try {
                        lock.release();
                    } finally {
                        closeQuietly(raf);
                    }
                }
            };
        } catch (Throwable ignored) {
            return null;
        }
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) {
            return;
        }
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        try {
            file.delete();
        } catch (Throwable ignored) {
        }
    }

    private static void closeQuietly(Closeable c) {
        if (c != null) {
            try {
                c.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private enum Platform {
        WINDOWS_X86("win_i686.zip", "windows-x86", "windows/x86"),
        WINDOWS_X64("win_x64.zip", "windows-x64", "windows/x64"),
        MACOS_X64("macosx_x64.tar.gz", "macos-x64", null),
        MACOS_ARM64("macosx_aarch64.tar.gz", "macos-arm64", null),
        LINUX_X86("linux_i686.tar.gz", "linux-x86", null),
        LINUX_X64("linux_x64.tar.gz", "linux-x64", "linux/x64"),
        LINUX_ARM64("linux_aarch64.tar.gz", "linux-arm64", "linux/aarch64");

        private final String suffix;
        private final String bundleTag;
        private final String adoptiumToken;

        Platform(String suffix, String bundleTag, String adoptiumToken) {
            this.suffix = suffix;
            this.bundleTag = bundleTag;
            this.adoptiumToken = adoptiumToken;
        }

        boolean isZip() {
            return this == WINDOWS_X86 || this == WINDOWS_X64;
        }

        String archiveSuffix() {
            return isZip() ? ".zip" : ".tar.gz";
        }

        String zuluSuffix() {
            return suffix;
        }

        /** Nombre del paquete FX en la release: ccafx8-<tag>.zip. */
        String bundleTag() {
            return "ccafx8-" + bundleTag;
        }

        /**
         * Token os/arch de la API de Adoptium para el JRE Temurin 8, o
         * null donde Temurin no publica Java 8 (macOS y Linux x86: alli
         * manda el Zulu JRE plano de respaldo).
         */
        String adoptiumToken() {
            return adoptiumToken;
        }

        /** Nombre exacto del nativo glass (para localizar el directorio
         *  de nativos dentro de un Zulu extraido). */
        String glassNativeName() {
            switch (this) {
                case WINDOWS_X86:
                case WINDOWS_X64:
                    return "glass.dll";
                case MACOS_X64:
                case MACOS_ARM64:
                    return "libglass.dylib";
                default:
                    return "libglass.so";
            }
        }

        static Platform detect() {
            String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
            String arch = System.getProperty("os.arch", "").toLowerCase(Locale.ROOT);
            boolean x64 = arch.equals("amd64") || arch.equals("x86_64") || arch.equals("x64");
            boolean x86 = arch.equals("x86") || arch.equals("i386") || arch.equals("i486")
                    || arch.equals("i586") || arch.equals("i686");
            boolean arm64 = arch.equals("aarch64") || arch.equals("arm64");
            if (os.contains("win")) {
                if (x64) {
                    return WINDOWS_X64;
                }
                if (x86) {
                    return WINDOWS_X86;
                }
                return null;
            }
            if (os.contains("mac") || os.contains("darwin")) {
                if (x64) {
                    return MACOS_X64;
                }
                if (arm64) {
                    return MACOS_ARM64;
                }
                return null;
            }
            if (os.contains("linux") || os.contains("nix") || os.contains("nux")) {
                if (x64) {
                    return LINUX_X64;
                }
                if (x86) {
                    return LINUX_X86;
                }
                if (arm64) {
                    return LINUX_ARM64;
                }
                return null;
            }
            return null;
        }
    }
}
