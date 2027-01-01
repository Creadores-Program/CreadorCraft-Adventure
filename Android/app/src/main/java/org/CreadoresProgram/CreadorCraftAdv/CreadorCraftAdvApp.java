package org.CreadoresProgram.CreadorCraftAdv;

import android.app.Application;
import android.os.Build;
import java.security.Security;

public class CreadorCraftAdvApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        installTlsProvidersIfNeeded();
    }

    private void installTlsProvidersIfNeeded() {
        // 1. Conscrypt en Android <= 9 (API 28) si está incluido en el APK
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
            try {
                Class<?> conscrypt = Class.forName("org.conscrypt.Conscrypt");
                Object provider = conscrypt.getMethod("newProvider").invoke(null);
                Security.insertProviderAt((java.security.Provider) provider, 1);
            } catch (Throwable ignored) {
                // Sin Conscrypt o fallo en runtime: continúa con el siguiente paso
            }
        }

        // 2. Google Play Services ProviderInstaller (API 14+ con GMS disponible)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.ICE_CREAM_SANDWICH
                && Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            try {
                Class<?> installer = Class.forName("com.google.android.gms.security.ProviderInstaller");
                installer.getMethod("installIfNeeded", android.content.Context.class)
                    .invoke(null, getApplicationContext());
            } catch (Throwable ignored) {
                // Dispositivos sin Google Play Services / AOSP / Android viejo
            }
        }
    }
}
