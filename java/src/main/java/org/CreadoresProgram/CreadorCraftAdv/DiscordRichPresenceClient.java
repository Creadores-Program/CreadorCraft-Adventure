package org.CreadoresProgram.CreadorCraftAdv;

import java.io.Closeable;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.lang.reflect.Method;
import java.net.Socket;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.ThreadFactory;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;

public final class DiscordRichPresenceClient implements Closeable {

    /* Opcodes del IPC de Discord (especificacion oficial):
     * 1 = Handshake, 2 = Frame (comandos), 3 = Close. Antes estaban
     * desplazados (0/1/2): el servidor de Discord ignora un handshake
     * con op 0 y la presencia nunca llegaba a mostrarse. */
    private static final int OP_HANDSHAKE = 1;
    private static final int OP_FRAME = 2;
    private static final int OP_CLOSE = 3;

    private final String applicationId;
    private final AtomicBoolean enabled = new AtomicBoolean(true);
    private final AtomicBoolean connected = new AtomicBoolean(false);
    private final AtomicInteger nonceCounter = new AtomicInteger(1);

    private final ExecutorService executor = Executors.newSingleThreadExecutor(new ThreadFactory() {
        @Override
        public Thread newThread(Runnable r) {
            Thread t = new Thread(r, "CreadorCraft-DiscordIPC");
            t.setDaemon(true);
            return t;
        }
    });

    private Transport transport;

    public DiscordRichPresenceClient(String applicationId) {
        if (applicationId == null || applicationId.trim().isEmpty()) {
            throw new IllegalArgumentException("applicationId no puede estar vacio");
        }
        this.applicationId = applicationId.trim();
    }

    public boolean isEnabled() {
        return enabled.get();
    }

    public boolean isConnected() {
        return connected.get();
    }

    /**
     * ¿Podria funcionar el RPC ahora? (diagnostico BARATO: no abre
     * sockets salvo que ya este conectado; en unix solo comprueba que
     * exista algun socket candidato de Discord, en Windows no hay forma
     * barata de sondear pipes y devuelve el estado de habilitacion).
     * El envio real sigue siendo de fallo silencioso.
     */
    public boolean isAvailable() {
        if (!enabled.get()) {
            return false;
        }
        if (connected.get()) {
            return true;
        }
        return hasCandidateTransport();
    }

    private boolean hasCandidateTransport() {
        String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
        if (os.contains("win")) {
            return true; /* sondeo de named pipes no trivial: optimista */
        }
        for (String path : candidateUnixSocketPaths()) {
            if (new File(path).exists()) {
                return true;
            }
        }
        return false;
    }

    /**
     * Activa o desactiva Rich Presence. Si se desactiva, limpia la actividad actual.
     */
    public void setEnabled(boolean enable) {
        enabled.set(enable);
        if (!enable) {
            clearPresence();
        }
    }

    /**
     * Envia o actualiza el Rich Presence de forma asincrona y segura.
     */
    public void updatePresence(final String details,
                               final String state,
                               final String largeImageKey,
                               final String largeImageText,
                               final Long startTimestampSeconds) {
        updatePresence(details, state, largeImageKey, largeImageText,
                startTimestampSeconds, null, null);
    }

    /**
     * Variante con BOTON de invitacion (Discord muestra hasta 2; aqui 1).
     * El cliente RPC ya es thread-safe (executor + atomics), asi que
     * puede llamarse desde cualquier hilo (JavaFX o puente JS).
     */
    public void updatePresence(final String details,
                               final String state,
                               final String largeImageKey,
                               final String largeImageText,
                               final Long startTimestampSeconds,
                               final String buttonLabel,
                               final String buttonUrl) {
        if (!enabled.get()) {
            return;
        }
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (!enabled.get()) {
                    return;
                }
                if (!ensureConnected()) {
                    return;
                }
                String payload = buildSetActivityJson(
                        details, state, largeImageKey, largeImageText,
                        startTimestampSeconds, buttonLabel, buttonUrl
                );
                sendFrame(OP_FRAME, payload);
            }
        });
    }

    /**
     * Limpia la actividad mostrada en Discord sin cerrar el cliente.
     */
    public void clearPresence() {
        executor.execute(new Runnable() {
            @Override
            public void run() {
                if (!connected.get() || transport == null) {
                    return;
                }
                String payload = buildClearActivityJson();
                sendFrame(OP_FRAME, payload);
            }
        });
    }

    /**
     * Desactiva, limpia presencia y cierra el socket IPC.
     */
    public void disable() {
        setEnabled(false);
        executor.execute(new Runnable() {
            @Override
            public void run() {
                disconnectQuietly();
            }
        });
    }

    @Override
    public void close() {
        enabled.set(false);
        disconnectQuietly();
        executor.shutdownNow();
    }

    private synchronized boolean ensureConnected() {
        if (connected.get() && transport != null && transport.isOpen()) {
            return true;
        }
        disconnectQuietly();

        Transport opened = openFirstAvailableTransport();
        if (opened == null) {
            return false;
        }

        this.transport = opened;
        String handshake = "{\"v\":1,\"client_id\":\"" + escapeJson(applicationId) + "\"}";
        if (!sendFrame(OP_HANDSHAKE, handshake)) {
            disconnectQuietly();
            return false;
        }

        // Lectura no bloqueante/rapida opcional para drenar READY si esta disponible
        try {
            if (transport.available() > 0) {
                readFrameHeaderAndDiscard();
            }
        } catch (IOException ignored) {
        }

        connected.set(true);
        return true;
    }

    /**
     * Cierra el transporte de forma segura. Trabaja sobre una referencia
     * LOCAL y anula el campo PRIMERO: sendFrame puede REENTRAR aqui via
     * su catch (disconnectQuietly), y con el patron anterior la
     * reentrada anulaba el campo y el retorno hacia NPE en
     * transport.close() del contexto exterior (reproducido por el arnes
     * E2E contra un servidor que cierra la conexion).
     */
    private synchronized void disconnectQuietly() {
        connected.set(false);
        Transport t = transport;
        transport = null;
        if (t == null) {
            return;
        }
        try {
            sendFrameOn(t, OP_CLOSE, "{}");
        } catch (Throwable ignored) {
        }
        try {
            t.close();
        } catch (Throwable ignored) {
        }
    }

    private synchronized boolean sendFrame(int opcode, String jsonPayload) {
        Transport t = transport;
        if (t == null || !isTransportOpen(t)) {
            return false;
        }
        try {
            sendFrameOn(t, opcode, jsonPayload);
            return true;
        } catch (Throwable e) {
            /* Incluye RuntimeException del socket: la reconexion
             * quedara limpia en el proximo ensureConnected. */
            disconnectQuietly();
            return false;
        }
    }

    /** Escritura cruda sobre un transporte CONCRETO (sin tocar el campo).
     *  El IOException de la escritura lo gestionan los llamadores
     *  (sendFrame reconecta; disconnectQuietly lo ignora). */
    private boolean sendFrameOn(Transport t, int opcode, String jsonPayload)
            throws IOException {
        if (t == null || !isTransportOpen(t)) {
            return false;
        }
        byte[] data = jsonPayload.getBytes(StandardCharsets.UTF_8);
        ByteBuffer header = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN);
        header.putInt(opcode);
        header.putInt(data.length);
        t.write(header.array());
        t.write(data);
        t.flush();
        return true;
    }

    /** isOpen() sin riesgo: un transporte que lanza se trata como cerrado. */
    private static boolean isTransportOpen(Transport t) {
        if (t == null) {
            return false;
        }
        try {
            return t.isOpen();
        } catch (Throwable ignored) {
            return false;
        }
    }

    private void readFrameHeaderAndDiscard() throws IOException {
        byte[] headerBytes = transport.readExact(8);
        ByteBuffer header = ByteBuffer.wrap(headerBytes).order(ByteOrder.LITTLE_ENDIAN);
        header.getInt(); // opcode
        int length = header.getInt();
        if (length > 0 && length < 1024 * 1024) {
            transport.readExact(length);
        }
    }

    private Transport openFirstAvailableTransport() {
        String os = System.getProperty("os.name", "").toLowerCase(Locale.ROOT);
        if (os.contains("win")) {
            for (int i = 0; i < 10; i++) {
                String pipe = "\\\\.\\pipe\\discord-ipc-" + i;
                try {
                    return new WindowsPipeTransport(pipe);
                } catch (IOException ignored) {
                }
            }
            return null;
        }

        if (os.contains("mac") || os.contains("linux") || os.contains("nix") || os.contains("nux")) {
            for (String path : candidateUnixSocketPaths()) {
                File f = new File(path);
                if (!f.exists()) {
                    continue;
                }
                try {
                    return UnixSocketTransport.open(f);
                } catch (Exception ignored) {
                }
            }
        }
        return null;
    }

    private static List<String> candidateUnixSocketPaths() {
        Set<String> dirs = new LinkedHashSet<String>();
        addIfPresent(dirs, System.getenv("XDG_RUNTIME_DIR"));
        addIfPresent(dirs, System.getenv("TMPDIR"));
        dirs.add("/tmp");
        dirs.add("/var/tmp");

        String xdg = System.getenv("XDG_RUNTIME_DIR");
        if (xdg != null && !xdg.isEmpty()) {
            // Flatpak Discord
            dirs.add(join(xdg, "app/com.discordapp.Discord"));
            // Snap Discord (variantes comunes)
            dirs.add(join(xdg, "snap.discord"));
            dirs.add(join(xdg, "snap.discord/.config"));
        }

        List<String> paths = new ArrayList<String>();
        for (String dir : dirs) {
            for (int i = 0; i < 10; i++) {
                paths.add(join(dir, "discord-ipc-" + i));
            }
        }
        return paths;
    }

    private static void addIfPresent(Set<String> set, String value) {
        if (value != null && !value.trim().isEmpty()) {
            set.add(value.trim());
        }
    }

    private static String join(String base, String child) {
        if (base.endsWith("/")) {
            return base + child;
        }
        return base + "/" + child;
    }

    private String buildSetActivityJson(String details,
                                         String state,
                                         String largeImageKey,
                                         String largeImageText,
                                         Long startTimestampSeconds,
                                         String buttonLabel,
                                         String buttonUrl) {
        StringBuilder assets = new StringBuilder();
        if (largeImageKey != null && !largeImageKey.isEmpty()) {
            assets.append("\"large_image\":\"").append(escapeJson(largeImageKey)).append("\"");
            if (largeImageText != null && !largeImageText.isEmpty()) {
                assets.append(",\"large_text\":\"").append(escapeJson(largeImageText)).append("\"");
            }
        }

        StringBuilder activity = new StringBuilder();
        if (details != null && !details.isEmpty()) {
            activity.append("\"details\":\"").append(escapeJson(details)).append("\",");
        }
        if (state != null && !state.isEmpty()) {
            activity.append("\"state\":\"").append(escapeJson(state)).append("\",");
        }
        if (startTimestampSeconds != null) {
            activity.append("\"timestamps\":{\"start\":").append(startTimestampSeconds).append("},");
        }
        if (assets.length() > 0) {
            activity.append("\"assets\":{").append(assets).append("},");
        }
        /* Boton de invitacion (limites de Discord: etiqueta 32 chars;
         * URL solo http/https, ya validada por el puente). */
        if (buttonLabel != null && !buttonLabel.isEmpty()
                && buttonUrl != null && !buttonUrl.isEmpty()) {
            activity.append("\"buttons\":[{\"label\":\"")
                    .append(escapeJson(buttonLabel))
                    .append("\",\"url\":\"")
                    .append(escapeJson(buttonUrl))
                    .append("\"}],");
        }
        if (activity.length() > 0 && activity.charAt(activity.length() - 1) == ',') {
            activity.setLength(activity.length() - 1);
        }

        long pid = guessPid();
        return "{"
                + "\"cmd\":\"SET_ACTIVITY\","
                + "\"args\":{\"pid\":" + pid + ",\"activity\":{" + activity + "}},"
                + "\"nonce\":\"cc-" + nonceCounter.getAndIncrement() + "\""
                + "}";
    }

    private String buildClearActivityJson() {
        long pid = guessPid();
        return "{"
                + "\"cmd\":\"SET_ACTIVITY\","
                + "\"args\":{\"pid\":" + pid + ",\"activity\":null},"
                + "\"nonce\":\"cc-" + nonceCounter.getAndIncrement() + "\""
                + "}";
    }

    private static long guessPid() {
        try {
            String runtimeName = java.lang.management.ManagementFactory.getRuntimeMXBean().getName();
            int at = runtimeName.indexOf('@');
            if (at > 0) {
                return Long.parseLong(runtimeName.substring(0, at));
            }
        } catch (Exception ignored) {
        }
        return 0L;
    }

    private static String escapeJson(String s) {
        if (s == null) {
            return "";
        }
        StringBuilder sb = new StringBuilder(s.length() + 8);
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            switch (c) {
                case '\\': sb.append("\\\\"); break;
                case '"': sb.append("\\\""); break;
                case '\n': sb.append("\\n"); break;
                case '\r': sb.append("\\r"); break;
                case '\t': sb.append("\\t"); break;
                default: sb.append(c); break;
            }
        }
        return sb.toString();
    }

    private interface Transport extends Closeable {
        boolean isOpen();
        int available() throws IOException;
        void write(byte[] bytes) throws IOException;
        void flush() throws IOException;
        byte[] readExact(int length) throws IOException;
    }

    private static final class WindowsPipeTransport implements Transport {
        private final RandomAccessFile pipe;
        private boolean open = true;

        WindowsPipeTransport(String path) throws IOException {
            this.pipe = new RandomAccessFile(path, "rw");
        }

        @Override
        public boolean isOpen() {
            return open;
        }

        @Override
        public int available() {
            return 0;
        }

        @Override
        public void write(byte[] bytes) throws IOException {
            pipe.write(bytes);
        }

        @Override
        public void flush() {
        }

        @Override
        public byte[] readExact(int length) throws IOException {
            byte[] buf = new byte[length];
            pipe.readFully(buf);
            return buf;
        }

        @Override
        public void close() throws IOException {
            open = false;
            pipe.close();
        }
    }

    /**
     * Envoltorio reflexivo para junixsocket (Java 8) en Linux/macOS.
     *
     * <p>junixsocket se empaqueta dentro del JAR (maven-shade, ver pom):
     * sin el, los sockets AF_UNIX no existen en Java 8 y la presencia
     * muere en silencio fuera de Windows. La reflexion tolera las dos
     * API de direccion: {@code AFUNIXSocketAddress.of(File)} (2.4+) y el
     * constructor {@code new AFUNIXSocketAddress(File)} (lineas 2.x
     * anteriores; deprecado pero funcional).
     */
    private static final class UnixSocketTransport implements Transport {
        private final Object afSocket;
        private final InputStream in;
        private final OutputStream out;
        private boolean open = true;

        private UnixSocketTransport(Object afSocket, InputStream in, OutputStream out) {
            this.afSocket = afSocket;
            this.in = in;
            this.out = out;
        }

        static UnixSocketTransport open(File socketFile) throws Exception {
            Class<?> socketClass = Class.forName("org.newsclub.net.unix.AFUNIXSocket");
            Class<?> addrClass = Class.forName("org.newsclub.net.unix.AFUNIXSocketAddress");

            Method newInstance = socketClass.getMethod("newInstance");
            Object socket = newInstance.invoke(null);

            Object address = null;
            try {
                Method ofFile = addrClass.getMethod("of", File.class);
                address = ofFile.invoke(null, socketFile);
            } catch (NoSuchMethodException e) {
                /* junixsocket < 2.4: fabrica por constructor. */
                address = addrClass.getConstructor(File.class).newInstance(socketFile);
            }

            Method connect = socketClass.getMethod("connect", java.net.SocketAddress.class);
            connect.invoke(socket, address);

            InputStream in = (InputStream) socketClass.getMethod("getInputStream").invoke(socket);
            OutputStream out = (OutputStream) socketClass.getMethod("getOutputStream").invoke(socket);
            return new UnixSocketTransport(socket, in, out);
        }

        @Override
        public boolean isOpen() {
            if (!open || !(afSocket instanceof Socket)) {
                return false;
            }
            /* isClosed() del socket junixsocket puede lanzar en estados
             * rotos: cualquier fallo cuenta como cerrado (el llamador
             * reintentara la reconexion). */
            try {
                return !((Socket) afSocket).isClosed();
            } catch (Throwable ignored) {
                return false;
            }
        }

        @Override
        public int available() throws IOException {
            return in.available();
        }

        @Override
        public void write(byte[] bytes) throws IOException {
            out.write(bytes);
        }

        @Override
        public void flush() throws IOException {
            out.flush();
        }

        @Override
        public byte[] readExact(int length) throws IOException {
            byte[] buf = new byte[length];
            int off = 0;
            while (off < length) {
                int r = in.read(buf, off, length - off);
                if (r < 0) {
                    throw new IOException("EOF en Discord IPC");
                }
                off += r;
            }
            return buf;
        }

        @Override
        public void close() throws IOException {
            open = false;
            try {
                Method closeMethod = afSocket.getClass().getMethod("close");
                closeMethod.invoke(afSocket);
            } catch (Exception ignored) {
            }
        }
    }
}
