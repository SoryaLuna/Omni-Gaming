package io.github.soryaluna.omnigaming;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 2.1.5 : l'annuaire libre des radios (radio-browser.info). La page n'a pas le droit d'aller sur le réseau : c'est Android qui demande,
 * et seulement cette recherche, ou une adresse de radio tapée à la main. Aucune information sur la personne n'est envoyée. Le tri des réponses est celui du PC (core/radio.js).
 * Java ordinaire, sans Android : essayé aussi sur PC.
 */
final class Radios {
    private static final String SERVERS = "https://all.api.radio-browser.info/json/servers";
    private static final String[] FALLBACK = { "de1.api.radio-browser.info", "fi1.api.radio-browser.info" };
    private static final Pattern SERVER = Pattern.compile("\"name\"\\s*:\\s*\"([a-z0-9-]+\\.api\\.radio-browser\\.info)\"");
    private static final Pattern IPV4 = Pattern.compile("(\\d+)\\.(\\d+)\\.(\\d+)\\.(\\d+)");
    private static final int MAX = 4 * 1024 * 1024;
    private static List<String> hosts;

    private Radios() { }

    /** La seule demande permise : une recherche dans l'annuaire. */
    static boolean isSearch(String path) {
        return path != null && path.length() < 600 && path.matches("/json/stations/search\\?[A-Za-z0-9=&%+._*-]*");
    }

    /** Une adresse de radio utilisable : http ou https, jamais ce téléphone ni le réseau de la maison. */
    static boolean playable(String address) {
        if (address == null || address.length() > 500) return false;
        try {
            URL url = new URL(address);
            String scheme = url.getProtocol();
            if (!"http".equals(scheme) && !"https".equals(scheme)) return false;
            return url.getUserInfo() == null && !local(url.getHost());
        } catch (IOException e) {
            return false;
        }
    }

    static boolean local(String host) {
        String h = host == null ? "" : host.toLowerCase(java.util.Locale.ROOT);
        if (h.startsWith("[") && h.endsWith("]")) h = h.substring(1, h.length() - 1);
        if (h.endsWith(".")) h = h.substring(0, h.length() - 1);
        if (h.length() == 0 || h.equals("localhost") || h.endsWith(".localhost") || h.endsWith(".local") || h.endsWith(".lan") || h.endsWith(".home")) return true;
        if (h.indexOf(':') >= 0) return h.equals("::") || h.equals("::1") || h.startsWith("fe80:") || h.startsWith("fc") || h.startsWith("fd") || h.startsWith("::ffff:");
        Matcher m = IPV4.matcher(h);
        if (!m.matches()) return false;
        int a, b;
        try {
            a = Integer.parseInt(m.group(1));
            b = Integer.parseInt(m.group(2));
        } catch (NumberFormatException e) {
            return true;
        }
        return a == 0 || a == 10 || a == 127 || (a == 100 && b >= 64 && b < 128) || (a == 169 && b == 254) || (a == 172 && b >= 16 && b < 32)
                || (a == 192 && b == 168) || a >= 224;
    }

    /**
     * Une radio tapée à la main : ce que son adresse répond, en JSON {url, type, text} (l'adresse d'arrivée, son type et, pour une liste
     * « .m3u » ou « .pls », ses premières lignes). Le jugement est celui du PC (core/radio.js). Les renvois sont suivis un par un :
     * chaque adresse est vérifiée avant d'être demandée.
     */
    static String look(String address, String agent) throws IOException {
        String url = address;
        for (int hop = 0; hop < 4; hop++) {
            if (!playable(url)) throw new IOException("adresse refusée");
            HttpURLConnection link = (HttpURLConnection) new URL(url).openConnection();
            link.setConnectTimeout(12000);
            link.setReadTimeout(12000);
            link.setInstanceFollowRedirects(false);
            link.setRequestProperty("User-Agent", agent);
            link.setRequestProperty("Icy-MetaData", "0");
            try {
                int code = link.getResponseCode();
                if (code >= 300 && code < 400) {
                    String to = link.getHeaderField("Location");
                    if (to == null) throw new IOException("réponse " + code);
                    url = new URL(new URL(url), to).toString();
                    continue;
                }
                if (code != 200) throw new IOException("réponse " + code);
                String type = link.getContentType() == null ? "" : link.getContentType();
                // pas de close() : sur un flux sans fin, c'est disconnect() qui coupe
                InputStream in = link.getInputStream();
                String text = "";
                if (isList(address, type) || isList(url, type)) text = head(in, 65536);
                else if (in.read() < 0) throw new IOException("réponse vide");
                return "{\"url\":" + quote(url) + ",\"type\":" + quote(type) + ",\"text\":" + quote(text) + "}";
            } finally {
                link.disconnect();
            }
        }
        throw new IOException("trop de renvois");
    }

    private static boolean isList(String url, String type) {
        String t = type.toLowerCase(java.util.Locale.ROOT);
        if (t.contains("mpegurl") || t.contains("scpls") || t.contains("pls+xml")) return true;
        int q = url.indexOf('?');
        String path = (q < 0 ? url : url.substring(0, q)).toLowerCase(java.util.Locale.ROOT);
        return path.endsWith(".pls") || path.endsWith(".m3u") || path.endsWith(".m3u8");
    }

    private static String head(InputStream in, int max) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buffer = new byte[4096];
        int n;
        while (bytes.size() < max && (n = in.read(buffer, 0, Math.min(buffer.length, max - bytes.size()))) > 0) bytes.write(buffer, 0, n);
        return bytes.toString("ISO-8859-1");
    }

    private static String quote(String s) {
        StringBuilder out = new StringBuilder("\"");
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (c == '"' || c == '\\') out.append('\\').append(c);
            else if (c < 32) out.append(String.format("\\u%04x", (int) c));
            else out.append(c);
        }
        return out.append('"').toString();
    }

    private static synchronized List<String> servers(String agent) {
        if (hosts != null) return hosts;
        List<String> found = new ArrayList<String>();
        try {
            Matcher m = SERVER.matcher(read(SERVERS, agent, 8000));
            while (m.find()) if (!found.contains(m.group(1))) found.add(m.group(1));
        } catch (IOException e) {
            // liste de secours
        }
        Collections.shuffle(found);
        if (found.isEmpty()) Collections.addAll(found, FALLBACK);
        hosts = found;
        return found;
    }

    private static synchronized void forget() {
        hosts = null;
    }

    /** La réponse de l'annuaire (du texte JSON) ; trois serveurs sont essayés. */
    static String search(String path, String agent) throws IOException {
        if (!isSearch(path)) throw new IOException("demande refusée");
        IOException last = new IOException("annuaire injoignable");
        List<String> list = servers(agent);
        for (int i = 0; i < list.size() && i < 3; i++) {
            try {
                return read("https://" + list.get(i) + path, agent, 12000);
            } catch (IOException e) {
                last = e;
            }
        }
        forget();   // la prochaine fois, la liste des serveurs est redemandée
        throw last;
    }

    private static String read(String address, String agent, int wait) throws IOException {
        HttpURLConnection link = (HttpURLConnection) URI.create(address).toURL().openConnection();
        link.setConnectTimeout(wait);
        link.setReadTimeout(wait);
        link.setRequestProperty("User-Agent", agent);
        try {
            if (link.getResponseCode() != 200) throw new IOException("réponse " + link.getResponseCode());
            InputStream in = link.getInputStream();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[65536];
            int n;
            while ((n = in.read(buffer)) > 0) {
                bytes.write(buffer, 0, n);
                if (bytes.size() > MAX) throw new IOException("réponse trop grosse");
            }
            in.close();
            return bytes.toString("UTF-8");
        } finally {
            link.disconnect();
        }
    }
}
