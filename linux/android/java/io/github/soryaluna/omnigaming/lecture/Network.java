// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import org.json.JSONObject;

import java.util.regex.Pattern;

/** Coupure internet : reconnaître l'erreur, et ne pas perdre la place pendant ce temps (network.js). */
final class Network {
    // erreurs d'une connexion coupée ou instable (et non d'un refus, d'une page absente ou d'un certificat)
    private static final Pattern LOST = Pattern.compile("^(net::)?ERR_(INTERNET_DISCONNECTED|NETWORK_CHANGED"
            + "|NETWORK_IO_SUSPENDED|NETWORK_ACCESS_DENIED|NAME_NOT_RESOLVED|NAME_RESOLUTION_FAILED"
            + "|CONNECTION_(RESET|CLOSED|REFUSED|ABORTED|TIMED_OUT|FAILED)|ADDRESS_UNREACHABLE|EMPTY_RESPONSE"
            + "|TIMED_OUT|PROXY_CONNECTION_FAILED|HTTP2_PING_FAILED|QUIC_PROTOCOL_ERROR)$");

    private Network() {
    }

    static boolean isLost(String error) {
        return error != null && LOST.matcher(error).find();
    }

    // dans une même image : avant elle (gap), dedans (frac), après elle (past)
    private static double[] depth(JSONObject p) {
        if (p.has("past")) return new double[]{2, p.optDouble("past", 0)};
        if (p.has("gap")) return new double[]{0, -p.optDouble("gap", 0)};
        return new double[]{1, p.optDouble("frac", 0)};
    }

    private static boolean isNumber(JSONObject o, String name) {
        return o.opt(name) instanceof Number;
    }

    /** La position « a » est-elle avant la position « b » dans le chapitre ? */
    static boolean behind(JSONObject a, JSONObject b) {
        if (a == null || b == null) return false;
        if (isNumber(a, "sel") && isNumber(b, "sel") && a.optDouble("sel") != b.optDouble("sel")) {
            return a.optDouble("sel") < b.optDouble("sel");
        }
        if (isNumber(b, "n")) {
            if (!isNumber(a, "n")) return true; // plus aucune image repérée : on garde celle qu'on connaît
            if (a.optDouble("n") != b.optDouble("n")) return a.optDouble("n") < b.optDouble("n");
            double[] x = depth(a), y = depth(b);
            return x[0] != y[0] ? x[0] < y[0] : x[1] < y[1];
        }
        return a.optDouble("ratio", 0) < b.optDouble("ratio", 0);
    }
}
