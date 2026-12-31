// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.MalformedURLException;
import java.net.URL;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Iterator;
import java.util.List;
import java.util.Map;

/** L'espace en ligne (WebDAV : Koofr, Nextcloud…) et un passage de synchronisation (voir cloud.js). */
final class Cloud {
    static final String FILE = "marque-page.sync";
    static final int SLOTS = 5;

    private Cloud() {
    }

    static String backupFile(int slot) {
        return "marque-page-sauvegarde-" + slot + ".sync";
    }

    /** « offline », « auth », « phrase », « format », « damaged », « address », « server » ou « disk ». */
    static final class Failure extends Exception {
        final String code;

        Failure(String code) {
            super(code);
            this.code = code;
        }
    }

    /** HTTPS obligatoire : le mot de passe ne circule jamais en clair. */
    static String address(String text) throws Failure {
        URL u;
        try {
            u = new URL(text.trim());
        } catch (MalformedURLException e) {
            throw new Failure("address");
        }
        boolean here = u.getHost().equals("localhost") || u.getHost().equals("127.0.0.1");
        if (u.getHost().length() == 0
                || !(u.getProtocol().equals("https") || (here && u.getProtocol().equals("http")))) {
            throw new Failure("address");
        }
        return u.toString().replaceAll("/*$", "/");
    }

    static final class Dav {
        private final String base, auth;
        private final int timeout;

        Dav(String url, String user, String password, int timeout) throws Failure {
            base = address(url);
            auth = "Basic " + Vault.base64(Vault.utf8(user + ":" + password));
            this.timeout = timeout; // généreux : la connexion peut être très lente
        }

        private HttpURLConnection connect(String method, String name) throws IOException {
            HttpURLConnection c = (HttpURLConnection) new URL(base + name).openConnection();
            c.setRequestMethod(method);
            c.setConnectTimeout(Math.min(timeout, 20000));
            c.setReadTimeout(timeout);
            c.setUseCaches(false);
            c.setRequestProperty("Authorization", auth);
            c.setRequestProperty("Cache-Control", "no-cache");
            return c;
        }

        private static int status(HttpURLConnection c) throws IOException, Failure {
            int status = c.getResponseCode();
            if (status == 401 || status == 403) throw new Failure("auth");
            return status;
        }

        /** Le contenu du fichier, ou null s'il n'existe pas. */
        String get(String name) throws Failure {
            HttpURLConnection c = null;
            try {
                c = connect("GET", name);
                c.setRequestProperty("Accept-Encoding", "identity");
                int status = status(c);
                if (status == 404) return null;
                if (status != 200) throw new Failure("server");
                int expected = c.getContentLength();
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream out = new ByteArrayOutputStream();
                    byte[] buffer = new byte[4096];
                    for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) {
                        out.write(buffer, 0, n);
                        if (out.size() > 20000000) throw new Failure("format");
                    }
                    // réception coupée : surtout ne pas la prendre pour le fichier entier
                    if (expected >= 0 && out.size() < expected) throw new Failure("offline");
                    return out.toString("UTF-8");
                }
            } catch (IOException e) {
                throw new Failure("offline");
            } finally {
                if (c != null) c.disconnect();
            }
        }

        void put(String name, String text) throws Failure {
            HttpURLConnection c = null;
            try {
                c = connect("PUT", name);
                byte[] body = Vault.utf8(text);
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                c.setRequestProperty("Content-Type", "application/octet-stream");
                try (OutputStream out = c.getOutputStream()) {
                    out.write(body);
                }
                int status = status(c);
                if (status == 404 || status == 409) throw new Failure("address"); // dossier inexistant
                if (status < 200 || status > 299) throw new Failure("server");
            } catch (IOException e) {
                throw new Failure("offline");
            } finally {
                if (c != null) c.disconnect();
            }
        }
    }

    /** Forme comparable : mêmes données, quel que soit l'ordre des champs ou des listes, vides ignorés. */
    static String shape(Object value) {
        if (value instanceof JSONArray) {
            JSONArray a = (JSONArray) value;
            List<String> items = new ArrayList<String>();
            for (int i = 0; i < a.length(); i++) items.add(shape(a.opt(i)));
            Collections.sort(items);
            return items.toString();
        }
        if (value instanceof JSONObject) {
            JSONObject o = (JSONObject) value;
            List<String> names = new ArrayList<String>();
            for (Iterator<String> i = o.keys(); i.hasNext(); ) names.add(i.next());
            Collections.sort(names);
            StringBuilder out = new StringBuilder("{");
            for (String name : names) {
                Object v = o.opt(name);
                if (name.equals("backup") || v == null || v == JSONObject.NULL || "".equals(v)
                        || (v instanceof Number && ((Number) v).doubleValue() == 0)) continue;
                out.append(JSONObject.quote(name)).append(':').append(shape(v)).append(',');
            }
            return out.append('}').toString();
        }
        if (value instanceof Number) {
            double d = ((Number) value).doubleValue();
            return d == Math.rint(d) ? Long.toString(((Number) value).longValue()) : Double.toString(d);
        }
        return value instanceof String ? JSONObject.quote((String) value) : String.valueOf(value);
    }

    private static final class Online {
        JSONObject value; // null s'il n'y a pas de copie utilisable
        byte[] salt;
    }

    private static Online download(Dav dav, String phrase, String name) throws Failure {
        Online online = new Online();
        String text = dav.get(name);
        if (text == null || text.length() == 0) return online;
        try {
            Vault.Content content = Vault.open(text, phrase);
            online.value = new JSONObject(content.json);
            online.salt = content.salt;
        } catch (Failure e) {
            if (!e.code.equals("damaged")) throw e; // envoi coupé : on le refera
        } catch (JSONException e) {
            online.value = null;
        }
        return online;
    }

    /** Les données de l'appareil. */
    interface Local {
        /** Verrou pris entre la lecture et l'écriture : rien ne doit s'intercaler. */
        Object lock();

        JSONObject snapshot();

        void replaceAll(JSONObject data, Map<String, String> renamed);

        String device();
    }

    /** Un passage complet. replace : ignorer la copie en ligne (phrase oubliée). */
    static void sync(Dav dav, String phrase, Local local, List<JSONObject> backups, boolean replace, long now)
            throws Failure {
        Online online = replace ? new Online() : download(dav, phrase, FILE);
        Merge.Result result;
        synchronized (local.lock()) {
            JSONObject before = local.snapshot();
            result = Merge.merge(before, online.value, local.device(), now);
            if (!shape(before).equals(shape(result.local))) local.replaceAll(result.local, result.renamed);
        }
        int count = online.value == null ? 0 : online.value.optInt("backup");
        boolean send = online.value == null || !shape(online.value).equals(shape(result.cloud));
        for (int i = Math.max(0, backups.size() - SLOTS); i < backups.size(); i++) {
            dav.put(backupFile(count % SLOTS + 1), Vault.seal(backups.get(i).toString(), phrase, online.salt));
            count++;
            send = true;
        }
        if (send) {
            try {
                if (count > 0) result.cloud.put("backup", count);
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
            dav.put(FILE, Vault.seal(result.cloud.toString(), phrase, online.salt));
        }
    }

    /** Les sauvegardes en ligne, de la plus récente à la plus ancienne. */
    static List<JSONObject> onlineBackups(Dav dav, String phrase) throws Failure {
        List<JSONObject> found = new ArrayList<JSONObject>();
        for (int slot = 1; slot <= SLOTS; slot++) {
            try {
                JSONObject value = download(dav, phrase, backupFile(slot)).value;
                if (value != null) found.add(value);
            } catch (Failure e) {
                if (!e.code.equals("phrase") && !e.code.equals("format")) throw e; // ancienne phrase
            }
        }
        Collections.sort(found, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                return Long.compare(b.optLong("time"), a.optLong("time"));
            }
        });
        return found;
    }
}
