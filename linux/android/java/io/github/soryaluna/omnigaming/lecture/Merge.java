// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/** Réunit les lectures de plusieurs appareils sans rien perdre (mêmes règles que pc/src/core/merge.js). */
final class Merge {
    private static final long FORGET = 180L * 24 * 3600 * 1000; // une suppression est retenue six mois

    private Merge() {
    }

    static final class Result {
        final JSONObject local;                                    // à garder sur cet appareil
        final JSONObject cloud;                                    // à mettre en ligne
        final Map<String, String> renamed = new HashMap<String, String>();

        Result() {
            local = new JSONObject();
            cloud = new JSONObject();
        }
    }

    private static String seriesKey(String url) {
        Urls.Info page = Urls.analyze(url);
        return page.chapter ? page.key : Urls.canonical(url);
    }

    static String keyOf(String kind, JSONObject item) {
        return kind.equals(Store.SITES) ? Urls.canonical(item.optString("url")) : seriesKey(item.optString("url"));
    }

    /** Deux marque-pages créés chacun de leur côté suivent-ils la même série ? */
    private static boolean sameSeries(JSONObject a, JSONObject b) {
        String x = Urls.canonical(a.optString("url")), y = Urls.canonical(b.optString("url"));
        if (x.length() == 0 || y.length() == 0) return false;
        return x.equals(y) || seriesKey(a.optString("url")).equals(seriesKey(b.optString("url")))
                || Urls.related(a.optString("url"), b.optString("url"), b.optString("series"), b.optString("rule"))
                || Urls.related(b.optString("url"), a.optString("url"), a.optString("series"), a.optString("rule"));
    }

    private static boolean sameItem(String kind, JSONObject a, JSONObject b) {
        if (kind.equals(Store.READS)) return sameSeries(a, b);
        String x = Urls.canonical(a.optString("url"));
        return x.length() > 0 && x.equals(Urls.canonical(b.optString("url")));
    }

    /** « Où j'en suis » : la partie d'un marque-page qui change en lisant. */
    private static JSONObject placeOf(JSONObject r) throws JSONException {
        JSONObject p = new JSONObject();
        p.put("url", r.optString("url"));
        p.put("page", r.optString("page"));
        if (r.optJSONObject("pos") != null) p.put("pos", r.optJSONObject("pos"));
        p.put("updated", r.optLong("updated"));
        p.put("device", r.optString("device"));
        p.put("deviceName", r.optString("deviceName"));
        return p;
    }

    /** Date d'un changement fait maintenant : après ce qu'on a déjà vu, même si une horloge retarde. */
    static long stamp(long now, long... seen) {
        for (long v : seen) now = Math.max(now, v + 1);
        return now;
    }

    private static boolean isNumber(JSONObject o, String name) {
        return o.opt(name) instanceof Number;
    }

    /** Le même endroit, à une demi-image près : inutile de demander lequel reprendre. */
    private static boolean samePlace(JSONObject a, JSONObject b) {
        if (!Urls.canonical(a.optString("url")).equals(Urls.canonical(b.optString("url")))) return false;
        JSONObject p = a.optJSONObject("pos"), q = b.optJSONObject("pos");
        if (p == null || q == null) return p == null && q == null;
        if (isNumber(p, "sel") || isNumber(q, "sel")) {
            if (!isNumber(p, "sel") || !isNumber(q, "sel") || p.optDouble("sel") != q.optDouble("sel")) return false;
        }
        if (isNumber(p, "n") && isNumber(q, "n")) {
            return p.optDouble("n") == q.optDouble("n")
                    && Math.abs(p.optDouble("frac", 0) - q.optDouble("frac", 0)) <= 0.5;
        }
        return Math.abs(p.optDouble("ratio", 0) - q.optDouble("ratio", 0)) <= 0.03;
    }

    /* ---------- regroupement ---------- */

    private static final class Group {
        JSONObject mine;
        final List<JSONObject> all = new ArrayList<JSONObject>();

        boolean hasId(String id) {
            for (JSONObject m : all) {
                if (m.optString("id").equals(id)) return true;
            }
            return false;
        }
    }

    private static List<JSONObject> list(JSONObject data, String name) {
        List<JSONObject> out = new ArrayList<JSONObject>();
        JSONArray a = data == null ? null : data.optJSONArray(name);
        for (int i = 0; a != null && i < a.length(); i++) {
            JSONObject o = a.optJSONObject(i);
            if (o != null) out.add(o);
        }
        return out;
    }

    private static List<Group> join(String kind, List<JSONObject> mine, List<JSONObject> theirs) {
        List<Group> groups = new ArrayList<Group>();
        for (JSONObject m : mine) {
            Group g = new Group();
            g.mine = m;
            g.all.add(m);
            groups.add(g);
        }
        List<JSONObject> later = new ArrayList<JSONObject>();
        for (JSONObject t : theirs) {
            Group found = byId(groups, t.optString("id"));
            if (found != null) found.all.add(t);
            else later.add(t);
        }
        for (JSONObject t : later) {
            Group found = byId(groups, t.optString("id"));
            for (int i = 0; found == null && i < groups.size(); i++) {
                for (JSONObject m : groups.get(i).all) {
                    if (sameItem(kind, m, t)) {
                        found = groups.get(i);
                        break;
                    }
                }
            }
            if (found == null) {
                found = new Group();
                groups.add(found);
            }
            found.all.add(t);
        }
        return groups;
    }

    private static Group byId(List<Group> groups, String id) {
        for (Group g : groups) {
            if (g.hasId(id)) return g;
        }
        return null;
    }

    // à égalité, le même choix sur tous les appareils
    private static final Comparator<JSONObject> BY_TITLE = new Comparator<JSONObject>() {
        @Override
        public int compare(JSONObject a, JSONObject b) {
            int c = Long.compare(b.optLong("edited"), a.optLong("edited"));
            if (c == 0) c = Long.compare(a.optLong("added"), b.optLong("added"));
            return c != 0 ? c : a.optString("title").compareTo(b.optString("title"));
        }
    };
    private static final Comparator<JSONObject> BY_NAME = new Comparator<JSONObject>() {
        @Override
        public int compare(JSONObject a, JSONObject b) {
            int c = Long.compare(b.optLong("edited"), a.optLong("edited"));
            if (c == 0) c = a.optString("url").compareTo(b.optString("url"));
            return c != 0 ? c : a.optString("name").compareTo(b.optString("name"));
        }
    };
    private static final Comparator<JSONObject> BY_RECENT = new Comparator<JSONObject>() {
        @Override
        public int compare(JSONObject a, JSONObject b) {
            int c = Long.compare(b.optLong("updated"), a.optLong("updated"));
            if (c == 0) c = a.optString("rule").compareTo(b.optString("rule"));
            if (c == 0) c = a.optString("series").compareTo(b.optString("series"));
            return c != 0 ? c : a.optString("cover").compareTo(b.optString("cover"));
        }
    };
    private static final Comparator<JSONObject> BY_STATUS = new Comparator<JSONObject>() { // choisi en dernier
        @Override
        public int compare(JSONObject a, JSONObject b) {
            int c = Long.compare(b.optLong("statusAt"), a.optLong("statusAt"));
            return c != 0 ? c : a.optString("status").compareTo(b.optString("status"));
        }
    };

    private static String lowestId(List<JSONObject> all) {
        String best = null;
        for (JSONObject m : all) {
            if (best == null || m.optString("id").compareTo(best) < 0) best = m.optString("id");
        }
        return best;
    }

    private static final class Merged {
        JSONObject local, shared;
        long time;
    }

    private static void copy(JSONObject from, JSONObject to, String... names) throws JSONException {
        for (String name : names) {
            Object v = from.opt(name);
            if (v != null && !"".equals(v)) to.put(name, v);
        }
    }

    private static JSONObject build(JSONObject common, JSONObject place) throws JSONException {
        JSONObject read = new JSONObject();
        read.put("id", common.getString("id"));
        read.put("title", common.getString("title"));
        read.put("url", place.optString("url"));
        read.put("page", place.optString("page"));
        read.put("updated", place.optLong("updated"));
        read.put("added", common.getLong("added"));
        if (place.optJSONObject("pos") != null) read.put("pos", new JSONObject(place.optJSONObject("pos").toString()));
        copy(place, read, "device", "deviceName");
        copy(common, read, "series", "rule");
        if (common.optLong("edited") > 0) read.put("edited", common.optLong("edited"));
        if (common.optString("status").length() > 0) {
            read.put("status", common.getString("status"));
            read.put("statusAt", common.getLong("statusAt"));
        }
        copy(common, read, "cover");
        return read;
    }

    private static Merged mergeRead(Group group, String me) throws JSONException {
        JSONObject mine = group.mine;
        List<JSONObject> places = new ArrayList<JSONObject>();
        if (mine != null) {
            places.add(placeOf(mine));
            if (mine.optJSONObject("other") != null) places.add(placeOf(mine.optJSONObject("other")));
        }
        for (JSONObject m : group.all) {
            if (m != mine) places.add(placeOf(m));
        }
        // à la même milliseconde, le même vainqueur sur les deux appareils
        JSONObject latest = places.get(0);
        for (JSONObject p : places) {
            long d = p.optLong("updated") - latest.optLong("updated");
            if (d > 0 || (d == 0 && p.optString("device").compareTo(latest.optString("device")) > 0)) latest = p;
        }
        List<JSONObject> titles = new ArrayList<JSONObject>(group.all);
        Collections.sort(titles, BY_TITLE);
        JSONObject titled = titles.get(0);
        List<JSONObject> recent = new ArrayList<JSONObject>(group.all);
        Collections.sort(recent, BY_RECENT);
        long added = 0;
        for (JSONObject m : group.all) {
            long a = m.optLong("added");
            if (a > 0 && (added == 0 || a < added)) added = a;
        }
        JSONObject common = new JSONObject();
        common.put("id", lowestId(group.all));
        common.put("title", titled.optString("title"));
        common.put("edited", titled.optLong("edited"));
        common.put("added", added);
        // le statut a sa propre date : il ne dépend pas de l'appareil le plus avancé dans la lecture
        List<JSONObject> marked = new ArrayList<JSONObject>();
        for (JSONObject m : group.all) {
            if (m.optLong("statusAt") > 0 && Library.isStatus(m.optString("status"))) marked.add(m);
        }
        if (!marked.isEmpty()) {
            Collections.sort(marked, BY_STATUS);
            common.put("status", marked.get(0).optString("status"));
            common.put("statusAt", marked.get(0).optLong("statusAt"));
        }
        for (String name : new String[]{"series", "rule", "cover"}) {
            for (JSONObject m : recent) {
                if (m.optString(name).length() > 0) {
                    common.put(name, m.optString(name));
                    break;
                }
            }
        }
        Merged out = new Merged();
        out.shared = build(common, latest);
        if (mine == null) out.local = build(common, latest);
        else {
            JSONObject own = places.get(0);
            if (latest == own) out.local = build(common, own);
            else if (latest.optString("device").equals(me) || samePlace(latest, own)) {
                out.local = build(common, latest);
            } else { // l'autre appareil est plus avancé : on le propose, sans rien changer ici
                out.local = build(common, own);
                out.local.put("other", latest);
            }
        }
        out.time = Math.max(latest.optLong("updated"),
                Math.max(common.optLong("statusAt"), Math.max(common.optLong("edited"), common.optLong("added"))));
        return out;
    }

    private static Merged mergeSite(Group group) throws JSONException {
        List<JSONObject> all = new ArrayList<JSONObject>(group.all);
        Collections.sort(all, BY_NAME);
        JSONObject titled = all.get(0);
        JSONObject site = new JSONObject();
        site.put("id", lowestId(group.all));
        site.put("name", titled.optString("name"));
        site.put("url", titled.optString("url"));
        if (titled.optLong("edited") > 0) site.put("edited", titled.optLong("edited"));
        Merged out = new Merged();
        out.local = site;
        out.shared = new JSONObject(site.toString());
        out.time = titled.optLong("edited");
        return out;
    }

    private static List<JSONObject> mergeGone(List<JSONObject> a, List<JSONObject> b, long now) {
        Map<String, JSONObject> found = new LinkedHashMap<String, JSONObject>();
        List<JSONObject> all = new ArrayList<JSONObject>(a);
        all.addAll(b);
        for (JSONObject g : all) {
            if (g.optLong("time") <= now - FORGET) continue;
            String id = g.optString("kind") + '\n' + g.optString("id") + '\n' + g.optString("key");
            JSONObject known = found.get(id);
            if (known == null || known.optLong("time") < g.optLong("time")) found.put(id, g);
        }
        return new ArrayList<JSONObject>(found.values());
    }

    private static void mergeKind(String kind, JSONObject local, JSONObject cloud, String me, List<JSONObject> gone,
            Result result) throws JSONException {
        JSONArray mine = new JSONArray(), shared = new JSONArray();
        for (Group group : join(kind, list(local, kind), list(cloud, kind))) {
            Merged m = kind.equals(Store.READS) ? mergeRead(group, me) : mergeSite(group);
            // supprimé quelque part, et pas repris depuis : on ne le fait pas revenir
            boolean dead = false;
            for (JSONObject g : gone) {
                if (!g.optString("kind").equals(kind) || g.optLong("time") <= m.time) continue;
                String key = g.optString("key");
                for (JSONObject item : group.all) {
                    dead = dead || item.optString("id").equals(g.optString("id"))
                            || (key.length() > 0 && keyOf(kind, item).equals(key));
                }
            }
            if (dead) continue;
            if (group.mine != null && !group.mine.optString("id").equals(m.local.optString("id"))) {
                result.renamed.put(group.mine.optString("id"), m.local.optString("id"));
            }
            mine.put(m.local);
            shared.put(m.shared);
        }
        result.local.put(kind, mine);
        result.cloud.put(kind, shared);
    }

    /** local : {sites, reads, gone} d'ici ; cloud : la copie en ligne (ou null) ; me : cet appareil. */
    /** Ce qui arrive du PC par le QR code d'Omni : on ne garde que les éléments bien formés, aux adresses http ou https. */
    static JSONObject clean(JSONObject data) throws JSONException {
        JSONObject out = new JSONObject();
        for (String kind : new String[]{Store.SITES, Store.READS, "gone"}) {
            JSONArray in = data.optJSONArray(kind), kept = new JSONArray();
            for (int i = 0; in != null && i < in.length(); i++) {
                JSONObject o = in.optJSONObject(i);
                if (o != null && wellFormed(kind, o)) {
                    o.remove("other");
                    kept.put(o);
                }
            }
            out.put(kind, kept);
        }
        return out;
    }

    private static boolean wellFormed(String kind, JSONObject o) {
        if (!(o.opt("id") instanceof String)) return false;
        if (kind.equals("gone")) {
            return (Store.SITES.equals(o.opt("kind")) || Store.READS.equals(o.opt("kind")))
                    && o.opt("time") instanceof Number;
        }
        if (!(o.opt("url") instanceof String)) return false;
        String url = o.optString("url").toLowerCase(java.util.Locale.ROOT);
        boolean web = url.startsWith("http://") || url.startsWith("https://");
        if (kind.equals(Store.SITES)) return web && o.opt("name") instanceof String;
        return (web || url.length() == 0) && o.opt("title") instanceof String;
    }

    static Result merge(JSONObject local, JSONObject cloud, String me, long now) {
        try {
            List<JSONObject> gone = mergeGone(list(local, "gone"), list(cloud, "gone"), now);
            Result result = new Result();
            result.cloud.put("v", 1);
            mergeKind(Store.READS, local, cloud, me, gone, result);
            mergeKind(Store.SITES, local, cloud, me, gone, result);
            result.local.put("gone", new JSONArray(gone));
            result.cloud.put("gone", new JSONArray(gone));
            return result;
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Remet en place une sauvegarde. Rien n'est supprimé : les séries ajoutées depuis restent. */
    static JSONObject restore(JSONObject local, JSONObject saved, String me, String name, long now) {
        try {
            JSONObject result = new JSONObject();
            for (String k : new String[]{"sites", "reads", "gone"}) {
                JSONArray a = local.optJSONArray(k);
                result.put(k, a == null ? new JSONArray() : new JSONArray(a.toString()));
            }
            for (JSONObject g : list(result, "gone")) now = stamp(now, g.optLong("time")); // après les suppressions
            for (String kind : new String[]{Store.SITES, Store.READS}) {
                JSONArray items = result.getJSONArray(kind);
                for (JSONObject old : list(saved, kind)) {
                    int found = -1;
                    for (int i = 0; found < 0 && i < items.length(); i++) {
                        if (items.getJSONObject(i).optString("id").equals(old.optString("id"))) found = i;
                    }
                    for (int i = 0; found < 0 && i < items.length(); i++) {
                        if (sameItem(kind, items.getJSONObject(i), old)) found = i;
                    }
                    JSONObject item = new JSONObject(old.toString());
                    item.remove("other");
                    item.put("edited", now); // plus récent que tout : les autres appareils suivront
                    if (kind.equals(Store.READS)) {
                        JSONObject present = found < 0 ? new JSONObject() : items.getJSONObject(found);
                        // une série jamais commencée le reste ; une vieille sauvegarde sans statut ne l'efface pas
                        item.put("updated", item.optLong("updated") > 0 || present.optLong("updated") > 0 ? now : 0);
                        item.put("device", me);
                        item.put("deviceName", name);
                        String status = item.optString("status", present.optString("status"));
                        if (status.length() > 0) {
                            item.put("status", status);
                            item.put("statusAt", now);
                        }
                        if (item.optString("cover").length() == 0) copy(present, item, "cover");
                    }
                    if (found < 0) items.put(item);
                    else {
                        item.put("id", items.getJSONObject(found).optString("id"));
                        items.put(found, item);
                    }
                }
            }
            return result;
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
