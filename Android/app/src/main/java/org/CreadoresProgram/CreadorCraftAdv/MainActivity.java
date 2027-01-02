package org.CreadoresProgram.CreadorCraftAdv;

import android.app.Activity;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.net.http.SslError;
import android.net.Uri;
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

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.conscrypt.Conscrypt;

import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.HashSet;
import java.util.Locale;

import javax.net.ssl.HttpsURLConnection;
import javax.net.ssl.SSLContext;
import javax.net.ssl.SSLSocketFactory;

public class MainActivity extends Activity {
    private WebView webView;
    private boolean fullscreenActive = false;
    /* Puente de audio NATIVO expuesto a JS como window.ccaNativeAudio.
     * El WebView de Android < 5 tiene ROTO el pipeline de medios HTML5
     * (<audio> y <video>: play() no suena y no lanza error), asi que el
     * sonido se reproduce con MediaPlayer de Android (API 1+,
     * decodifica OGG/Vorbis de serie).
     *
     * El audio se DESCARGA DE LA WEB como una API: JS pasa la URL
     * absoluta del .ogg (p. ej. https://.../assets/audio/menu.ogg?v=1),
     * el puente la baja con HttpURLConnection, la cachea en el cache de
     * la app y reproduce el ARCHIVO ya descargado. El sonido vive en la
     * web: cambiarlo = actualizar el archivo/subir la version ?v=2 del
     * cliente web, SIN reconstruir el APK. Cache por URL: una version
     * nueva de la URL es una descarga nueva.
     * Metodos synchronized: JS llama desde el hilo del puente y el
     * ciclo de vida desde el hilo principal; las descargas van a un
     * Executor de un solo hilo para no bloquear nunca a JS. */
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
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                try{
                    MainActivity.this.startActivity(intent);
                }catch(Exception e){}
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

    /* ================= Puente de audio nativo (MediaPlayer + red) ============
     * API JS (window.ccaNativeAudio):
     *   int preload(url)         1 = listo o descarga en cola | 0 = fallo
     *   int playMusic(url, vol)  1 = sonando | 2 = descargando (autoarranca
     *                             al terminar) | 0 = fallo inmediato
     *   int musicStatus()        2 = activo | 1 = cacheado | 0 = nada
     *   void setMusicVolume(vol) | void stopMusic()
     *   int playClick(url, vol)  1 = sonó | 2 = descargando | 0 = fallo
     * (vol: 0.0 - 1.0). JS decide la URL (versionada con ?v=): ver
     * web/src/08-audio.js y CCAW_CONFIG. */

    private class NativeAudio {

        /* Descargas en serie, fuera del hilo del puente: JS nunca se
         * bloquea (menu.ogg son ~3.5 MB). */
        private final java.util.concurrent.ExecutorService io =
            java.util.concurrent.Executors.newSingleThreadExecutor();

        private MediaPlayer musicPlayer;
        private boolean musicWanted = false;
        private boolean pausedByActivity = false;
        private float musicVolume = 0.65f;
        private String musicUrl = "";
        /* Fabrica SSL de Conscrypt (fijada EXPLICITAMENTE en cada
         * conexion: ver sslFactory) y descargas en curso, para no
         * re-encolar el mismo archivo (menu.ogg ~3.5 MB). */
        private SSLSocketFactory tlsFactory;
        private final HashSet<String> inflight = new HashSet<String>();

        private float clampVolume(float v) {
            if (!(v > 0f)) { return 0f; }   /* cubre NaN y negativos */
            if (v > 1f) { return 1f; }
            return v;
        }

        /* ---------- TLS de Conscrypt para las descargas ----------
         * La pila HTTP por defecto de Android < 5 NO puede hablar con
         * GitHub Pages: sin TLS 1.2 habilitado (recien por defecto en
         * Android 5) y sin SNI (ausente hasta ~4.2). El WebView carga
         * la pagina porque usa su propia pila, pero la descarga nativa
         * moriria en el handshake. Conscrypt (AAR incluido, API 9+)
         * aporta TLS 1.2/1.3 + SNI. La instalacion global del proveedor
         * (CreadorCraftAdvApp) NO siempre es respetada por el
         * HttpsURLConnection de esos Androides, asi que la fabrica se
         * fija EXPLICITAMENTE en cada conexion. Respaldo: fabrica por
         * defecto (Android 5+ no necesita ninguna de las dos cosas). */
        private SSLSocketFactory sslFactory() {
            if (tlsFactory != null) { return tlsFactory; }
            try {
                SSLContext ctx = SSLContext.getInstance("TLS", Conscrypt.newProvider());
                ctx.init(null, null, null);   /* trust: CAs del sistema */
                tlsFactory = ctx.getSocketFactory();
            } catch (Throwable t) {
                try { tlsFactory = HttpsURLConnection.getDefaultSSLSocketFactory(); }
                catch (Throwable t2) { tlsFactory = null; }
            }
            return tlsFactory;
        }

        /* ---------- Descargas sin duplicar ---------- */

        private synchronized boolean markInflight(String url) { return inflight.add(url); }
        private synchronized void unmarkInflight(String url) { inflight.remove(url); }
        private synchronized boolean isInflight(String url) { return inflight.contains(url); }

        /** Encola (una sola vez por URL) la descarga y decide al terminar
         *  segun el modo: PRELOAD nada, MUSIC autoarranca, CLICK suena. */
        private void downloadAsync(final String url, final File f, final int mode, final float vol) {
            if (f == null) { return; }
            io.execute(new Runnable() {
                @Override
                public void run() {
                    if (isCached(f)) { afterDownload(url, f, mode, vol); return; }
                    if (!markInflight(url)) { return; }   /* otra tarea ya la descarga */
                    try { downloadTo(url, f); } finally { unmarkInflight(url); }
                    afterDownload(url, f, mode, vol);
                }
            });
        }

        private void afterDownload(String url, File f, int mode, float vol) {
            if (!isCached(f)) { return; }
            if (mode == 1) { maybeStartMusic(url, f); }
            else if (mode == 2) { playClickFileSync(f, vol); }
            else if (url.equals(musicUrl)) {
                /* Era un PRELOAD de la musica y startMenuMusic llego
                 * mientras descargaba: arrancar si sigue pedida. */
                maybeStartMusic(url, f);
            }
        }

        /* ---------- Cache: archivo por URL (version incluida) ---------- */

        private File fileFor(String url) {
            try {
                File dir = new File(getCacheDir(), "audio");
                if (!dir.exists()) { dir.mkdirs(); }
                String base = url;
                int slash = base.lastIndexOf('/');
                if (slash >= 0) { base = base.substring(slash + 1); }
                StringBuilder sb = new StringBuilder();
                int i, n = base.length();
                char c;
                for (i = 0; i < n; i++) {
                    c = base.charAt(i);
                    if (Character.isLetterOrDigit(c) || c == '.' || c == '-' || c == '_') {
                        sb.append(c);
                    } else {
                        sb.append('_');
                    }
                }
                String name = sb.toString();
                if (name.length() > 40) { name = name.substring(name.length() - 40); }
                return new File(dir, name + "_" + Integer.toHexString(url.hashCode()));
            } catch (Throwable t) {
                return null;
            }
        }

        private boolean isCached(File f) {
            return f != null && f.exists() && f.length() > 0;
        }

        /** Descarga HTTP del .ogg a un .tmp y renombre atomico. */
        private boolean downloadTo(String url, File out) {
            InputStream in = null;
            FileOutputStream fos = null;
            HttpURLConnection conn = null;
            try {
                conn = (HttpURLConnection) new URL(url).openConnection();
                if (conn instanceof HttpsURLConnection) {
                    SSLSocketFactory f = sslFactory();
                    if (f != null) { ((HttpsURLConnection) conn).setSSLSocketFactory(f); }
                }
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(15000);
                conn.setReadTimeout(60000);
                int code = conn.getResponseCode();
                if (code < 200 || code >= 300) { return false; }
                in = conn.getInputStream();
                File tmp = new File(out.getParentFile(), out.getName() + ".tmp");
                fos = new FileOutputStream(tmp);
                byte[] buf = new byte[8192];
                int n;
                while ((n = in.read(buf)) > 0) { fos.write(buf, 0, n); }
                fos.close();
                fos = null;
                if (tmp.length() == 0) { tmp.delete(); return false; }
                if (out.exists()) { out.delete(); }
                return tmp.renameTo(out);
            } catch (Throwable t) {
                return false;
            } finally {
                try { if (fos != null) { fos.close(); } } catch (Throwable ignored) {}
                try { if (in != null) { in.close(); } } catch (Throwable ignored) {}
                try { if (conn != null) { conn.disconnect(); } } catch (Throwable ignored) {}
            }
        }

        /** Reproduce un archivo LOCAL ya descargado. */
        private MediaPlayer playFile(File f, boolean loop, float vol) throws Exception {
            MediaPlayer mp = new MediaPlayer();
            FileInputStream fis = new FileInputStream(f);
            try {
                mp.setDataSource(fis.getFD());
            } finally {
                try { fis.close(); } catch (Throwable ignored) {}
            }
            mp.setLooping(loop);
            mp.setVolume(vol, vol);
            mp.prepare();
            mp.start();
            return mp;
        }

        private void releaseMusic() {
            try { if (musicPlayer != null) { musicPlayer.stop(); } } catch (Throwable ignored) {}
            try { if (musicPlayer != null) { musicPlayer.release(); } } catch (Throwable ignored) {}
            musicPlayer = null;
        }

        private void startMusic(File f) {
            releaseMusic();
            try {
                musicPlayer = playFile(f, true, musicVolume);
            } catch (Throwable t) {
                releaseMusic();
            }
        }

        /** Solo desde el hilo de descarga: arranca si sigue pedido
         *  y la URL no cambio mientras tanto. */
        private synchronized void maybeStartMusic(String url, File f) {
            if (!musicWanted || !url.equals(musicUrl)) { return; }
            startMusic(f);
        }

        /* ---------- API expuesta a JS (JavascriptInterface) ---------- */

        /** Calienta el cache (JS lo usa para el clic pequeno y para
         *  arrancar la musica durante el splash). */
        @JavascriptInterface
        public synchronized int preload(String url) {
            String u = url == null ? "" : url;
            File f = fileFor(u);
            if (isCached(f)) { return 1; }
            try {
                downloadAsync(u, f, 0, 0f);
                return 1;
            } catch (Throwable t) {
                return 0;
            }
        }

        @JavascriptInterface
        public synchronized int playMusic(String url, float volume) {
            musicVolume = clampVolume(volume);
            musicWanted = true;
            String u = url == null ? "" : url;
            File f = fileFor(u);

            /* IDEMPOTENCIA — critico: el JS llama a playMusic() cada vez
             * que se muestra una pantalla de menú (show() de 10-ui.js) y
             * cada clic de botón navega entre ellas; recrear el
             * MediaPlayer REINICIARIA la musica DESDE EL INICIO en cada
             * clic (bug visto en el cliente nativo). Con el MISMO URL:
             * si ya suena, solo se sincroniza el volumen; si esta pausada
             * (p. ej. onPause de la Activity), se retoma DONDE IBA sin
             * recrear. Solo se recrea si cambia la URL o el player esta
             * ausente/roto. */
            boolean sameUrl = u.equals(musicUrl);
            musicUrl = u;
            if (musicPlayer != null && sameUrl) {
                try { musicPlayer.setVolume(musicVolume, musicVolume); } catch (Throwable ignored) {}
                boolean playing = false;
                try { playing = musicPlayer.isPlaying(); } catch (Throwable ignored) {}
                if (playing) { return 1; }
                try { musicPlayer.start(); return 1; } catch (Throwable ignored) {}
                /* player roto (no arranca): recrear abajo. */
            }
            if (isCached(f)) { startMusic(f); return 1; }
            try {
                downloadAsync(u, f, 1, 0f);
                return 2;   /* descargando: arrancara solo */
            } catch (Throwable t) {
                return 0;
            }
        }

        @JavascriptInterface
        public synchronized void setMusicVolume(float volume) {
            musicVolume = clampVolume(volume);
            try {
                if (musicPlayer != null) { musicPlayer.setVolume(musicVolume, musicVolume); }
            } catch (Throwable ignored) {}
        }

        /** Estado para que JS verifique una descarga pendiente:
         *  2 = sonando | 1 = cacheada | 3 = descargando | 0 = nada. */
        @JavascriptInterface
        public synchronized int musicStatus() {
            if (musicPlayer != null) { return 2; }
            File f = fileFor(musicUrl);
            if (isCached(f)) { return 1; }
            if (isInflight(musicUrl)) { return 3; }
            return 0;
        }

        @JavascriptInterface
        public synchronized void stopMusic() {
            musicWanted = false;
            releaseMusic();
        }

        @JavascriptInterface
        public synchronized int playClick(String url, float volume) {
            float v = clampVolume(volume);
            String u = url == null ? "" : url;
            File f = fileFor(u);
            if (isCached(f)) { return playClickFile(f, v) ? 1 : 0; }
            try {
                downloadAsync(u, f, 2, v);
                return 2;
            } catch (Throwable t) {
                return 0;
            }
        }

        /** Instancia propia que se libera al terminar (musica + clic
         *  suenan a la vez: MediaPlayer nativo mezcla sin duck). */
        private boolean playClickFile(File f, float v) {
            try {
                MediaPlayer click = playFile(f, false, v);
                click.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                    @Override
                    public void onCompletion(MediaPlayer mp) {
                        try { mp.release(); } catch (Throwable ignored) {}
                    }
                });
                return true;
            } catch (Throwable t) {
                return false;
            }
        }

        private synchronized boolean playClickFileSync(File f, float v) {
            return playClickFile(f, v);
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
            musicWanted = false;
            releaseMusic();
        }
    }
}
