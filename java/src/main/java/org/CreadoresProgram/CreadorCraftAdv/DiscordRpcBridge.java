package org.CreadoresProgram.CreadorCraftAdv;

/**
 * Puente del Rich Presence de Discord expuesto al WebView como
 * {@code window.discordRpc} (registrado por MainActivity tras SUCCEEDED
 * via JSObject.setMember; ver ahi los detalles del registro).
 *
 * <p>CONTRATO JS (todos los metodos son no-lanzadores: si Discord no
 * esta abierto o el RPC esta deshabilitado, fallan en silencio y la
 * web funciona exactamente igual — filosofia zero-interface):
 * <pre>
 *   discordRpc.isAvailable()              -> boolean  (diagnostico barato)
 *   discordRpc.isConnected()              -> boolean
 *   discordRpc.isEnabled()                -> boolean
 *   discordRpc.setEnabled(boolean)        -> true (desactivar limpia presencia)
 *   discordRpc.clearPresence()            -> true
 *   discordRpc.updateState(estado, detalles, texto, direccion, etiquetaBoton)
 *                                        -> boolean (true = aceptado)
 * </pre>
 *
 * <p>ESTADOS VALIDOS (unicos 3; cualquier otro se rechaza devolviendo
 * false sin tocar Discord):
 * <ol>
 *   <li>{@code menus} — en menus (inicio, configuracion, cuenta o sin
 *       servidor). Ignora direccion y boton: sin invitacion.</li>
 *   <li>{@code official_server} — servidor oficial: boton de invitacion
 *       a la URL base. Ignora direccion.</li>
 *   <li>{@code custom_server} — servidor de comunidad: direccion del
 *       servidor + boton de invitacion a la URL base.</li>
 * </ol>
 *
 * <p>SEGURIDAD Y SANITIZACION:
 * <ul>
 *   <li>La URL del boton NUNCA viene de JS: siempre la URL base oficial
 *       de CreadorCraft Adventure (JS solo aporta la etiqueta).</li>
 *   <li>Todos los textos se recortan a los limites de Discord (128
 *       caracteres para details/state; 32 para la etiqueta del boton) y
 *       se les quitan los caracteres de control.</li>
 *   <li>La direccion del servidor solo se usa en custom_server y solo
 *       si llega no vacia (se anade a la linea de texto; los textos
 *       traducidos los aporta la web, el puente no traduce nada).</li>
 * </ul>
 *
 * <p>THREAD-SAFETY: JS->Java en JavaFX llega por el hilo de la WebEngine
 * o el FX Application Thread; este puente es stateless salvo el
 * timestamp de sesion (solo escritura unica) y delega en
 * {@link DiscordRichPresenceClient}, que es thread-safe (executor de un
 * hilo + atomics).
 */
public final class DiscordRpcBridge {

    public static final String STATE_MENUS = "menus";
    public static final String STATE_OFFICIAL = "official_server";
    public static final String STATE_CUSTOM = "custom_server";

    /** Destino FIJO del boton de invitacion (estados official/custom). */
    private static final String INVITE_URL =
            "https://creadores-program.github.io/CreadorCraft-Adventure";

    /** Texto del asset grande (marca, no se traduce). */
    private static final String BRAND_NAME = "CreadorCraft Adventure";
    /** Asset registrado en el portal de la aplicacion de Discord. */
    private static final String LARGE_IMAGE_KEY = "icon";

    /** Limites oficiales de Discord para campos de actividad. */
    private static final int MAX_LINE = 128;
    private static final int MAX_BUTTON_LABEL = 32;

    private final DiscordRichPresenceClient client;
    private final long sessionStartMs;

    public DiscordRpcBridge(DiscordRichPresenceClient client) {
        this.client = client;
        this.sessionStartMs = System.currentTimeMillis();
    }

    /* ================= API expuesta a JS ================= */

    public boolean isAvailable() {
        return client != null && client.isAvailable();
    }

    public boolean isConnected() {
        return client != null && client.isConnected();
    }

    public boolean isEnabled() {
        return client != null && client.isEnabled();
    }

    /** Activa/desactiva el RPC. Al desactivar limpia la presencia. */
    public boolean setEnabled(boolean enable) {
        if (client == null) {
            return false;
        }
        client.setEnabled(enable);
        return true;
    }

    /** Limpia la actividad actual sin cerrar el cliente. */
    public boolean clearPresence() {
        if (client == null) {
            return false;
        }
        client.clearPresence();
        return true;
    }

    /**
     * Actualiza el estado del Rich Presence.
     *
     * @param state         uno de {@value #STATE_MENUS} / {@value #STATE_OFFICIAL} / {@value #STATE_CUSTOM}
     * @param details       linea principal (traducida por la web; <= 128)
     * @param text          linea secundaria (traducida por la web; <= 128)
     * @param serverAddress DIRECCION del servidor: SOLO se usa en custom_server
     * @param inviteLabel   etiqueta del boton (traducida; solo estados official/custom)
     * @return true si el estado era valido y se despacho; false si se rechazo
     */
    public boolean updateState(String state,
                               String details,
                               String text,
                               String serverAddress,
                               String inviteLabel) {
        if (client == null) {
            return false;
        }
        boolean isMenus = STATE_MENUS.equals(state);
        boolean isOfficial = STATE_OFFICIAL.equals(state);
        boolean isCustom = STATE_CUSTOM.equals(state);
        if (!isMenus && !isOfficial && !isCustom) {
            return false; /* estado no permitido: nada que hacer */
        }

        String safeDetails = sanitize(details, MAX_LINE);
        String safeText = sanitize(text, MAX_LINE);
        String safeAddr = sanitize(serverAddress, MAX_LINE);
        String safeLabel = sanitize(inviteLabel, MAX_BUTTON_LABEL);

        /* Linea secundaria: la direccion SOLO en servidor de comunidad. */
        String stateLine = safeText;
        if (isCustom && !safeAddr.isEmpty()) {
            String joined = (stateLine.isEmpty() ? safeAddr : stateLine + " \u2014 " + safeAddr);
            stateLine = sanitize(joined, MAX_LINE);
        }

        /* Boton de invitacion SOLO en estados de servidor (official/custom)
         * y solo si la web aporta etiqueta. La URL jamas llega de JS. */
        String buttonLabel = null;
        if ((isOfficial || isCustom) && !safeLabel.isEmpty()) {
            buttonLabel = safeLabel;
        }

        Long startSeconds = Long.valueOf(sessionStartMs / 1000L);
        client.updatePresence(
                safeDetails,
                stateLine,
                LARGE_IMAGE_KEY,
                BRAND_NAME,
                startSeconds,
                buttonLabel,
                buttonLabel == null ? null : INVITE_URL
        );
        return true;
    }

    /* ================= Sanitizacion ================= */

    /**
     * null-safe, recorta a max y elimina caracteres de control ISO
     * (en JSON ya se escapan, pero en presencia es mejor no mostrarlos).
     */
    private static String sanitize(String value, int max) {
        if (value == null) {
            return "";
        }
        String v = value.trim();
        if (v.length() > max) {
            v = v.substring(0, max);
        }
        StringBuilder sb = new StringBuilder(v.length());
        for (int i = 0; i < v.length(); i++) {
            char c = v.charAt(i);
            if (c >= 0x20 && c != 0x7F) {
                sb.append(c);
            }
        }
        return sb.toString();
    }
}
