// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileReader;
import java.io.FileWriter;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Sites et suivis de lecture, enregistrés sur le téléphone au format JSON. */
final class Store implements Cloud.Local {
    static final String SITES = "sites"; // {id, name, url, edited}
    // status : voir Library.STATUSES (absent : « en cours »)
    static final String READS = "reads"; // {id, title, url, page, pos, updated, added, series, rule, other, status, statusAt, cover}
    private static final Object LOCK = new Object(); // la synchronisation écrit depuis un autre fil

    private final Context context;
    private final SharedPreferences prefs;

    Store(Context context) {
        this.context = context.getApplicationContext();
        prefs = context.getSharedPreferences("lectures", Context.MODE_PRIVATE);
    }

    private JSONArray array(String name) {
        try {
            return new JSONArray(prefs.getString(name, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    private void write(String name, JSONArray a) {
        prefs.edit().putString(name, a.toString()).apply();
    }

    List<JSONObject> all(String name) {
        JSONArray a = array(name);
        List<JSONObject> out = new ArrayList<JSONObject>();
        for (int i = 0; i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null) out.add(o);
        }
        if (name.equals(READS)) {
            Collections.sort(out, new Comparator<JSONObject>() {
                @Override
                public int compare(JSONObject x, JSONObject y) {
                    return Long.valueOf(y.optLong("updated")).compareTo(x.optLong("updated"));
                }
            });
        }
        return out;
    }

    private JSONObject aliases() {
        try {
            return new JSONObject(prefs.getString("alias", "{}"));
        } catch (JSONException e) {
            return new JSONObject();
        }
    }

    JSONObject byId(String name, String id) {
        List<JSONObject> all = all(name);
        JSONObject alias = aliases(); // la synchronisation peut avoir changé l'identifiant
        for (int hops = 0; hops < 8 && id != null; hops++) {
            for (JSONObject o : all) {
                if (o.optString("id").equals(id)) return o;
            }
            id = alias.optString(id, null);
        }
        return null;
    }

    /** Ajoute ou remplace l'élément (selon son identifiant, créé au besoin). */
    void put(String name, JSONObject item) {
        synchronized (LOCK) {
            save(name, item);
        }
        LectureSync.get(context).edited();
    }

    private void save(String name, JSONObject item) {
        try {
            if (item.optString("id").length() == 0) item.put("id", UUID.randomUUID().toString());
            JSONArray a = array(name);
            for (int i = 0; i < a.length(); i++) {
                if (a.getJSONObject(i).optString("id").equals(item.getString("id"))) {
                    a.put(i, item);
                    write(name, a);
                    return;
                }
            }
            a.put(item);
            write(name, a);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    void remove(String name, String id) {
        remove(name, id, false);
    }

    /** Suppression voulue, transmise aux autres appareils. onlyId : doublon d'une série qu'on garde. */
    void remove(String name, String id, boolean onlyId) {
        JSONObject item = byId(name, id);
        if (item == null) return;
        LectureSync.get(context).beforeDelete(name, item.optString("id"));
        synchronized (LOCK) {
            JSONArray a = array(name), kept = new JSONArray();
            for (int i = 0; i < a.length(); i++) {
                JSONObject o = a.optJSONObject(i);
                if (o != null && !o.optString("id").equals(item.optString("id"))) kept.put(o);
            }
            write(name, kept);
            try {
                JSONObject gone = new JSONObject();
                gone.put("kind", name);
                gone.put("id", item.optString("id"));
                gone.put("key", onlyId ? "" : Merge.keyOf(name, item));
                gone.put("time", Merge.stamp(System.currentTimeMillis(), item.optLong("updated"),
                        item.optLong("edited"), item.optLong("added"), item.optLong("statusAt")));
                write("gone", array("gone").put(gone));
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
        LectureSync.get(context).edited();
    }

    /* ---------- ce qui sert à la synchronisation ---------- */

    @Override
    public Object lock() {
        return LOCK;
    }

    @Override
    public JSONObject snapshot() {
        synchronized (LOCK) {
            try {
                JSONObject data = new JSONObject();
                data.put(SITES, array(SITES));
                data.put(READS, array(READS));
                data.put("gone", array("gone"));
                return data;
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
    }

    /** Résultat d'une synchronisation ou d'une restauration. */
    @Override
    public void replaceAll(JSONObject data, Map<String, String> renamed) {
        synchronized (LOCK) {
            SharedPreferences.Editor edit = prefs.edit();
            for (String name : new String[]{SITES, READS, "gone"}) {
                JSONArray a = data.optJSONArray(name);
                if (a != null) edit.putString(name, a.toString());
            }
            if (renamed != null && !renamed.isEmpty()) {
                JSONObject alias = aliases();
                try {
                    for (Map.Entry<String, String> e : renamed.entrySet()) {
                        alias.put(e.getKey(), e.getValue());
                        alias.remove(e.getValue());
                    }
                } catch (JSONException e) {
                    throw new IllegalStateException(e);
                }
                edit.putString("alias", alias.toString());
            }
            edit.apply();
        }
    }

    /** Identifiant de cet appareil, hors de la sauvegarde Android : un nouvel appareil a le sien. */
    @Override
    public String device() {
        synchronized (LOCK) {
            File file = new File(context.getNoBackupFilesDir(), "lectures-appareil");
            try (BufferedReader in = new BufferedReader(new FileReader(file))) {
                String id = in.readLine();
                if (id != null && id.length() > 0) return id;
            } catch (IOException e) {
                // premier lancement
            }
            String id = UUID.randomUUID().toString().substring(0, 8);
            try (FileWriter out = new FileWriter(file)) {
                out.write(id);
            } catch (IOException e) {
                throw new IllegalStateException(e);
            }
            return id;
        }
    }

    /** Nom montré sur les autres appareils. */
    String deviceName() {
        return context.getResources().getConfiguration().smallestScreenWidthDp >= 600 ? "tablette" : "téléphone";
    }

    /** La lectrice en est là, ici et maintenant : à noter avant d'enregistrer un marque-page. */
    void moved(JSONObject read) {
        try {
            JSONObject other = read.optJSONObject("other");
            read.put("updated", Merge.stamp(System.currentTimeMillis(), read.optLong("updated"),
                    other == null ? 0 : other.optLong("updated")));
            read.put("device", device());
            read.put("deviceName", deviceName());
            read.remove("other");
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    void rename(String id, String title) {
        JSONObject read = byId(READS, id);
        if (read == null || title.length() == 0) return;
        try {
            read.put("title", title);
            read.put("edited", Merge.stamp(System.currentTimeMillis(), read.optLong("edited")));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        put(READS, read);
    }

    void setStatus(String id, String status) {
        JSONObject read = byId(READS, id);
        if (read == null || !Library.isStatus(status)) return;
        mark(read, status);
        put(READS, read);
    }

    /** Note le statut et sa date, sans enregistrer. */
    static void mark(JSONObject read, String status) {
        try {
            read.put("status", status);
            read.put("statusAt", Merge.stamp(System.currentTimeMillis(), read.optLong("statusAt")));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Une série notée à la main, pas encore commencée ; « url » (sa fiche) est facultative. */
    String addSeries(String title, String url) {
        long now = System.currentTimeMillis();
        JSONObject read = new JSONObject();
        try {
            read.put("title", title);
            read.put("url", url == null ? "" : url);
            read.put("page", "");
            read.put("updated", 0);
            read.put("added", now);
            read.put("status", "todo");
            read.put("statusAt", now);
            if (url != null && url.length() > 0) read.put("series", url);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        put(READS, read);
        if (url != null && url.length() > 0) setOption("skip:" + Urls.analyze(url).key, 0);
        return read.optString("id");
    }

    void putSite(JSONObject site) {
        try {
            site.put("edited", Merge.stamp(System.currentTimeMillis(), site.optLong("edited")));
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        put(SITES, site);
    }

    /** « Ici » ou « sur l'autre appareil » : le choix devient la place de la série. */
    void choosePlace(String id, boolean other) {
        JSONObject read = byId(READS, id);
        JSONObject place = read == null ? null : read.optJSONObject("other");
        if (place == null) return;
        if (other) {
            try {
                read.remove("other");
                for (String name : new String[]{"url", "page", "updated", "device", "deviceName", "pos"}) {
                    if (place.has(name)) read.put(name, place.get(name));
                    else read.remove(name);
                }
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        } else moved(read);
        put(READS, read);
    }

    /** Réglages d'affichage (vue et tri). */
    int option(String name, int fallback) {
        return prefs.getInt(name, fallback);
    }

    void setOption(String name, int value) {
        prefs.edit().putInt(name, value).apply();
    }

    /** Réglage en texte, propre à cet appareil (jamais synchronisé). */
    String text(String name) {
        return prefs.getString(name, "");
    }

    void setText(String name, String value) {
        prefs.edit().putString(name, value).apply();
    }

    /** L'affiche de la série, sinon la première page du chapitre en cours. */
    String picture(JSONObject read) {
        String cover = read.optString("cover");
        return cover.length() > 0 ? cover : text("page:" + read.optString("id"));
    }

    /** Le suivi auquel appartient cette page, ou null. */
    JSONObject findRead(String url) {
        String canonical = Urls.canonical(url);
        if (canonical.length() == 0) return null;
        List<JSONObject> reads = all(READS);
        for (JSONObject r : reads) {
            if (Urls.canonical(r.optString("url")).equals(canonical)) return r;
        }
        Urls.Info page = Urls.analyze(url);
        if (page.chapter) {
            for (JSONObject r : reads) {
                if (Urls.analyze(r.optString("url")).key.equals(page.key)) return r;
            }
        }
        for (JSONObject r : reads) {
            if (Urls.related(url, r.optString("url"), r.optString("series"), r.optString("rule"))) return r;
        }
        return null;
    }
}
