package org.CreadoresProgram.CreadorCraftAdv;

import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

import javafx.application.Platform;
import javafx.scene.media.Media;
import javafx.scene.media.MediaException;
import javafx.scene.media.MediaPlayer;
import javafx.util.Duration;

/**
 * Puente de audio NATIVO del wrapper de escritorio, expuesto al WebView
 * como {@code window.ccaNativeAudio} — el MISMO nombre y contrato que el
 * puente de Android (08-audio.js lo detecta por metodos y funciona sin
 * cambios) mas {@link #mediaKind()}.
 *
 * <p>MOTIVO: el WebView de JavaFX 8 no reproduce medios HTML5
 * (&lt;audio&gt;/&lt;video&gt; sin codecs): ni el clic ni la musica del
 * menu suenan dentro del wrapper. Igual que en Android &lt; 5, la salida
 * es reproducir por el lado nativo — aqui con el MediaPlayer del propio
 * JavaFX (MP3 soportado de serie en todas las plataformas).
 *
 * <p>FORMATOS: {@link #mediaKind()} devuelve {@code "mp3"} para que la web
 * pase las URLs .mp3 del config (audioMenuMp3/audioClickMp3): el OGG
 * Vorbis de los navegadores NO es reproducible por JavaFX 8, cuyo
 * MediaPlayer soporta MP3/AIFF/WAV. Android no implementa mediaKind y
 * sigue recibiendo sus .ogg.
 *
 * <p>CONTRATO JS (espejo del puente Android; todos no-lanzadores):
 * <pre>
 *   ccaNativeAudio.mediaKind()              -> "mp3"
 *   ccaNativeAudio.preload(url)             -> 1 cacheado | 2 cargando | 0 fallo
 *   ccaNativeAudio.playMusic(url, vol)      -> 1 sonando | 2 cargando | 0 fallo
 *   ccaNativeAudio.musicStatus()            -> 2 sonando | 1 cargado | 3 buffer | 0 nada
 *   ccaNativeAudio.setMusicVolume(vol)      -> boolean (vol 0..1)
 *   ccaNativeAudio.stopMusic()              -> boolean
 *   ccaNativeAudio.playClick(url, vol)      -> 1 sonando | 2 cargando | 0 fallo
 * </pre>
 *
 * <p>MODELO: un pool de reproductores por URL (la web precarga clic y
 * menu al detectar el puente); {@code musicUrl} señala cual es la musica
 * ACTUAL. Un mismo reproductor puede ser precarga y luego musica, sin
 * reconectar listeners: todos reportan al musicStatus cuando su URL es
 * la vigente. {@link #playMusic} con la misma URL es IDEMPOTENTE
 * (sincroniza volumen, reanuda si estaba pausado: navegar entre menus no
 * reinicia la musica) y el clic se rearma con seek(0).
 *
 * <p>THREAD-SAFETY: JS puede llamar desde un hilo de la WebEngine. Todo
 * toque de Media/MediaPlayer va por {@link Platform#runLater} (o directo
 * si ya estamos en el hilo FX); los codigos de retorno salen del estado
 * volatile. Los errores asincronos de GStreamer ponen musicStatus a 0 y
 * la web hace su respaldo HTML (alli muerto, pero el estado es honesto).
 */
public final class NativeAudioBridge {

    /* Codigo de retorno compartido con el puente Android. */
    private static final int R_FAIL = 0;
    private static final int R_OK = 1;
    private static final int R_PENDING = 2;

    /* musicStatus(): espejo de Android. */
    private static final int ST_NONE = 0;
    private static final int ST_LOADED = 1;
    private static final int ST_PLAYING = 2;
    private static final int ST_BUFFERING = 3;

    private static final double MIN_VOLUME = 0.0;
    private static final double MAX_VOLUME = 1.0;

    /** Reproductores por URL (clic pre-cargado, musica pre-cargada, ...). */
    private final Map<String, MediaPlayer> pool =
            new ConcurrentHashMap<String, MediaPlayer>();

    /** URLs con error (creacion o GStreamer): no insistir. */
    private final Map<String, Boolean> failed =
            new ConcurrentHashMap<String, Boolean>();

    /** URL de la musica ACTUAL (vacia = ninguna). */
    private volatile String musicUrl = "";

    private volatile int musicStatus = ST_NONE;
    private volatile double musicVolume = 1.0;

    /** Autoarranque de la musica al quedar lista (playMusic antes de READY). */
    private volatile boolean pendingMusicPlay = false;

    /* ================= API expuesta a JS ================= */

    /** Formato preferido por este puente; la web elige la URL segun esto. */
    public String mediaKind() {
        return "mp3";
    }

    /** Pre-carga un sonido (clic o musica) sin reproducirlo. */
    public int preload(final String url) {
        return ensurePlayer(url);
    }

    /**
     * Arranca (o reanuda) la musica del menu. Idempotente con la misma URL
     * (volumen sincronizado; pausado se reanuda); otra URL reemplaza la
     * anterior.
     */
    public int playMusic(final String url, final double volume) {
        if (url == null || url.length() == 0 || isFailed(url)) {
            return R_FAIL;
        }
        musicVolume = clamp(volume);
        final String prev = musicUrl;

        if (url.equals(prev) && pool.containsKey(url)) {
            final int st = musicStatus;
            applyVolumeLater();
            if (st == ST_PLAYING) {
                return R_OK;           /* sonando: solo volumen sincronizado */
            }
            if (st == ST_LOADED) {
                pendingMusicPlay = true;
                startMusicIfReady();
                return R_PENDING;
            }
            if (st == ST_BUFFERING) {
                pendingMusicPlay = true;
                return R_PENDING;      /* seguira desde onReady */
            }
            /* ST_NONE (stopMusic/fallo): recrear abajo. */
        }

        pendingMusicPlay = true;

        /* Cambio de URL: liberar la musica anterior en el hilo FX. */
        if (!url.equals(prev) && prev.length() > 0) {
            final MediaPlayer old = pool.remove(prev);
            if (old != null) {
                disposeLater(old);
            }
        }

        musicUrl = url;
        musicStatus = pool.containsKey(url)
                ? (isPlayerPlaying(url) ? ST_PLAYING : ST_BUFFERING)
                : ST_BUFFERING;

        if (!pool.containsKey(url)) {
            if (ensurePlayer(url) == R_FAIL) {
                pendingMusicPlay = false;
                musicUrl = "";
                musicStatus = ST_NONE;
                return R_FAIL;
            }
        } else {
            /* Ya cargada (pre-carga): arrancar ya mismo. */
            startMusicIfReady();
        }
        return R_PENDING;
    }

    /** Estado de la musica (espejo de los codigos del puente Android). */
    public int musicStatus() {
        return musicStatus;
    }

    /** Volumen de la musica en 0..1 (aplicacion en vivo). */
    public boolean setMusicVolume(final double volume) {
        musicVolume = clamp(volume);
        applyVolumeLater();
        return true;
    }

    /** Detiene la musica (intencion cancelada; sin autoarranque tardio). */
    public boolean stopMusic() {
        pendingMusicPlay = false;
        final String url = musicUrl;
        musicStatus = ST_NONE;
        final MediaPlayer p = url.length() > 0 ? pool.get(url) : null;
        if (p != null) {
            pauseLater(p);
        }
        return true;
    }

    /** Sonido de clic de UI (corto; se re-arma solo al terminar). */
    public int playClick(final String url, final double volume) {
        if (url == null || url.length() == 0 || isFailed(url)) {
            return R_FAIL;
        }
        final MediaPlayer p = pool.get(url);
        if (p == null) {
            final int r = ensurePlayer(url);
            return r == R_FAIL ? R_FAIL : R_PENDING;
        }
        playClickNow(p, clamp(volume));
        return R_OK;
    }

    /** Libera todos los reproductores (cierre de la ventana / stop()). */
    public void shutdown() {
        pendingMusicPlay = false;
        musicStatus = ST_NONE;
        musicUrl = "";
        final MediaPlayer[] all = pool.values().toArray(new MediaPlayer[0]);
        pool.clear();
        runOnFx(new Runnable() {
            @Override
            public void run() {
                for (MediaPlayer p : all) {
                    disposeQuietly(p);
                }
            }
        });
    }

    /* ================= Implementacion ================= */

    /** Crea (o reutiliza) el reproductor de una URL y lo deja cargando. */
    private int ensurePlayer(final String url) {
        if (pool.containsKey(url)) {
            return R_PENDING;
        }
        final MediaPlayer created = createPlayer(url);
        if (created == null) {
            failed.put(url, Boolean.TRUE);
            return R_FAIL;
        }
        pool.put(url, created);
        return R_PENDING;
    }

    /** MediaPlayer con listeners de estado/error; null si no se pudo crear. */
    private MediaPlayer createPlayer(final String url) {
        final Media media;
        final MediaPlayer player;
        try {
            media = new Media(url);
            player = new MediaPlayer(media);
        } catch (MediaException e) {
            return null;
        } catch (Throwable t) {
            return null;
        }
        player.statusProperty().addListener((obs, oldSt, newSt) -> {
            if (url.equals(musicUrl)) {
                musicStatus = statusToCode(newSt);
            }
        });
        media.errorProperty().addListener((obs, oldErr, err) -> {
            onPlayerError(url, player);
        });
        player.setOnError(new Runnable() {
            @Override
            public void run() {
                onPlayerError(url, player);
            }
        });
        player.setOnReady(new Runnable() {
            @Override
            public void run() {
                if (url.equals(musicUrl) && pendingMusicPlay) {
                    startMusic(player);
                }
            }
        });
        player.setOnEndOfMedia(new Runnable() {
            @Override
            public void run() {
                if (url.equals(musicUrl)) {
                    /* La musica del menu loopea; INDEFINITE cubre lo normal,
                     * esto re-arma si el ciclo se pierde. */
                    try {
                        player.seek(Duration.ZERO);
                        player.play();
                    } catch (Throwable ignored) {
                    }
                } else {
                    /* Clic terminado: pausar AL INICIO para el proximo
                     * (un medio terminado no siempre acepta currentTime=0
                     * + play en motores viejos; seek+pause rearma). */
                    try {
                        player.seek(Duration.ZERO);
                        player.pause();
                    } catch (Throwable ignored) {
                    }
                }
            }
        });
        return player;
    }

    /** Traduce el estado del MediaPlayer a los codigos del puente. */
    private static int statusToCode(final MediaPlayer.Status st) {
        if (st == null) {
            return ST_NONE;
        }
        switch (st) {
            case PLAYING:
                return ST_PLAYING;
            case STALLED:
                /* STALLED es el "buffering" de JavaFX 8 (BUFFERING solo
                 * existe desde FX 9): mientras descarga por HTTP el
                 * reproductor pasa por STALLED. */
                return ST_BUFFERING;
            case READY:
            case PAUSED:
            case STOPPED:
                return ST_LOADED;
            default:
                /* DISPOSED / HALTED / UNKNOWN */
                return ST_NONE;
        }
    }

    /** Error asincrono (URL muerta, formato no soportado...): retirar. */
    private void onPlayerError(final String url, final MediaPlayer player) {
        failed.put(url, Boolean.TRUE);
        pool.remove(url);
        if (url.equals(musicUrl)) {
            musicStatus = ST_NONE;
            pendingMusicPlay = false;
            musicUrl = "";
        }
        disposeLater(player);
    }

    /** playMusic ya devolvio 2 y el reproductor esta USABLE: arrancar. */
    private void startMusicIfReady() {
        final String url = musicUrl;
        final MediaPlayer p = url.length() > 0 ? pool.get(url) : null;
        if (p == null) {
            return;
        }
        runOnFx(new Runnable() {
            @Override
            public void run() {
                try {
                    final MediaPlayer.Status st = p.getStatus();
                    if (st == MediaPlayer.Status.READY
                            || st == MediaPlayer.Status.PAUSED
                            || st == MediaPlayer.Status.STOPPED) {
                        startMusic(p);
                    }
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private void startMusic(final MediaPlayer player) {
        try {
            player.setCycleCount(MediaPlayer.INDEFINITE);
            player.setVolume(musicVolume);
            player.play();
            musicStatus = ST_PLAYING;
        } catch (Throwable ignored) {
            musicStatus = ST_NONE;
        }
    }

    /** Reproduce el clic YA cargado (volumen + desde el inicio). */
    private void playClickNow(final MediaPlayer p, final double vol) {
        runOnFx(new Runnable() {
            @Override
            public void run() {
                try {
                    p.stop();
                    p.setVolume(vol);
                    p.seek(Duration.ZERO);
                    p.play();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    /** Volumen de la musica aplicado al reproductor vivo. */
    private void applyVolumeLater() {
        final String url = musicUrl;
        final MediaPlayer p = url.length() > 0 ? pool.get(url) : null;
        if (p == null) {
            return;
        }
        final double vol = musicVolume;
        runOnFx(new Runnable() {
            @Override
            public void run() {
                try {
                    p.setVolume(vol);
                } catch (Throwable ignored) {
                }
            }
        });
    }

    /** ¿La URL vigente esta SONANDO ahora? (solo para codigos de retorno). */
    private boolean isPlayerPlaying(final String url) {
        final MediaPlayer p = pool.get(url);
        if (p == null) {
            return false;
        }
        try {
            return p.getStatus() == MediaPlayer.Status.PLAYING;
        } catch (Throwable t) {
            return false;
        }
    }

    private boolean isFailed(final String url) {
        return failed.containsKey(url);
    }

    private static void pauseLater(final MediaPlayer p) {
        runOnFx(new Runnable() {
            @Override
            public void run() {
                try {
                    p.pause();
                } catch (Throwable ignored) {
                }
            }
        });
    }

    private static void disposeLater(final MediaPlayer p) {
        runOnFx(new Runnable() {
            @Override
            public void run() {
                disposeQuietly(p);
            }
        });
    }

    private static void disposeQuietly(final MediaPlayer p) {
        try {
            p.dispose();
        } catch (Throwable ignored) {
        }
    }

    private static double clamp(final double v) {
        if (v < MIN_VOLUME) {
            return MIN_VOLUME;
        }
        if (v > MAX_VOLUME) {
            return MAX_VOLUME;
        }
        return v;
    }

    private static void runOnFx(final Runnable r) {
        try {
            if (Platform.isFxApplicationThread()) {
                r.run();
            } else {
                Platform.runLater(r);
            }
        } catch (Throwable ignored) {
            /* Toolkit apagado (cierre): nada que reproducir. */
        }
    }
}
