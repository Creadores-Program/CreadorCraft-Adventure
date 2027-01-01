/* 12-main.js — Arranque del cliente (compatible con DOMContentLoaded
 * de navegadores modernos y onload de navegadores ES3). */
(function (window) {
    'use strict';
    var CCAW = window.CCAW;

    function boot() {
        if (CCAW._booted) { return; }
        CCAW._booted = true;

        CCAW.store.init(function () {
            /* Los ajustes se aplican con el tema restaurado. */
            CCAW.store.get('settings', function (val) {
                CCAW.theme.init(val);
                CCAW.audio.initUnlock();
                CCAW.ui.init();
                /* Rich Presence de Discord (no-op sin wrapper). */
                if (CCAW.discord && typeof CCAW.discord.init === 'function') {
                    CCAW.discord.init();
                }
            });
        });
    }

    if (typeof window.document !== 'undefined') {
        var dr = window.document.readyState;
        if (dr === 'complete' || dr === 'interactive') {
            window.setTimeout(boot, 0);
        } else if (typeof window.addEventListener === 'function') {
            window.addEventListener('DOMContentLoaded', boot, false);
            window.addEventListener('load', boot, false);
        } else if (typeof window.attachEvent === 'function') {
            window.attachEvent('onload', boot);
        }
    }
})(this);
