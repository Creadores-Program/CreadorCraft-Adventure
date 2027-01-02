package org.CreadoresProgram.CreadorCraftAdv;

import java.net.URI;

import javafx.application.Platform;
import javafx.beans.value.ChangeListener;
import javafx.beans.value.ObservableValue;
import javafx.stage.Stage;

/**
 * Puente de escritorio expuesto al WebView como {@code window.ccaDesktop}
 * (registrado por MainActivity tras SUCCEEDED, junto a discordRpc).
 *
 * <p>MOTIVO: el WebView de JavaFX 8 NO implementa la API JS de pantalla
 * completa (requestFullscreen/exitFullscreen no existen), asi que el boton
 * de pantalla completa del cliente web no hacia NADA dentro del wrapper:
 * al salir de pantalla completa y volver a pulsarlo no ocurria nada. Este
 * puente deja que la web controle la pantalla completa de la VENTANA
 * JavaFX de forma segura (la web lo detecta por presencia; en navegadores
 * y Android no existe y todo sigue por la API estandar).
 *
 * <p>CONTRATO JS (todos no-lanzadores):
 * <pre>
 *   ccaDesktop.isFullscreen()      -> boolean (estado ACTUAL de la ventana)
 *   ccaDesktop.setFullscreen(bool) -> true si se acepto el cambio
 *   ccaDesktop.toggleFullscreen()  -> true si se acepto el cambio
 * </pre>
 *
 * <p>THREAD-SAFETY: las llamadas JS->Java pueden llegar por un hilo de la
 * WebEngine, no solo el FX Application Thread. Nunca se toca el Stage
 * directamente desde esos hilos: el estado se refleja en un volatile
 * (actualizado por el listener de fullScreenProperty) y los cambios se
 * despachan con {@link Platform#runLater}. El sondeo de 1 s de la web (que
 * ya refresca el boton) recoge los cambios hechos por F11 o por el
 * gestor de ventanas sin mecanismo extra de notificacion.
 */
public final class DesktopBridge {

    /**
     * Destino de las URLs externas: MainActivity las abre en el
     * navegador del sistema (Desktop.browse).
     */
    public interface ExternalOpener {
        void open(String url);
    }

    private final Stage stage;
    private final ExternalOpener opener;

    /** Estado espejo de stage.fullScreenProperty (lectura desde cualquier hilo). */
    private volatile boolean fullscreen;

    public DesktopBridge(final Stage stage, final ExternalOpener opener) {
        this.stage = stage;
        this.opener = opener;
        this.fullscreen = stage.isFullScreen();
        stage.fullScreenProperty().addListener(new ChangeListener<Boolean>() {
            @Override
            public void changed(ObservableValue<? extends Boolean> obs,
                                Boolean oldVal, Boolean newVal) {
                fullscreen = newVal != null && newVal.booleanValue();
            }
        });
    }

    /* ================= API expuesta a JS ================= */

    public boolean isFullscreen() {
        return fullscreen;
    }

    /** Entra (true) o sale (false) de pantalla completa. */
    public boolean setFullscreen(final boolean enable) {
        if (stage == null) {
            return false;
        }
        runOnFx(new Runnable() {
            @Override
            public void run() {
                try {
                    stage.setFullScreen(enable);
                } catch (Throwable ignored) {
                    /* Sin permiso/soporte: la ventana queda como estaba. */
                }
            }
        });
        return true;
    }

    /** Conmuta la pantalla completa (boton de la web). */
    public boolean toggleFullscreen() {
        if (stage == null) {
            return false;
        }
        runOnFx(new Runnable() {
            @Override
            public void run() {
                try {
                    stage.setFullScreen(!stage.isFullScreen());
                } catch (Throwable ignored) {
                }
            }
        });
        return true;
    }

    /**
     * Abre un enlace externo en el navegador del sistema. La web
     * intercepta los clics en enlaces externos y llama aqui: el WebView
     * NO navega y la partida sigue viva (antes la navegacion abortaba
     * en Java con una RECARGA de la pagina que perdia el juego).
     *
     * <p>Seguridad: la superficie expuesta a JS se valida sola — solo
     * http/https (nunca file:, jar: ni otros esquemas), aunque la URL
     * solo pueda venir de un atributo href de la propia pagina.
     */
    public boolean openExternal(final String url) {
        if (opener == null || url == null || url.isEmpty()) {
            return false;
        }
        try {
            URI uri = URI.create(url);
            String scheme = uri.getScheme();
            if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
                return false;
            }
        } catch (RuntimeException ignored) {
            return false;
        }
        runOnFx(new Runnable() {
            @Override
            public void run() {
                opener.open(url);
            }
        });
        return true;
    }

    /** runLater seguro incluso si se llama desde el propio hilo FX. */
    private static void runOnFx(Runnable r) {
        try {
            if (Platform.isFxApplicationThread()) {
                r.run();
            } else {
                Platform.runLater(r);
            }
        } catch (Throwable ignored) {
            /* Toolkit no inicializado: no hay nada que conmutar. */
        }
    }
}
