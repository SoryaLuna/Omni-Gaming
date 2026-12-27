// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.List;

/**
 * La page « Lecture » d'Omni pour Android : ce qu'elle affiche et ce qu'elle demande. La page ne reçoit jamais
 * l'adresse e-mail, le mot de passe d'application ni la phrase secrète de Koofr ; la synchronisation Koofr ne
 * contient que les lectures et les sites ajoutés, rien d'autre d'Omni.
 */
public final class Reading implements LectureSync.Listener {
    /** L'écran d'Omni. */
    public interface Page {
        void readingChanged();
    }

    /** Fin d'une demande : « message » vide si rien à dire. */
    public interface Done {
        void done(boolean ok, String message);
    }

    private final Activity activity;
    private final Page page;
    private final Store store;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<JSONObject> saved = new ArrayList<JSONObject>(); // dernières sauvegardes listées
    private boolean opening, visible;

    public Reading(Activity activity, Page page) {
        this.activity = activity;
        this.page = page;
        store = new Store(activity);
    }

    private LectureSync sync() {
        return LectureSync.get(activity);
    }

    public void start() {
        visible = true;
        sync().listen(this);
        sync().screenStarted();
        page.readingChanged(); // on a pu lire depuis le lecteur
    }

    public void stop() {
        visible = false;
        sync().forget(this);
        sync().backup(true); // au plus une sauvegarde par heure
        sync().screenStopped();
    }

    @Override
    public void syncStatus() {
        page.readingChanged();
    }

    @Override
    public void syncChanged() {
        page.readingChanged();
    }

    private void later(Runnable run) {
        main.post(run);
    }

    private void toast(String text) {
        Toast.makeText(activity, text, Toast.LENGTH_LONG).show();
    }

    /* ---------- ce que la page affiche ---------- */

    private static String siteName(List<JSONObject> sites, String url) {
        for (JSONObject site : sites) {
            if (Urls.sameSite(site.optString("url"), url)) return site.optString("name");
        }
        return Urls.host(url);
    }

    public String data() {
        try {
            JSONObject out = new JSONObject();
            List<JSONObject> sites = store.all(Store.SITES);
            JSONArray reads = new JSONArray();
            for (JSONObject r : store.all(Store.READS)) {
                String url = r.optString("url");
                String status = Library.STATUSES[Library.statusOf(r.optString("status"))];
                String where = Places.where(r);
                JSONObject pos = r.optJSONObject("pos");
                JSONObject o = new JSONObject();
                o.put("id", r.optString("id"));
                o.put("title", r.optString("title"));
                o.put("status", status);
                o.put("subtitle", Library.subtitle(r.optString("status"), r.optString("page"), url, where));
                o.put("chapter", Library.chapterLabel(r.optString("page"), url));
                o.put("where", where);
                o.put("site", url.length() > 0 ? siteName(sites, url) : "");
                o.put("hasUrl", url.length() > 0);
                o.put("updated", r.optLong("updated"));
                o.put("progress", pos == null ? 0 : pos.optDouble("ratio", 0));
                String cover = r.optString("cover");
                o.put("cover", cover.length() > 0 ? String.valueOf(cover.hashCode()) : "");
                JSONObject other = r.optJSONObject("other");
                if (other != null) {
                    String device = other.optString("deviceName");
                    o.put("other", device.length() > 0 ? device : "un autre appareil");
                }
                reads.put(o);
            }
            out.put("reads", reads);
            JSONArray list = new JSONArray();
            for (JSONObject s : sites) {
                list.put(new JSONObject().put("id", s.optString("id")).put("name", s.optString("name"))
                        .put("url", s.optString("url")));
            }
            out.put("sites", list);
            LectureSync sync = sync();
            out.put("sync", new JSONObject().put("on", sync.configured()).put("state", sync.state())
                    .put("message", LectureSync.message(sync.error())).put("last", sync.lastSync()));
            return out.toString();
        } catch (JSONException e) {
            return "";
        }
    }

    /** La couverture d'une série (octets JPEG), ou null. Hors du fil principal. */
    public byte[] cover(String id) {
        JSONObject read = store.byId(Store.READS, id);
        if (read == null) return null;
        return Covers.get(activity).jpeg(read.optString("cover"), read.optString("url"));
    }

    /* ---------- lire ---------- */

    private void reader(String extra, String value) {
        activity.startActivity(new Intent(activity, ReaderActivity.class).putExtra(extra, value));
    }

    /** La synchronisation d'abord (3 secondes au plus), puis « Où reprendre ? » s'il le faut. */
    public void open(final String id) {
        later(new Runnable() {
            @Override
            public void run() {
                if (opening || store.byId(Store.READS, id) == null) return;
                opening = true;
                final Toast wait = Toast.makeText(activity, "Synchronisation…", Toast.LENGTH_SHORT);
                final Runnable slow = new Runnable() {
                    @Override
                    public void run() {
                        wait.show();
                    }
                };
                main.postDelayed(slow, 600);
                sync().refresh(3000, new Runnable() {
                    @Override
                    public void run() {
                        main.removeCallbacks(slow);
                        wait.cancel();
                        opening = false;
                        if (!visible || activity.isFinishing()) return;
                        final JSONObject latest = store.byId(Store.READS, id);
                        if (latest == null || latest.optString("url").length() == 0) {
                            page.readingChanged();
                        } else if (latest.optJSONObject("other") != null) {
                            Places.ask(activity, store, latest, new Places.Chosen() {
                                @Override
                                public void chosen(boolean other) {
                                    reader(ReaderActivity.EXTRA_READ, latest.optString("id"));
                                }
                            });
                        } else reader(ReaderActivity.EXTRA_READ, latest.optString("id"));
                    }
                });
            }
        });
    }

    /** L'accueil d'un site de lecture ajouté. */
    public void openSite(final String siteId) {
        later(new Runnable() {
            @Override
            public void run() {
                JSONObject site = store.byId(Store.SITES, siteId);
                if (site != null) reader(ReaderActivity.EXTRA_URL, site.optString("url"));
            }
        });
    }

    /** L'accueil du site d'une série. */
    public void openHome(final String readId) {
        later(new Runnable() {
            @Override
            public void run() {
                JSONObject read = store.byId(Store.READS, readId);
                if (read == null) return;
                String url = read.optString("url");
                for (JSONObject site : store.all(Store.SITES)) {
                    if (Urls.sameSite(site.optString("url"), url)) {
                        reader(ReaderActivity.EXTRA_URL, site.optString("url"));
                        return;
                    }
                }
                int slash = url.indexOf('/', url.indexOf("//") + 2);
                if (url.length() > 0) reader(ReaderActivity.EXTRA_URL, slash < 0 ? url : url.substring(0, slash + 1));
            }
        });
    }

    /* ---------- ranger ---------- */

    public void add(final String title, final String address, final Done then) {
        later(new Runnable() {
            @Override
            public void run() {
                String name = title.trim(), typed = address.trim();
                String url = typed.length() == 0 ? "" : Urls.normalizeInput(typed);
                if (url == null) {
                    then.done(false, "Adresse non valide.");
                    return;
                }
                if (name.length() == 0 && url.length() > 0) name = Urls.seriesName("", url);
                if (name.length() == 0) {
                    then.done(false, "Indique un titre.");
                    return;
                }
                JSONObject known = url.length() > 0 ? store.findRead(url) : null;
                for (JSONObject r : store.all(Store.READS)) {
                    if (known == null && Library.plain(r.optString("title")).equals(Library.plain(name))) known = r;
                }
                if (known != null) {
                    then.done(false, "Cette série est déjà dans la bibliothèque.");
                    return;
                }
                store.addSeries(name, url);
                page.readingChanged();
                then.done(true, "");
            }
        });
    }

    public void saveSite(final String id, final String address, final String label, final Done then) {
        later(new Runnable() {
            @Override
            public void run() {
                String url = Urls.normalizeInput(address.trim());
                if (url == null) {
                    then.done(false, "Adresse non valide.");
                    return;
                }
                String name = label.trim();
                JSONObject site = id.length() > 0 ? store.byId(Store.SITES, id) : null;
                if (site == null) { // la même adresse ne s'ajoute pas deux fois
                    for (JSONObject other : store.all(Store.SITES)) {
                        if (Urls.canonical(other.optString("url")).equals(Urls.canonical(url))) site = other;
                    }
                    if (site != null && name.length() == 0) {
                        then.done(false, "Ce site est déjà dans la liste.");
                        return;
                    }
                    if (site == null) site = new JSONObject();
                }
                try {
                    site.put("url", url);
                    site.put("name", name.length() > 0 ? name : Urls.host(url));
                } catch (JSONException e) {
                    throw new IllegalStateException(e);
                }
                store.putSite(site);
                page.readingChanged();
                then.done(true, "");
            }
        });
    }

    public void removeSite(final String id) {
        later(new Runnable() {
            @Override
            public void run() {
                store.remove(Store.SITES, id);
                page.readingChanged();
            }
        });
    }

    public void status(final String id, final String status) {
        later(new Runnable() {
            @Override
            public void run() {
                store.setStatus(id, status);
                page.readingChanged();
            }
        });
    }

    public void rename(final String id, final String title) {
        later(new Runnable() {
            @Override
            public void run() {
                store.rename(id, title.trim());
                page.readingChanged();
            }
        });
    }

    /** Ne plus suivre : la série n'est pas recréée toute seule au chapitre suivant. */
    public void remove(final String id) {
        later(new Runnable() {
            @Override
            public void run() {
                JSONObject read = store.byId(Store.READS, id);
                if (read == null) return;
                store.remove(Store.READS, read.optString("id"));
                if (read.optString("url").length() > 0) {
                    store.setOption("skip:" + Urls.analyze(read.optString("url")).key, 1);
                }
                page.readingChanged();
            }
        });
    }

    /* ---------- Koofr ---------- */

    public void setup(final String user, final String password, final String phrase, final boolean replace,
            final Done then) {
        later(new Runnable() {
            @Override
            public void run() {
                sync().setup("", user, password, phrase, replace, new LectureSync.Result() {
                    @Override
                    public void done(String code) {
                        page.readingChanged();
                        then.done(code == null, code == null ? "" : code.equals("phrase")
                                ? "phrase" : LectureSync.message(code));
                    }
                });
            }
        });
    }

    public void syncNow(final Done then) {
        later(new Runnable() {
            @Override
            public void run() {
                sync().run(new LectureSync.Result() {
                    @Override
                    public void done(String code) {
                        page.readingChanged();
                        then.done(code == null, LectureSync.message(code));
                    }
                });
            }
        });
    }

    public void disable() {
        later(new Runnable() {
            @Override
            public void run() {
                sync().disable();
                page.readingChanged();
            }
        });
    }

    /* ---------- sauvegardes ---------- */

    /** « message » : la liste [{n, time, device, count}] en JSON. */
    public void backups(final Done then) {
        later(new Runnable() {
            @Override
            public void run() {
                sync().backups(new LectureSync.Found() {
                    @Override
                    public void done(List<JSONObject> backups, boolean online) {
                        saved.clear();
                        saved.addAll(backups);
                        JSONArray list = new JSONArray();
                        try {
                            for (int i = 0; i < backups.size(); i++) {
                                JSONObject b = backups.get(i);
                                JSONArray reads = b.optJSONArray(Store.READS);
                                list.put(new JSONObject().put("n", i).put("time", b.optLong("time"))
                                        .put("device", b.optString("deviceName"))
                                        .put("count", reads == null ? 0 : reads.length()));
                            }
                        } catch (JSONException e) {
                            throw new IllegalStateException(e);
                        }
                        then.done(online, list.toString());
                    }
                });
            }
        });
    }

    public void restore(final int index) {
        later(new Runnable() {
            @Override
            public void run() {
                if (index < 0 || index >= saved.size()) return;
                sync().restore(saved.get(index));
                toast("Sauvegarde restaurée.");
                page.readingChanged();
            }
        });
    }

    /* ---------- le QR code commun avec le PC ---------- */

    /** Ce que le téléphone envoie au PC : les lectures et les sites, rien d'autre. */
    public String snapshot() {
        JSONObject data = store.snapshot();
        JSONArray reads = data.optJSONArray(Store.READS);
        for (int i = 0; reads != null && i < reads.length(); i++) reads.optJSONObject(i).remove("other");
        return data.toString();
    }

    /** Réunit ce que le PC renvoie avec les lectures d'ici (mêmes règles que Koofr). */
    public boolean receive(String json) {
        try {
            final JSONObject theirs = Merge.clean(new JSONObject(json));
            synchronized (store.lock()) { // ce qui a été lu pendant l'échange est gardé
                JSONObject before = store.snapshot();
                Merge.Result result = Merge.merge(before, theirs, store.device(), System.currentTimeMillis());
                if (Cloud.shape(before).equals(Cloud.shape(result.local))) return true;
                sync().backup(false); // par prudence, avant de modifier
                store.replaceAll(result.local, result.renamed);
            }
            sync().edited();
            later(new Runnable() {
                @Override
                public void run() {
                    page.readingChanged();
                }
            });
            return true;
        } catch (JSONException e) {
            return false;
        } catch (RuntimeException e) {
            return false;
        }
    }

    /**
     * Un QR code « continuer ailleurs » (PC, téléphone ou tablette) : rien ne se fait sans confirmation.
     * Renvoie faux si ce n'est pas un tel code.
     */
    public boolean code(String text) {
        final QrCodes.Code code = QrCodes.parse(text);
        if (code == null || !(code.kind.equals(QrCodes.PLACE) || code.kind.equals(QrCodes.NEWER))) return false;
        later(new Runnable() {
            @Override
            public void run() {
                if (code.kind.equals(QrCodes.NEWER)) {
                    toast("Ce code vient d'une version plus récente : mets Omni à jour sur cet appareil.");
                    return;
                }
                resume(code);
            }
        });
        return true;
    }

    private void resume(final QrCodes.Code code) {
        JSONObject sent = new JSONObject();
        try {
            if (code.pos != null) sent.put("pos", code.pos);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
        JSONObject here = store.findRead(code.url);
        String title = here != null ? here.optString("title")
                : code.title.length() > 0 ? code.title : Urls.host(code.url);
        String where = Places.where(sent);
        String message = (code.page.length() > 0 ? code.page + "\n" : "")
                + (where.length() > 0 ? where + " · " : "") + Urls.host(code.url)
                + (code.device.length() > 0 ? " · envoyé par : " + code.device : "");
        if (here != null) {
            String at = Places.where(here);
            message += "\n\nIci, tu en étais à : " + here.optString("page") + (at.length() > 0 ? " (" + at + ")" : "");
        }
        new AlertDialog.Builder(activity)
                .setTitle("Continuer « " + title + " » ?")
                .setMessage(message)
                .setNegativeButton("Annuler", null)
                .setPositiveButton("Continuer", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        String id = QrCodes.apply(store, code);
                        page.readingChanged();
                        reader(ReaderActivity.EXTRA_READ, id);
                    }
                })
                .show();
    }
}
