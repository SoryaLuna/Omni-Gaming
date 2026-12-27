package io.github.soryaluna.omnigaming;

import android.app.Activity;
import android.os.SystemClock;
import java.util.HashMap;
import java.util.Map;

/**
 * 1.4.11 : Android 8 et plus peut arrêter le moteur des pages web quand la mémoire manque (application laissée en arrière-plan). Sans réponse de
 * notre part, toute l'application se fermerait : l'écran se rouvre à la place. Deux arrêts de suite en dix secondes : l'écran se ferme (pas de boucle).
 */
public final class WebGone {
    private static final Map<String, Long> LAST = new HashMap<String, Long>();

    private WebGone() { }

    public static void reopen(Activity screen) {
        String name = screen.getClass().getName();
        long now = SystemClock.elapsedRealtime();
        Long before = LAST.put(name, now);
        if (before != null && now - before < 10000) screen.finish();
        else screen.recreate();
    }
}
