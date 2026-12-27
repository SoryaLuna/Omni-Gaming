// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/** Les 5 sauvegardes de sécurité (mêmes fichiers que sur PC). */
final class Backups {
    private static final long SPACING = 3600000; // au plus une sauvegarde de lecture par heure
    private static final Pattern NAME =
            Pattern.compile("marque-page-\\d{4}-\\d\\d-\\d\\d_\\d\\dh\\d\\dm\\d\\d(-\\d+)?\\.json");

    private Backups() {
    }

    /** De la plus récente à la plus ancienne ; « file » donne le nom du fichier. */
    static List<JSONObject> read(File dir) {
        List<JSONObject> out = new ArrayList<JSONObject>();
        String[] names = dir.list();
        for (int i = 0; names != null && i < names.length; i++) {
            if (!NAME.matcher(names[i]).matches()) continue;
            try (InputStream in = new FileInputStream(new File(dir, names[i]))) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[4096];
                for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) bytes.write(buffer, 0, n);
                JSONObject b = new JSONObject(bytes.toString("UTF-8"));
                if (b.optJSONArray("reads") != null && b.optJSONArray("sites") != null && b.optLong("time") > 0) {
                    b.put("file", names[i]);
                    out.add(b);
                }
            } catch (IOException | JSONException e) {
                // abîmée : ignorée
            }
        }
        Collections.sort(out, new Comparator<JSONObject>() {
            @Override
            public int compare(JSONObject a, JSONObject b) {
                return Long.compare(b.optLong("time"), a.optLong("time"));
            }
        });
        return out;
    }

    /** Écrit la sauvegarde et ne garde que les 5 plus récentes. */
    static void write(File dir, JSONObject backup) throws IOException {
        if (!dir.isDirectory() && !dir.mkdirs()) throw new IOException("dossier " + dir);
        String base = "marque-page-" + new SimpleDateFormat("yyyy-MM-dd_HH'h'mm'm'ss", Locale.US)
                .format(new Date(backup.optLong("time")));
        File file = new File(dir, base + ".json");
        for (int i = 2; file.exists(); i++) file = new File(dir, base + "-" + i + ".json");
        File tmp = new File(dir, file.getName() + ".tmp");
        try (OutputStream out = new FileOutputStream(tmp)) {
            out.write(Vault.utf8(backup.toString()));
        }
        if (!tmp.renameTo(file)) throw new IOException("écriture de " + file);
        List<JSONObject> all = read(dir);
        for (int i = Cloud.SLOTS; i < all.size(); i++) new File(dir, all.get(i).optString("file")).delete();
    }

    private static String content(JSONObject b) {
        try {
            JSONObject c = new JSONObject();
            c.put("sites", b.optJSONArray("sites"));
            JSONArray reads = new JSONArray(b.optJSONArray("reads").toString());
            for (int i = 0; i < reads.length(); i++) reads.getJSONObject(i).remove("other");
            c.put("reads", reads);
            return Cloud.shape(c);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /**
     * Ajoute « now » ({time, device, deviceName, sites, reads}) si les lectures ont changé.
     * spaced : pas plus d'une par heure. Renvoie vrai si un fichier a été écrit.
     */
    static boolean add(File dir, JSONObject now, boolean spaced) {
        if (now.optJSONArray("reads").length() == 0 && now.optJSONArray("sites").length() == 0) return false;
        List<JSONObject> all = read(dir);
        JSONObject last = all.isEmpty() ? null : all.get(0);
        try {
            if (last != null) {
                if (content(last).equals(content(now))) return false;
                long before = last.optLong("time");
                // deux sauvegardes dans la même milliseconde gardent leur ordre
                if (before >= now.optLong("time") && before - now.optLong("time") < 5000) now.put("time", before + 1);
                long age = now.optLong("time") - before;
                if (spaced && age >= 0 && age < SPACING) return false;
            }
            write(dir, now);
            return true;
        } catch (IOException | JSONException e) {
            return false;
        }
    }
}
