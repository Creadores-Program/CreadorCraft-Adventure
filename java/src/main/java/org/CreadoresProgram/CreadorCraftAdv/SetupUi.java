package org.CreadoresProgram.CreadorCraftAdv;

import java.awt.GraphicsEnvironment;
import java.io.File;
import java.util.concurrent.CountDownLatch;

import javax.swing.JButton;
import javax.swing.JDialog;
import javax.swing.JFileChooser;
import javax.swing.JFrame;
import javax.swing.JLabel;
import javax.swing.JOptionPane;
import javax.swing.JPanel;
import javax.swing.JProgressBar;
import javax.swing.SwingConstants;
import javax.swing.SwingUtilities;
import javax.swing.WindowConstants;

/**
 * Pantalla simple de setup del lanzador: "Descargando e Instalando
 * Setup..." con porcentaje, eleccion de la carpeta donde guardar los
 * runtimes (p. ej. un SSD externo) y cancelacion. Cubre las descargas de
 * Java 8 (Temurin o Zulu FX) y del runtime JavaFX ({@code ccafx8}).
 *
 * <p>SOLO AWT/Swing: en el momento en que se necesita, JavaFX aun no
 * existe (es lo que se esta descargando), pero todo JRE 8+ de escritorio
 * trae Swing. Sin entorno grafico (headless, servidor SSH) todo se
 * degrada a lineas de procentaje por consola y el flujo sigue igual
 * (zero-interface: ningun metodo lanza).
 *
 * <p>HiOS de uso ({@link DesktopLauncher}):
 * <pre>
 *   if (!confirmSetup(mensaje)) return;      // dialogo con carpeta
 *   beginStep("Descargando runtime JavaFX...", -1);
 *   ... download() va llamando a progress(bytes)/expectTotal(n) ...
 *   installing("Instalando...");
 *   close();                                  // antes de relanzar
 * </pre>
 *
 * <p>Los botones y ventanas usan posiciones FIJAS (layout absoluto):
 * ademas de ser estable en cualquier Look&amp;Feel, permite verificar la
 * pantalla de forma automatica (java.awt.Robot bajo Xvfb).
 */
final class SetupUi {

    /** Marca que el proceso PADRE ya pidio confirmacion (se hereda via
     *  -D al relanzar: el segundo proceso muestra el progreso de lo que
     *  falta sin volver a preguntar). */
    static final String CONFIRM_PROP = "creadorcraft.setup.confirmed";

    /* Geometria fija (ver javadoc de clase). */
    private static final int CW = 520, CH = 300;
    private static final int PW = 480, PH = 190;

    private static volatile boolean confirmedThisRun;

    private static volatile JFrame progressFrame;
    private static volatile JProgressBar bar;
    private static volatile JLabel stepLabel;
    private static volatile JLabel pathLabel;

    private static volatile String currentStep = "";
    private static volatile long currentTotal = -1L;
    private static volatile int lastPct = -1;
    private static volatile long lastConsoleMs;

    private SetupUi() {
    }

    /* ================= Estado ================= */

    /** ¿Se puede mostrar ventanas? (headless -> progreso por consola). */
    static boolean available() {
        try {
            return !GraphicsEnvironment.isHeadless();
        } catch (Throwable ignored) {
            return false;
        }
    }

    /** El proceso padre ya confirmo (progress directo, sin dialogo). */
    static boolean confirmedByParent() {
        return System.getProperty(CONFIRM_PROP) != null;
    }

    static void markConfirmed() {
        confirmedThisRun = true;
        trace("confirmacion registrada");
    }

    /** ¿Este proceso ya confirmo (o heredo la confirmacion)? */
    static boolean markedConfirmed() {
        return confirmedThisRun;
    }

    /** Eleccion del jugador en {@link #confirm}. */
    static final class Choice {
        final boolean install;
        final File baseDir;
        final boolean baseChanged;

        Choice(boolean install, File baseDir, boolean baseChanged) {
            this.install = install;
            this.baseDir = baseDir;
            this.baseChanged = baseChanged;
        }
    }

    /* ================= Dialogo de confirmacion ================= */

    /**
     * Dialogo modal-logico: "Descargando e Instalando Setup..." antes de
     * empezar. Muestra que se va a instalar, la carpeta destino y los
     * botones {@code Cambiar carpeta...} (JFileChooser: p. ej. un SSD
     * externo), {@code Instalar} y {@code Cancelar}. Bloquea al llamador
     * hasta decidir; devuelve null si no se pudo mostrar UI (degradacion
     * silenciosa a consola).
     */
    static Choice confirm(String messageHtml, File baseDir, String cancelUrl) {
        if (!available()) {
            return null;
        }
        trace("dialogo de confirmacion");
        final CountDownLatch latch = new CountDownLatch(1);
        final Choice[] out = new Choice[1];
        final File[] chosen = new File[] { baseDir };
        try {
            SwingUtilities.invokeAndWait(new Runnable() {
                @Override
                public void run() {
                    final JDialog d = new JDialog((JFrame) null,
                            "CreadorCraft Adventure \u2014 Setup");
                    d.setDefaultCloseOperation(WindowConstants.DO_NOTHING_ON_CLOSE);
                    d.setAlwaysOnTop(true);
                    d.setResizable(false);
                    JPanel p = new JPanel(null);

                    JLabel msg = new JLabel(messageHtml);
                    msg.setVerticalAlignment(SwingConstants.TOP);
                    msg.setBounds(16, 12, CW - 32, 104);

                    JLabel save = new JLabel("Guardar en:");
                    save.setBounds(16, 122, 200, 18);

                    final JLabel pathL = new JLabel(baseDir.getAbsolutePath());
                    pathL.setToolTipText(baseDir.getAbsolutePath());
                    pathL.setBounds(16, 142, 340, 22);

                    JButton change = new JButton("Cambiar carpeta...");
                    change.setBounds(368, 138, 136, 30);
                    change.addActionListener(new java.awt.event.ActionListener() {
                        @Override
                        public void actionPerformed(java.awt.event.ActionEvent e) {
                            JFileChooser fc = new JFileChooser(baseDir);
                            fc.setFileSelectionMode(JFileChooser.DIRECTORIES_ONLY);
                            fc.setDialogTitle("Carpeta para los runtimes de CreadorCraft");
                            if (fc.showOpenDialog(d) == JFileChooser.APPROVE_OPTION) {
                                File sel = fc.getSelectedFile();
                                if (sel != null) {
                                    chosen[0] = sel;
                                    pathL.setText(sel.getAbsolutePath());
                                    pathL.setToolTipText(sel.getAbsolutePath());
                                }
                            }
                        }
                    });

                    JButton cancel = new JButton("Cancelar");
                    cancel.setBounds(212, 250, 120, 30);
                    cancel.addActionListener(new java.awt.event.ActionListener() {
                        @Override
                        public void actionPerformed(java.awt.event.ActionEvent e) {
                            out[0] = new Choice(false, null, false);
                            latch.countDown();
                            d.dispose();
                        }
                    });

                    JButton install = new JButton("Instalar");
                    install.setBounds(340, 250, 164, 30);
                    install.addActionListener(new java.awt.event.ActionListener() {
                        @Override
                        public void actionPerformed(java.awt.event.ActionEvent e) {
                            boolean changed = chosen[0] != null
                                    && !samePath(chosen[0], baseDir);
                            out[0] = new Choice(true, chosen[0], changed);
                            latch.countDown();
                            d.dispose();
                        }
                    });

                    p.add(msg);
                    p.add(save);
                    p.add(pathL);
                    p.add(change);
                    p.add(cancel);
                    p.add(install);
                    d.setContentPane(p);
                    d.setSize(CW, CH);
                    d.setLocationRelativeTo(null);
                    d.setVisible(true);
                }
            });
        } catch (Throwable ignored) {
            return null;
        }
        try {
            latch.await();
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            return null;
        }
        if (out[0] != null && !out[0].install) {
            cancelled(cancelUrl);
        }
        return out[0];
    }

    /** Aviso al cancelar: como jugar en el navegador. */
    static void cancelled(String webUrl) {
        trace("cancelado por el jugador");
        if (!available()) {
            System.out.println("[CreadorCraft] Instalaci\u00F3n cancelada. "
                    + "Puedes jugar en tu navegador: " + webUrl);
            return;
        }
        try {
            JOptionPane.showMessageDialog(null,
                    "Se cancel\u00F3 la instalaci\u00F3n.\n\n"
                    + "Puedes jugar en tu navegador:\n" + webUrl,
                    "CreadorCraft Adventure",
                    JOptionPane.INFORMATION_MESSAGE);
        } catch (Throwable ignored) {
        }
    }

    /* ================= Ventana de progreso ================= */

    /** Empieza un paso de descarga ({@code totalBytes} &lt; 0 = desconocido). */
    static void beginStep(String step, long totalBytes) {
        currentStep = step;
        currentTotal = totalBytes;
        lastPct = -1;
        if (!available()) {
            System.out.println("[CreadorCraft] " + step);
            return;
        }
        trace("paso: " + step);
        ensureFrame();
        SwingUtilities.invokeLater(new Runnable() {
            @Override
            public void run() {
                if (stepLabel != null) {
                    stepLabel.setText(currentStep);
                }
                if (bar != null) {
                    if (currentTotal > 0) {
                        bar.setIndeterminate(false);
                        bar.setMaximum((int) Math.min(currentTotal, Integer.MAX_VALUE));
                        bar.setValue(0);
                        bar.setString("0%");
                    } else {
                        bar.setIndeterminate(true);
                        bar.setString("");
                    }
                }
            }
        });
    }

    /** El servidor informo el tamano real (afina el total del paso). */
    static void expectTotal(long totalBytes) {
        if (totalBytes > 0) {
            currentTotal = totalBytes;
            if (available() && bar != null) {
                final long t = totalBytes;
                SwingUtilities.invokeLater(new Runnable() {
                    @Override
                    public void run() {
                        bar.setIndeterminate(false);
                        bar.setMaximum((int) Math.min(t, Integer.MAX_VALUE));
                    }
                });
            }
        }
    }

    /** Progreso de descarga en bytes acumulados. */
    static void progress(long downloadedBytes) {
        if (!available()) {
            consolePct(downloadedBytes);
            return;
        }
        if (progressFrame == null) {
            return;
        }
        final long total = currentTotal;
        int pct = -1;
        if (total > 0) {
            pct = (int) Math.min(100L, downloadedBytes * 100L / total);
            if (pct == lastPct) {
                return;
            }
            lastPct = pct;
        }
        final long bytes = downloadedBytes;
        final int p = pct;
        SwingUtilities.invokeLater(new Runnable() {
            @Override
            public void run() {
                if (bar == null) {
                    return;
                }
                if (currentTotal > 0) {
                    bar.setValue((int) Math.min(bytes, Integer.MAX_VALUE));
                    bar.setString(p + "%");
                } else {
                    bar.setString(mb(bytes) + " MB");
                }
            }
        });
    }

    /** Fase de extraccion/instalacion (indeterminada). */
    static void installing() {
        currentStep = "Instalando...";
        if (!available()) {
            System.out.println("[CreadorCraft] Instalando...");
            return;
        }
        ensureFrame();
        SwingUtilities.invokeLater(new Runnable() {
            @Override
            public void run() {
                if (stepLabel != null) {
                    stepLabel.setText(currentStep);
                }
                if (bar != null) {
                    bar.setIndeterminate(true);
                    bar.setString("");
                }
            }
        });
    }

    /** Cierra la ventana (antes de relanzar o salir). */
    static void close() {
        JFrame f = progressFrame;
        progressFrame = null;
        bar = null;
        stepLabel = null;
        pathLabel = null;
        if (f == null) {
            return;
        }
        trace("ventana cerrada");
        try {
            SwingUtilities.invokeLater(new Runnable() {
                @Override
                public void run() {
                    f.setVisible(false);
                    f.dispose();
                }
            });
        } catch (Throwable ignored) {
        }
    }

    /* ================= Interno ================= */

    private static void ensureFrame() {
        if (progressFrame != null || !available()) {
            return;
        }
        try {
            SwingUtilities.invokeAndWait(new Runnable() {
                @Override
                public void run() {
                    if (progressFrame != null) {
                        return;
                    }
                    trace("ventana de progreso");
                    JFrame f = new JFrame(
                            "CreadorCraft Adventure \u2014 Descargando e Instalando Setup...");
                    f.setDefaultCloseOperation(WindowConstants.DO_NOTHING_ON_CLOSE);
                    f.setAlwaysOnTop(true);
                    f.setResizable(false);
                    JPanel p = new JPanel(null);

                    stepLabel = new JLabel(currentStep);
                    stepLabel.setBounds(16, 12, PW - 32, 24);

                    bar = new JProgressBar(0, 100);
                    bar.setStringPainted(true);
                    bar.setIndeterminate(true);
                    bar.setBounds(16, 42, PW - 32, 28);

                    pathLabel = new JLabel("Guardar en: "
                            + DesktopLauncher.effectiveBaseDir().getAbsolutePath());
                    pathLabel.setBounds(16, 84, PW - 32, 20);

                    JLabel hint = new JLabel(
                            "El juego se abrir\u00E1 autom\u00E1ticamente al terminar.");
                    hint.setForeground(new java.awt.Color(0x80, 0x80, 0x80));
                    hint.setBounds(16, 148, PW - 32, 18);

                    p.add(stepLabel);
                    p.add(bar);
                    p.add(pathLabel);
                    p.add(hint);
                    f.setContentPane(p);
                    f.setSize(PW, PH);
                    f.setLocationRelativeTo(null);
                    f.setVisible(true);
                    progressFrame = f;
                }
            });
        } catch (Throwable ignored) {
            /* Sin ventana: la consola ya esta informando. */
        }
    }

    private static void consolePct(long bytes) {
        long now = System.currentTimeMillis();
        if (now - lastConsoleMs < 400) {
            return;
        }
        lastConsoleMs = now;
        long total = currentTotal;
        if (total > 0) {
            System.out.println("[CreadorCraft] " + currentStep + " "
                    + (bytes * 100L / total) + "% (" + mb(bytes) + "/" + mb(total) + " MB)");
        } else {
            System.out.println("[CreadorCraft] " + currentStep + " " + mb(bytes) + " MB");
        }
    }

    private static String mb(long bytes) {
        long m = bytes / (1024L * 1024L);
        long d = (bytes % (1024L * 1024L)) * 10L / (1024L * 1024L);
        return m + "." + d;
    }

    private static boolean samePath(File a, File b) {
        try {
            return a.getCanonicalPath().equals(b.getCanonicalPath());
        } catch (Throwable ignored) {
            return a.getAbsolutePath().equals(b.getAbsolutePath());
        }
    }

    /** Trazas de depuracion/verificacion (CREADORCRAFT_SETUP_TRACE=1). */
    private static void trace(String what) {
        try {
            if ("1".equals(System.getenv("CREADORCRAFT_SETUP_TRACE"))) {
                System.out.println("[setup] " + what);
            }
        } catch (Throwable ignored) {
        }
    }
}
