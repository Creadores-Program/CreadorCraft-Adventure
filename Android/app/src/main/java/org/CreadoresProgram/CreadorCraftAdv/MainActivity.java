package org.CreadoresProgram.CreadorCraftAdv;

import android.app.Activity;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.media.AudioManager;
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
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.InputStream;
import java.security.PrivateKey;
import java.security.cert.X509Certificate;
import java.util.Locale;

public class MainActivity extends Activity {
    private WebView webView;
    private boolean fullscreenActive = false;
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
            /* Audio servido desde el APK (assets/audio/*.ogg):
             *  - El WebView de Android 4.0-4.1 tiene un bug documentado
             *    por el que los medios HTML5 NO se reproducen sobre
             *    HTTPS, y la web vive en GitHub Pages; con los bytes
             *    locales el reproductor nunca toca la red.
             *  - De paso, el sonido funciona sin conexión.
             *  - Si algo falla (asset ausente), se devuelve null y el
             *    WebView lo carga por red como siempre.
             * Se implementa la sobrecarga (WebView, String): en
             * API 21+ sigue invocándose si la de WebResourceRequest
             * no está sobrescrita, y en API 11-20 es la única. */
            @SuppressWarnings("deprecation")
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, String url) {
                if (url != null && url.startsWith(URL_BASE) &&
                        url.indexOf("/audio/") >= 0 && url.endsWith(".ogg")) {
                    String name = url.substring(url.lastIndexOf('/') + 1);
                    if (name.equals("menu.ogg") || name.equals("click.ogg")) {
                        try {
                            InputStream is = getAssets().open("audio/" + name);
                            return new WebResourceResponse("audio/ogg", null, is);
                        } catch (Throwable ignored) { /* respaldo: red */ }
                    }
                }
                return null;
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
        webSettings.setUserAgentString("Mozilla/5.0 (Linux; Android 13; CreadorCraft Launcher) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Mobile Safari/537.36 CreadorCraftLauncher/1.0 (Android)");
        webView.setBackgroundColor(0x16110B);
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
}
