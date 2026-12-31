// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;
import java.util.regex.Pattern;

/**
 * Ce que contiennent les QR codes de Marque-Page (même format que assets/qr/codes.js) :
 * MARQUEPAGE:1:L:{…} fait continuer une lecture, MARQUEPAGE:2:W:{…} synchronise sans compte avec
 * l'appareil qui affiche le code, par le réseau local. Aucun code ne contient d'identifiant ni de mot
 * de passe ; ceux des versions 1.8 et 1.9 qui en contenaient (1:C) ne sont plus lus.
 */
final class QrCodes {
    static final String PLACE = "place", LOCAL = "local", NEWER = "newer", OLD = "old";
    // une adresse du réseau de la maison : jamais un serveur d'internet
    private static final Pattern HOME = Pattern.compile(
            "^(10|127|192\\.168|172\\.(1[6-9]|2\\d|3[01])|169\\.254)(\\.\\d{1,3}){2,3}$");
    private static final Pattern KEY = Pattern.compile("^[A-Za-z0-9+/]{43}=$");
    private static final String MARK = "MARQUEPAGE:";
    private static final int LIMIT = 4000, BIGGEST = 2000, COMFORT = 700;
    private static final String[] NUMBERS = {"n", "page", "frac", "past", "gap", "ratio", "sel"};
    private static final Pattern WEB = Pattern.compile("(?i)^https?://[^\\s/?#]+[^\\s]*$");
    private static final Pattern HEAD = Pattern.compile("^(\\d{1,3}):([A-Z]):");

    static final class Code {
        String kind;
        String url, title, page, device, series, rule;  // lecture
        long updated;
        JSONObject pos;                                 // peut manquer
        final List<String> hosts = new ArrayList<String>(); // synchro par le réseau local
        int port;
        String key;
    }

    private QrCodes() {
    }

    private static String ascii(JSONObject o) {
        String json = o.toString();
        StringBuilder out = new StringBuilder(json.length());
        for (int i = 0; i < json.length(); i++) {
            char c = json.charAt(i);
            if (c < 0x7f) out.append(c);
            else out.append(String.format("\\u%04x", (int) c));
        }
        return out.toString();
    }

    private static String cut(String s, int max) {
        return s.length() <= max ? s : s.substring(0, max);
    }

    /** La position dans la page : seuls les champs connus passent. */
    private static JSONObject position(JSONObject p) throws JSONException {
        if (p == null) return null;
        JSONObject kept = new JSONObject();
        for (String name : NUMBERS) {
            Object v = p.opt(name);
            if (v instanceof Number && !Double.isNaN(((Number) v).doubleValue())
                    && !Double.isInfinite(((Number) v).doubleValue())) {
                kept.put(name, v);
            }
        }
        if (Boolean.TRUE.equals(p.opt("start"))) kept.put("start", true);
        Object img = p.opt("img");
        if (img instanceof String && ((String) img).length() <= 500) kept.put("img", img);
        return kept.length() > 0 ? kept : null;
    }

    /** « read » : le marque-page ; « device » : « tablette »… Renvoie null s'il est trop gros. */
    static String place(JSONObject read, String device) {
        try {
            JSONObject o = new JSONObject();
            o.put("u", read.optString("url"));
            o.put("t", cut(read.optString("title"), 150));
            o.put("n", cut(read.optString("page"), 150));
            o.put("d", read.optLong("updated"));
            o.put("a", cut(device, 40));
            JSONObject pos = position(read.optJSONObject("pos"));
            if (pos != null) o.put("p", pos);
            if (read.optString("series").length() > 0) o.put("s", read.optString("series"));
            if (read.optString("rule").length() > 0) o.put("r", read.optString("rule"));
            // trop dense pour être visé : on enlève, du moins utile au plus utile
            String[] lighter = {"n", "img", "s", "r"};
            for (String name : lighter) {
                if ((MARK + "1:L:" + ascii(o)).length() <= COMFORT) break;
                if (name.equals("img")) {
                    if (pos != null) pos.remove("img");
                } else o.remove(name);
            }
            String code = MARK + "1:L:" + ascii(o);
            return code.length() <= BIGGEST ? code : null;
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Le code de l'appareil qui attend les autres ; « key » : en base64. */
    static String local(List<String> hosts, int port, String key, String device) {
        try {
            JSONObject o = new JSONObject();
            o.put("h", new JSONArray(hosts)).put("p", port).put("k", key).put("a", cut(device, 40));
            return MARK + "2:W:" + ascii(o);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String text(JSONObject o, String name, int max) {
        Object v = o.opt(name);
        return v instanceof String && ((String) v).length() <= max ? (String) v : "";
    }

    private static boolean atHome(String host) {
        if (!HOME.matcher(host).matches()) return false;
        String[] parts = host.split("\\.");
        if (parts.length != 4) return false;
        for (String n : parts) if (Integer.parseInt(n) > 255) return false;
        return true;
    }

    private static String web(JSONObject o, String name, int max) {
        String v = text(o, name, max);
        return WEB.matcher(v).matches() ? v : "";
    }

    /** null si ce n'est pas un code Marque-Page valable. */
    static Code parse(String code) {
        if (code == null || code.length() > LIMIT || !code.startsWith(MARK)) return null;
        java.util.regex.Matcher head = HEAD.matcher(code.substring(MARK.length()));
        if (!head.find()) return null;
        Code found = new Code();
        if (Integer.parseInt(head.group(1)) > (head.group(2).equals("W") ? 2 : 1)) {
            found.kind = NEWER;
            return found;
        }
        if (head.group(2).equals("C")) { // il contient des mots de passe : on n'y regarde pas
            found.kind = OLD;
            return found;
        }
        try {
            JSONObject o = new JSONObject(code.substring(MARK.length() + head.end()));
            if (head.group(2).equals("W")) {
                found.kind = LOCAL;
                JSONArray hosts = o.optJSONArray("h");
                for (int i = 0; hosts != null && hosts.length() <= 6 && i < hosts.length(); i++) {
                    Object host = hosts.opt(i);
                    if (host instanceof String && atHome((String) host)) found.hosts.add((String) host);
                }
                Object port = o.opt("p");
                found.port = port instanceof Integer ? (Integer) port : 0;
                found.key = text(o, "k", 44);
                found.device = text(o, "a", 40);
                return !found.hosts.isEmpty() && found.port > 0 && found.port < 65536
                        && KEY.matcher(found.key).matches() ? found : null;
            }
            if (head.group(2).equals("L")) {
                found.kind = PLACE;
                found.url = web(o, "u", 1500);
                if (found.url.length() == 0) return null;
                found.title = text(o, "t", 200).trim();
                found.page = text(o, "n", 200);
                found.pos = position(o.optJSONObject("p"));
                found.updated = Math.max(0, o.optLong("d"));
                found.device = text(o, "a", 40);
                found.series = web(o, "s", 1500);
                found.rule = text(o, "r", 600);
                return found;
            }
            return null;
        } catch (JSONException e) {
            return null;
        }
    }

    /**
     * La lectrice a accepté de continuer ici : le marque-page de la série prend la place reçue
     * (voir qr.js côté PC). Renvoie son identifiant.
     */
    static String apply(Store store, Code code) {
        JSONObject read = store.findRead(code.url);
        try {
            if (read == null) {
                read = new JSONObject();
                read.put("title", code.title.length() > 0 ? code.title : Urls.host(code.url));
                read.put("added", System.currentTimeMillis());
            }
            read.put("url", code.url);
            read.put("page", code.page);
            if (code.pos != null) read.put("pos", code.pos);
            else read.remove("pos");
            // un code ne doit pas pouvoir rattacher d'autres sites à cette série
            if (!read.has("series") && code.series.length() > 0 && Urls.sameSite(code.series, code.url)) {
                read.put("series", code.series);
            }
            if (!read.has("rule") && (code.rule.startsWith("T ")
                    || code.rule.startsWith("P " + Urls.host(code.url) + "/"))
                    && Urls.matches(code.rule, code.url)) {
                read.put("rule", code.rule);
            }
            // daté après ce qu'a noté l'autre appareil, même si son horloge avance
            read.put("updated", Math.max(read.optLong("updated"), code.updated));
            // elle continue ici une série notée « à lire » : la voilà commencée
            if ("todo".equals(read.optString("status")) && Urls.analyze(code.url).chapter) {
                Store.mark(read, "reading");
            }
            store.moved(read);
            store.put(Store.READS, read);
            store.setOption("skip:" + Urls.analyze(code.url).key, 0);
            return read.getString("id");
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
