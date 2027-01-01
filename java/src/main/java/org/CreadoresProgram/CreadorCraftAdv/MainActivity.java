package org.CreadoresProgram.CreadorCraftAdv;

import java.awt.Desktop;
import java.net.URI;
import javafx.application.Application;
import javafx.application.Platform;
import javafx.scene.paint.Color;
import javafx.scene.Scene;
import javafx.scene.web.WebEngine;
import javafx.scene.web.WebView;
import javafx.scene.image.Image;
import javafx.scene.input.KeyCode;
import javafx.scene.input.KeyCombination;
import javafx.scene.input.KeyCodeCombination;
import javafx.stage.Stage;

public class MainActivity extends Application {
    private static final String URL_BASE = "https://creadores-program.github.io/CreadorCraft-Adventure";

    @Override
    public void start(final Stage stage) throws Exception {
        WebView webView = new WebView();
        final WebEngine engine = webView.getEngine();
        final DiscordRichPresenceClient discordRpc = new DiscordRichPresenceClient("1180242084049985577");
        String lang = java.util.Locale.getDefault().getLanguage();
        String code = (lang != null && (lang.startsWith("es") || lang.startsWith("pt") || lang.startsWith("it") || lang.startsWith("fr")))
            ? lang.substring(0, 2).toLowerCase(java.util.Locale.US)
            : "en";
        String osName = System.getProperty("os.name", "PC");
        String osArch = System.getProperty("os.arch", "");
        engine.setUserAgent("Mozilla/5.0 (" + osName + (osArch.isEmpty() ? "" : "; " + osArch)
            + "; CreadorCraft Launcher) AppleWebKit/537.36 (KHTML, like Gecko) "
            + "Chrome/120.0.0.0 Safari/537.36 CreadorCraftLauncher/1.0 (PC)");
        engine.locationProperty().addListener((obs, oldUrl, newUrl) -> {
                if (newUrl == null || newUrl.isEmpty() || newUrl.startsWith("about:blank")) {
                    return;
                }
                if (!newUrl.startsWith(BASE_URL)) {
                    Platform.runLater(() -> {
                    if (oldUrl != null && oldUrl.startsWith(BASE_URL)) {
                        engine.load(oldUrl);
                    }
                    openExternalUrl(newUrl);
                });
            }
        });
        webView.setStyle("-fx-background-color: #16110B;");
        webView.load(URL_BASE + "/" + code);
        stage.setScene(new Scene(webView, 1280, 720, Color.rgb(0x16, 0x11, 0x0B)));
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
        stage.setOnCloseRequest(event -> {
            engine.getLoadWorker().cancel();
            engine.load(null);
            if(discordRpc != null){
                discordRpc.close();
            }
        });
        stage.setMinWidth(800);
        stage.setMinHeight(480);
        stage.getIcons().add(
            new Image(getClass().getResourceAsStream("/icon.png"))
        );
        stage.show();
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
