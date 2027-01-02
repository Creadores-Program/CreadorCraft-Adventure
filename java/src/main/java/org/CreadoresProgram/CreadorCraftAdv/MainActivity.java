package org.CreadoresProgram.CreadorCraftAdv;

import java.awt.Desktop;
import java.net.URI;
import javafx.application.Application;
import javafx.application.Platform;
import javafx.concurrent.Worker;
import javafx.scene.Scene;
import javafx.scene.paint.Color;
import javafx.scene.web.WebEngine;
import javafx.scene.web.WebView;
import javafx.scene.image.Image;
import javafx.scene.input.KeyCode;
import javafx.scene.input.KeyCombination;
import javafx.scene.input.KeyEvent;
import javafx.stage.Stage;
import netscape.javascript.JSObject;

public class MainActivity extends Application {
    private static final String URL_BASE = "https://creadores-program.github.io/CreadorCraft-Adventure";

    private DiscordRichPresenceClient discordRpc;
    private DiscordRpcBridge discordRpcBridge;
    private DesktopBridge desktopBridge;
    private NativeAudioBridge nativeAudioBridge;

    @Override
    public void start(final Stage stage) throws Exception {
        WebView webView = new WebView();
        final WebEngine engine = webView.getEngine();

        /* Rich Presence de Discord: fallo silencioso si Discord no esta
         * (o no hay transporte); el wrapper arranca igual (zero-interface). */
        try {
            discordRpc = new DiscordRichPresenceClient("1180242084049985577");
            discordRpcBridge = new DiscordRpcBridge(discordRpc);
        } catch (Throwable ignored) {
            discordRpc = null;
            discordRpcBridge = null;
        }

        /* Puente de escritorio (pantalla completa desde la web: el WebView
         * NO implementa la API JS de fullscreen y el boton de la web quedaba
         * muerto; y enlaces externos: los abre el navegador del sistema sin
         * que el WebView navegue) y puente de audio nativo (el WebView de
         * JavaFX 8 no reproduce <audio>/<video>: clic y musica suenan por
         * MediaPlayer). */
        try {
            desktopBridge = new DesktopBridge(stage, new DesktopBridge.ExternalOpener() {
                @Override
                public void open(String url) {
                    openExternalUrl(url);
                }
            });
        } catch (Throwable ignored) {
            desktopBridge = null;
        }
        try {
            nativeAudioBridge = new NativeAudioBridge();
        } catch (Throwable ignored) {
            nativeAudioBridge = null;
        }

        /* Registro de window.discordRpc / ccaDesktop / ccaNativeAudio en el
         * contexto JS. El listener del LoadWorker se dispara en el JavaFX
         * Application Thread (requisito de JSObject/setMember) y SOLO en
         * SUCCEEDED: con cada recarga la pagina recibe un contexto JS
         * NUEVO, de modo que re-registrar en cada exito NO duplica nada
         * (setMember es una asignacion de propiedad sobre ese contexto; el
         * objeto viejo muere con su contexto). Sin Java/navegador normal,
         * la web detecta la ausencia de cada puente y hace no-op. */
        engine.getLoadWorker().stateProperty().addListener((obs, oldState, newState) -> {
            if (newState == Worker.State.SUCCEEDED) {
                try {
                    String loc = engine.getLocation();
                    if (loc != null && loc.startsWith(URL_BASE)) {
                        JSObject win = (JSObject) engine.executeScript("window");
                        if (discordRpcBridge != null) {
                            win.setMember("discordRpc", discordRpcBridge);
                        }
                        if (desktopBridge != null) {
                            win.setMember("ccaDesktop", desktopBridge);
                        }
                        if (nativeAudioBridge != null) {
                            win.setMember("ccaNativeAudio", nativeAudioBridge);
                        }
                    }
                } catch (Throwable ignored) {
                    /* Sin JSObject disponible: la web sigue sin puentes. */
                }
            }
        });

        String lang = java.util.Locale.getDefault().getLanguage();
        final String code = (lang != null && (lang.startsWith("es") || lang.startsWith("pt") || lang.startsWith("it") || lang.startsWith("fr")))
            ? lang.substring(0, 2).toLowerCase(java.util.Locale.US)
            : "en";
        String osName = System.getProperty("os.name", "PC");
        String osArch = System.getProperty("os.arch", "");
        engine.setUserAgent("Mozilla/5.0 (" + osName + (osArch.isEmpty() ? "" : "; " + osArch)
            + "; CreadorCraft Launcher) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Chrome/120.0.0.0 Safari/537.36 CreadorCraftLauncher/1.0 (PC)");

        /* Navegacion externa: solo nuestra web dentro del WebView.
         *
         * La ruta NORMAL es la web: 10-ui.js intercepta el clic del
         * enlace en fase de captura y llama a ccaDesktop.openExternal
         * sin dejar que el WebView navegue (la partida ni se entera).
         * Este listener es la RED DE SEGURIDAD (redirecciones JS,
         * enlaces que escapen al interceptor): ANTES "volvia" con
         * engine.load(oldUrl), una RECARGA completa que reiniciaba el
         * juego de cero (el estado de la partida vive en el documento).
         * Ahora se CANCELA la navegacion en curso: la carga se aborta y
         * el documento actual queda intacto. Solo si la carga externa
         * llego a comprometerse (cancel demasiado tarde) se recupera
         * volviendo a la portada del idioma: alli ya no habia partida
         * que salvar. */
        engine.locationProperty().addListener((obs, oldUrl, newUrl) -> {
            if (newUrl == null || newUrl.isEmpty() || newUrl.startsWith("about:blank")) {
                return;
            }
            if (!newUrl.startsWith(URL_BASE)) {
                Platform.runLater(() -> {
                    try {
                        engine.getLoadWorker().cancel();
                    } catch (Throwable ignored) {
                    }
                    String now = engine.getLocation();
                    if (now != null && !now.startsWith(URL_BASE)
                            && !now.startsWith("about:blank")) {
                        /* Dano ya hecho (la carga se comprometio): al
                         * menos devolver el juego al jugador. */
                        engine.load(URL_BASE + "/" + code);
                    }
                    openExternalUrl(newUrl);
                });
            }
        });

        webView.setStyle("-fx-background-color: #16110B;");
        engine.load(URL_BASE + "/" + code);

        Scene scene = new Scene(webView, 1280, 720, Color.rgb(0x16, 0x11, 0x0B));
        stage.setScene(scene);
        stage.setTitle("CreadorCraft Adventure");
        stage.setFullScreenExitHint("");
        stage.setFullScreen(true);
        stage.setFullScreenExitKeyCombination(KeyCombination.NO_MATCH);

        /* F11: EVENT FILTER a nivel de Scene, no acelerador. El WebView
         * consume los KeyEvent cuando tiene el foco (la pagina recibe el
         * foco al cargar), y entonces los aceleradores de la Scene DEJAN
         * de dispararse: F11 funcionaba a lo sumo la primera vez y despues
         * "no hacia nada". El filtro corre en fase de captura (Window ->
         * Scene -> nodos), SIEMPRE antes de que el WebView se trague el
         * evento, con o sin foco en la pagina. */
        scene.addEventFilter(KeyEvent.KEY_PRESSED, event -> {
            if (event.getCode() == KeyCode.F11) {
                event.consume();
                try {
                    stage.setFullScreen(!stage.isFullScreen());
                } catch (Throwable ignored) {
                }
            }
        });

        /* Cierre limpio: audio liberado, presencia limpiada y RPC apagado
         * tanto desde el boton de cerrar de la ventana como de cualquier
         * otra salida (stop() cubre Platform.exit y el cierre de la ultima
         * ventana; close() es idempotente). */
        stage.setOnCloseRequest(event -> {
            shutdownWebView(engine);
            shutdownAudio();
            shutdownDiscord();
        });
        stage.setMinWidth(800);
        stage.setMinHeight(480);
        try {
            java.io.InputStream icon = getClass().getResourceAsStream("/icon.png");
            if (icon != null) {
                stage.getIcons().add(new Image(icon));
            }
        } catch (Throwable ignored) {
            /* Sin icono empaquetado: la ventana arranca igual. */
        }
        stage.show();
    }

    /** Cancela la carga y suelta el contenido del engine de forma segura. */
    private void shutdownWebView(WebEngine engine) {
        try {
            engine.getLoadWorker().cancel();
            engine.load("about:blank");
        } catch (Throwable ignored) {
        }
    }

    /** Limpia presencia y cierra el RPC (idempotente). */
    private void shutdownDiscord() {
        if (discordRpc != null) {
            try {
                discordRpc.clearPresence();
            } catch (Throwable ignored) {
            }
            try {
                discordRpc.close();
            } catch (Throwable ignored) {
            }
        }
    }

    /** Libera los reproductores del puente de audio (idempotente). */
    private void shutdownAudio() {
        if (nativeAudioBridge != null) {
            try {
                nativeAudioBridge.shutdown();
            } catch (Throwable ignored) {
            }
        }
    }

    @Override
    public void stop() {
        shutdownAudio();
        shutdownDiscord();
    }

    private void openExternalUrl(String url) {
        try {
            URI uri = URI.create(url);
            String scheme = uri.getScheme();
            if (!"http".equalsIgnoreCase(scheme) && !"https".equalsIgnoreCase(scheme)) {
                return;
            }
            if (Desktop.isDesktopSupported() && Desktop.getDesktop().isSupported(Desktop.Action.BROWSE)) {
                Desktop.getDesktop().browse(uri);
            }
        } catch (Exception ignored) {
        }
    }

    public static void main(final String[] args) {
        // Start the application (::start(Stage)) will be called.
        Application.launch(args);
    }
}
