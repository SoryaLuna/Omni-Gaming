// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/** Antipub : reconnaît les serveurs de publicité et de pistage listés dans assets/adblock.txt. */
final class AdBlock {
    private final Set<String> domains = new HashSet<String>();

    AdBlock(String list) {
        for (String line : list.split("\n")) {
            String s = line.trim().toLowerCase(Locale.ROOT);
            if (s.length() > 0 && !s.startsWith("#")) domains.add(s);
        }
    }

    /** Vrai si la requête vise un domaine de la liste, ou l'un de ses sous-domaines. */
    boolean blocks(String request, String page) {
        String host = Urls.host(request);
        // le site en cours de lecture n'est jamais bloqué
        if (host.length() == 0 || Urls.sameSite(request, page)) return false;
        while (true) {
            if (domains.contains(host)) return true;
            int dot = host.indexOf('.');
            if (dot < 0) return false;
            host = host.substring(dot + 1);
        }
    }
}
