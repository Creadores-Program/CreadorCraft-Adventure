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
import javafx.scene.input.KeyCodeCombination;
import javafx.stage.Stage;
import netscape.javascript.JSObject;

public class MainActivity extends Application {
    private static final String URL_BASE = "https://creadores-program.github.io/CreadorCraft-Adventure";

    private DiscordRichPresenceClient discordRpc;
    private DiscordRpcBridge discordRpcBridge;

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

        /* Registro de window.discordRpc en el contexto JS. El listener del
         * LoadWorker se dispara en el JavaFX Application Thread (requisito
         * de JSObject/setMember) y SOLO en SUCCEEDED: con cada recarga la
         * pagina recibe un contexto JS NUEVO, de modo que re-registrar en
         * cada exito NO duplica nada (setMember es una asignacion de
         * propiedad sobre ese contexto; el objeto viejo muere con su
         * contexto). Sin Java/navegador normal, la web detecta la ausencia
         * de discordRpc y hace no-op (14-discord.js). */
        engine.getLoadWorker().stateProperty().addListener((obs, oldState, newState) -> {
            if (newState == Worker.State.SUCCEEDED) {
                try {
                    String loc = engine.getLocation();
                    if (loc != null && loc.startsWith(URL_BASE) && discordRpcBridge != null) {
                        JSObject win = (JSObject) engine.executeScript("window");
                        win.setMember("discordRpc", discordRpcBridge);
                    }
                } catch (Throwable ignored) {
                    /* Sin JSObject disponible: la web sigue sin RPC. */
                }
            }
        });

        String lang = java.util.Locale.getDefault().getLanguage();
        String code = (lang != null && (lang.startsWith("es") || lang.startsWith("pt") || lang.startsWith("it") || lang.startsWith("fr")))
            ? lang.substring(0, 2).toLowerCase(java.util.Locale.US)
            : "en";
        String osName = System.getProperty("os.name", "PC");
        String osArch = System.getProperty("os.arch", "");
        engine.setUserAgent("Mozilla/5.0 (" + osName + (osArch.isEmpty() ? "" : "; " + osArch)
            + "; CreadorCraft Launcher) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Chrome/120.0.0.0 Safari/537.36 CreadorCraftLauncher/1.0 (PC)");

        /* Navegacion externa: solo nuestra web dentro del WebView. */
        engine.locationProperty().addListener((obs, oldUrl, newUrl) -> {
            if (newUrl == null || newUrl.isEmpty() || newUrl.startsWith("about:blank")) {
                return;
            }
            if (!newUrl.startsWith(URL_BASE)) {
                Platform.runLater(() -> {
                    if (oldUrl != null && oldUrl.startsWith(URL_BASE)) {
                        engine.load(oldUrl);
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
        KeyCombination f11 = new KeyCodeCombination(KeyCode.F11);
        scene.getAccelerators().put(f11, new Runnable() {
            @Override
            public void run() {
                stage.setFullScreen(!stage.isFullScreen());
            }
        });

        /* Cierre limpio: la presencia se limpia y el RPC se apaga tanto
         * desde el boton de cerrar de la ventana como de cualquier otra
         * salida (stop() cubre Platform.exit y el cierre de la ultima
         * ventana; close() es idempotente). */
        stage.setOnCloseRequest(event -> {
            shutdownWebView(engine);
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

    @Override
    public void stop() {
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
