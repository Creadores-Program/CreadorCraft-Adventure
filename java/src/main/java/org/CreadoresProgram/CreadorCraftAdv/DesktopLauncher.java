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
 *   <li>Si no (p. ej. Temurin 8 sin JavaFX), busca una copia ya
 *       cacheada en {@code ~/.creadorcraft/javafx-8/} (o en
 *       {@code CREADORCRAFT_JAVAFX_HOME}). Esa copia es un JRE 8 con
 *       JavaFX (Zulu FX) y se relanza el proceso con su binario java,
 *       heredando el classpath actual.</li>
 *   <li>Si no hay copia, descarga el paquete para el SO/arquitectura
 *       actual (URLs configurables con {@code CREADORCRAFT_JAVAFX_URLS},
 *       mirrors por defecto de Azul Zulu FX; Windows x86/x64, Linux
 *       x86/x64/ARM64 y macOS x64/ARM64), verifica tamano/checksum
 *       opcional ({@code CREADORCRAFT_JAVAFX_SHA256}), extrae de forma
 *       limpia y segura, y relanza el proceso.</li>
 *   <li>Si la descarga falla (sin red, SO/arquitectura no soportados),
 *       abre la web oficial en el navegador del sistema y termina sin
 *       excepciones visibles ni hilos colgados.</li>
 * </ol>
 */
public final class DesktopLauncher {

    private static final String WEB_URL =
            "https://creadores-program.github.io/CreadorCraft-Adventure";

    private static final String MAIN_CLASS =
            "org.CreadoresProgram.CreadorCraftAdv.MainActivity";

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

        /* 2) Copia cacheada o configurada de un JDK 8 con JavaFX. */
        File jdkHome = findCachedJdk();
        if (jdkHome == null) {
            /* 3) Descarga y extraccion limpia. */
            jdkHome = downloadAndExtractJdk();
        }
        if (jdkHome != null) {
            if (relaunchWithJdk(jdkHome, args)) {
                return;
            }
        }

        /* 4) Fallback final: navegador del sistema (sin dialogo ni error). */
        openBrowserFallback();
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

    private static File cacheDir() {
        String override = getConfig("CREADORCRAFT_JAVAFX_CACHE", "creadorcraft.javafx.cache");
        File dir = (override != null && !override.isEmpty())
                ? new File(override)
                : new File(new File(System.getProperty("user.home", "."), ".creadorcraft"), "javafx-8");
        return dir;
    }

    private static File findCachedJdk() {
        String explicit = getConfig("CREADORCRAFT_JAVAFX_HOME", "creadorcraft.javafx.home");
        if (explicit != null && !explicit.isEmpty()) {
            File home = new File(explicit);
            if (locateJavaBinary(home) != null) {
                return home;
            }
        }
        File cached = new File(cacheDir(), "jdk");
        if (new File(cached, ".ready").isFile() && locateJavaBinary(cached) != null) {
            return cached;
        }
        return null;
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
                if (!verifyChecksumIfConfigured(archive)) {
                    deleteRecursively(archive);
                    continue;
                }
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
                deleteRecursively(staging);
                deleteRecursively(archive);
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
        urls.add(base + "zulu8.98.0.201-ca-fx-jre8.0.514-" + platform.zuluSuffix());
        urls.add(base + "zulu8.94.0.17-ca-fx-jre8.0.492-" + platform.zuluSuffix());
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

    private static boolean verifyChecksumIfConfigured(File file) {
        String expected = getConfig("CREADORCRAFT_JAVAFX_SHA256", "creadorcraft.javafx.sha256");
        if (expected == null || expected.trim().isEmpty()) {
            return true; /* sin checksum configurado: se valida por tamano + extraccion */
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
        cmd.add("-Dcreadorcraft.javafx.home=" + jdkHome.getAbsolutePath());
        if (!classpath.isEmpty()) {
            cmd.add("-cp");
            cmd.add(classpath);
        }
        cmd.add(MAIN_CLASS);
        if (args != null) {
            cmd.addAll(Arrays.asList(args));
        }
        try {
            ProcessBuilder pb = new ProcessBuilder(cmd);
            pb.inheritIO();
            Process process = pb.start();
            process.waitFor();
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
        WINDOWS_X86("win_i686.zip"),
        WINDOWS_X64("win_x64.zip"),
        MACOS_X64("macosx_x64.tar.gz"),
        MACOS_ARM64("macosx_aarch64.tar.gz"),
        LINUX_X86("linux_i686.tar.gz"),
        LINUX_X64("linux_x64.tar.gz"),
        LINUX_ARM64("linux_aarch64.tar.gz");

        private final String suffix;

        Platform(String suffix) {
            this.suffix = suffix;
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
