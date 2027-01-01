package org.CreadoresProgram.CreadorCraftAdv;

import android.app.Activity;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.security.KeyChain;
import android.security.KeyChainAliasCallback;
import android.view.View;
import android.view.Window;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.ClientCertRequest;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Locale;

public class MainActivity extends Activity {
    private WebView webView;
    private boolean fullscreenActive = false;
    /* Puente de audio NATIVO expuesto a JS como window.ccaNativeAudio.
     * El WebView de Android < 5 tiene ROTO el pipeline de medios HTML5
     * (<audio> y <video>: play() no suena y no lanza error), asi que el
     * sonido de la web se reproduce con MediaPlayer de Android, que
     * funciona desde API 1 y decodifica OGG/Vorbis de serie. Los .ogg
     * se leen de los assets del APK: el streaming remoto tambien falla
     * en Android < 4.3 (su pila HTTP no soporta SNI, que GitHub Pages
     * exige), asi que local es la unica ruta fiable en esos equipos.
     * Metodos synchronized: JS llama desde el hilo del puente y el
     * ciclo de vida desde el hilo principal. */
    private final NativeAudio nativeAudio = new NativeAudio();
    private static final String URL_BASE = "https://creadores-program.github.io/CreadorCraft-Adventure";
    @Override
    protected void onCreate(Bundle savedInstanceState){
        super.onCreate(savedInstanceState);
        applyFullscreen();
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        setContentView(R.layout.layout_main);
        this.webView = (WebView) findViewById(R.id.webview);
        WebSettings webSettings = webView.getSettings();
        webSettings.setJavaScriptEnabled(true);
        webSettings.setDomStorageEnabled(true);
        webSettings.setDatabaseEnabled(true);
        if(Build.VERSION.SDK_INT <= Build.VERSION_CODES.JELLY_BEAN_MR2){
            webSettings.setDatabasePath(getApplicationContext().getDir("LocalStorageOld", Context.MODE_PRIVATE).getPath());
            /* setAppCachePath/setAppCacheEnabled se eliminaron del SDK
             * de compilacion (API 37); en dispositivos antiguos siguen
             * existiendo, asi que se invocan por reflexion dentro de la
             * propia guarda SDK_INT <= JELLY_BEAN_MR2. */
            try {
                String cachePath = getApplicationContext().getDir("cache", Context.MODE_PRIVATE).getPath();
                WebSettings.class.getMethod("setAppCachePath", String.class)
                    .invoke(webSettings, cachePath);
                WebSettings.class.getMethod("setAppCacheEnabled", Boolean.TYPE)
                    .invoke(webSettings, Boolean.TRUE);
            } catch (Throwable ignored) {}
            webView.setDrawingCacheEnabled(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.HONEYCOMB) {
            webSettings.setAllowContentAccess(true);
            webSettings.setDisplayZoomControls(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN_MR1) {
            webSettings.setMediaPlaybackRequiresUserGesture(false);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            webSettings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
            CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);
        } else {
            CookieManager.getInstance().setAcceptCookie(true);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            webSettings.setDisabledActionModeMenuItems(WebSettings.MENU_ITEM_SHARE | WebSettings.MENU_ITEM_WEB_SEARCH | WebSettings.MENU_ITEM_PROCESS_TEXT);
        }
        webSettings.setCacheMode(WebSettings.LOAD_DEFAULT);
        webSettings.setBuiltInZoomControls(false);
        webSettings.setSupportZoom(false);
        webSettings.setBuiltInZoomControls(false);
        webSettings.setUseWideViewPort(true);
        webSettings.setLoadWithOverviewMode(true);
        webSettings.setSaveFormData(true);
        webView.setInitialScale(0);
        webView.setWebChromeClient(new WebChromeClient());
        webView.setWebViewClient(new WebViewClient(){
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request){
                return handleUrlLoading(view, request.getUrl().toString());
            }
            @SuppressWarnings("deprecation")
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url){
                return handleUrlLoading(view, url);
            }
            private boolean handleUrlLoading(WebView view, String url){
                if(url == null || url.startsWith(URL_BASE)){
                    return false;
                }
                return true;
            }
            @Override
            public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.proceed();
            }
            @Override
            public void onReceivedClientCertRequest(WebView view, final ClientCertRequest request) {
                SslUtils.ClientCredentials credentials = SslUtils.getClientCredentialsFromProvider(request.getHost(), request.getPort());
                if (credentials != null) {
                    request.proceed(credentials.privateKey, credentials.certificateChain);
                    return;
                }
                KeyChain.choosePrivateKeyAlias(
                    MainActivity.this,
                    new KeyChainAliasCallback() {
                        @Override
                        public void alias(String alias) {
                            if (alias == null) {
                                request.cancel();
                                return;
                            }
                            try {
                                PrivateKey privateKey = KeyChain.getPrivateKey(MainActivity.this, alias);
                                X509Certificate[] chain = KeyChain.getCertificateChain(MainActivity.this, alias);
                                request.proceed(privateKey, chain);
                            } catch (Exception e) {
                                request.cancel();
                            }
                        }
                    },
                    request.getKeyTypes(),
                    request.getPrincipals(),
                    request.getHost(),
                    request.getPort(),
                    null
                );
            }
        });
        /* La versión REAL de Android en el UA (nunca una fija): el
         * cliente web la usa para activar el workaround de audio de los
         * WebView antiguos (Android < 5; ver web/src/08-audio.js) y la
         * detección de plataforma del LoginDatapacket. */
        webSettings.setUserAgentString("Mozilla/5.0 (Linux; Android " + Build.VERSION.RELEASE + "; CreadorCraft Launcher) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Mobile Safari/537.36 CreadorCraftLauncher/1.0 (Android)");
        webView.setBackgroundColor(0x16110B);
        /* Puente de audio nativo (window.ccaNativeAudio en JS). En API < 17
         * addJavascriptInterface expone todos los metodos publicos por
         * reflexion: el riesgo clasicamente explotable queda acotado porque
         * este WebView solo carga nuestra web de confianza (el resto de URLs
         * se bloquean en shouldOverrideUrlLoading). */
        webView.addJavascriptInterface(nativeAudio, "ccaNativeAudio");
        String lang = java.util.Locale.getDefault().getLanguage();
        String code = (lang != null && (lang.startsWith("es") || lang.startsWith("pt") || lang.startsWith("it") || lang.startsWith("fr")))
            ? lang.substring(0, 2).toLowerCase(java.util.Locale.US)
            : "en";
        webView.loadUrl(URL_BASE + "/" + code);
    }

    private void applyFullscreen() {
        Window window = getWindow();
        if (window == null) return;

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.HONEYCOMB) {
            requestWindowFeature(Window.FEATURE_NO_TITLE);
            window.setFlags(
                WindowManager.LayoutParams.FLAG_FULLSCREEN,
                WindowManager.LayoutParams.FLAG_FULLSCREEN
            );
            fullscreenActive = true;
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            int flags = View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.JELLY_BEAN) {
                flags |= View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                      | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                      | View.SYSTEM_UI_FLAG_LAYOUT_STABLE;
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                flags |= View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY;
            }
            window.getDecorView().setSystemUiVisibility(flags);

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                WindowManager.LayoutParams lp = window.getAttributes();
                lp.layoutInDisplayCutoutMode =
                    WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
                window.setAttributes(lp);
            }
            fullscreenActive = true;
            return;
        }

        try {
            window.setDecorFitsSystemWindows(false);
            WindowInsetsController controller = window.getInsetsController();
            if (controller != null) {
                controller.hide(WindowInsets.Type.statusBars() | WindowInsets.Type.navigationBars());
                controller.setSystemBarsBehavior(
                    WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                );
            }
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode =
                WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
            fullscreenActive = true;
        } catch (Throwable ignored) {}
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyFullscreen();
        }
    }
    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        }else{
            super.onBackPressed();
        }
    }
    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if(level >= ComponentCallbacks2.TRIM_MEMORY_MODERATE){
            uniLowMem();
        }
    }
    @Override
    public void onLowMemory() {
        super.onLowMemory();
        uniLowMem();
    }

    private void uniLowMem(){
        if (webView != null) {
            webView.clearCache(false);
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.JELLY_BEAN_MR2) {
                webView.freeMemory();
            }
        }
    }
    @Override
    protected void onPause(){
        super.onPause();
        nativeAudio.pauseWithActivity();
        if(this.webView != null){
            webView.pauseTimers();
            if(Build.VERSION.SDK_INT >= Build.VERSION_CODES.HONEYCOMB){
                webView.onPause();
            } else {
              try {
                  Class.forName("android.webkit.WebView")
                      .getMethod("onPause")
                      .invoke(webView);
              } catch (Exception e) {
                  e.printStackTrace();
              }
            }
        }
    }
    @Override
    protected void onResume() {
        super.onResume();
        nativeAudio.resumeWithActivity();
        if(this.webView != null){
            webView.resumeTimers();
            if(Build.VERSION.SDK_INT >= Build.VERSION_CODES.HONEYCOMB){
              webView.onResume();
            } else {
              try {
                  Class.forName("android.webkit.WebView")
                      .getMethod("onResume")
                      .invoke(webView);
              } catch (Exception e) {
                  e.printStackTrace();
              }
            }
        }
    }
    @Override
    protected void onDestroy() {
        nativeAudio.destroyAll();
        if (webView != null) {
            webView.post(new Runnable(){
                @Override
                public void run(){
                    if (webView != null) {
                        webView.destroy();
                        webView = null;
                    }
                }
            });
        }
        super.onDestroy();
    }

    /* ================= Puente de audio nativo (MediaPlayer) =================
     * API JS: hasNativeAudio() | playMusic(vol) | setMusicVolume(vol) |
     *         stopMusic() | playClick(vol)   (vol: 0.0 - 1.0)
     * web/src/08-audio.js los usa con preferencia sobre cualquier medio
     * HTML5; si el puente no existe (navegador/PWA), la web sigue con
     * su propia ruta de <audio>/<video>. */

    private class NativeAudio {

        private MediaPlayer musicPlayer;
        private boolean musicWanted = false;
        private boolean pausedByActivity = false;
        private float musicVolume = 0.65f;

        private float clampVolume(float v) {
            if (!(v > 0f)) { return 0f; }   /* cubre NaN y negativos */
            if (v > 1f) { return 1f; }
            return v;
        }

        /** MediaPlayer nuevo sobre un asset del APK (local: sin red). */
        private MediaPlayer buildFromAssets(String assetPath) throws Exception {
            MediaPlayer mp = new MediaPlayer();
            AssetFileDescriptor afd = getAssets().openFd(assetPath);
            try {
                mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            } finally {
                try { afd.close(); } catch (Throwable ignored) {}
            }
            return mp;
        }

        @JavascriptInterface
        public boolean hasNativeAudio() {
            return true;
        }

        /** Arranca (o retoma) la musica del menu con el volumen dado.
         *  Si ya suena, solo actualiza el volumen (sin reinicio). */
        @JavascriptInterface
        public synchronized void playMusic(float volume) {
            musicVolume = clampVolume(volume);
            musicWanted = true;
            try {
                if (musicPlayer == null) {
                    musicPlayer = buildFromAssets("audio/menu.ogg");
                    musicPlayer.setLooping(true);
                    musicPlayer.setVolume(musicVolume, musicVolume);
                    musicPlayer.prepare();
                    musicPlayer.start();
                } else {
                    musicPlayer.setVolume(musicVolume, musicVolume);
                    if (!musicPlayer.isPlaying()) {
                        musicPlayer.seekTo(0);
                        musicPlayer.start();
                    }
                }
            } catch (Throwable ignored) {
                /* Sin audio nativo: la web quedara en silencio seguro */
                try { if (musicPlayer != null) { musicPlayer.release(); } } catch (Throwable ignored2) {}
                musicPlayer = null;
            }
        }

        @JavascriptInterface
        public synchronized void setMusicVolume(float volume) {
            musicVolume = clampVolume(volume);
            try {
                if (musicPlayer != null) { musicPlayer.setVolume(musicVolume, musicVolume); }
            } catch (Throwable ignored) {}
        }

        /** Detiene y libera la musica (al entrar en juego / silencio). */
        @JavascriptInterface
        public synchronized void stopMusic() {
            musicWanted = false;
            try {
                if (musicPlayer != null) {
                    musicPlayer.stop();
                    musicPlayer.release();
                }
            } catch (Throwable ignored) {}
            musicPlayer = null;
        }

        /** Clic de UI corto; instancia propia que se libera al terminar
         *  (MediaPlayer nativo mezcla musica + clic sin duck). */
        @JavascriptInterface
        public synchronized void playClick(float volume) {
            float v = clampVolume(volume);
            try {
                MediaPlayer click = buildFromAssets("audio/click.ogg");
                click.setVolume(v, v);
                click.prepare();
                click.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                    @Override
                    public void onCompletion(MediaPlayer mp) {
                        try { mp.release(); } catch (Throwable ignored) {}
                    }
                });
                click.start();
            } catch (Throwable ignored) {}
        }

        /* ---- Ciclo de vida (solo Java, no expuestos a JS) ---- */

        void pauseWithActivity() {
            try {
                if (musicPlayer != null && musicPlayer.isPlaying()) {
                    musicPlayer.pause();
                    pausedByActivity = true;
                }
            } catch (Throwable ignored) {}
        }

        void resumeWithActivity() {
            if (!pausedByActivity) { return; }
            pausedByActivity = false;
            try {
                if (musicPlayer != null && musicWanted) { musicPlayer.start(); }
            } catch (Throwable ignored) {}
        }

        void destroyAll() {
            try {
                if (musicPlayer != null) { musicPlayer.release(); }
            } catch (Throwable ignored) {}
            musicPlayer = null;
        }
    }
}
