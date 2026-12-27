// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import java.net.MalformedURLException;
import java.net.URL;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Devine, à partir de l'adresse d'une page, de quelle série il s'agit et si c'est un chapitre.
 * Aucune dépendance Android : testable sur un PC.
 * En cas de doute, on préfère ne PAS regrouper deux pages, pour ne jamais écraser un suivi.
 */
final class Urls {

    static final class Info {
        final String key;       // identifiant de la série
        final boolean chapter;  // vrai si l'adresse ressemble à une page de lecture

        Info(String key, boolean chapter) {
            this.key = key;
            this.chapter = chapter;
        }
    }

    private static final String WORDS = "(?:chapter|chapitre|chap|ch|episode|ep|scan|volume|vol|tome)";
    private static final Pattern BARE = Pattern.compile(
            "(?i)^(chapter|chapters|chapitre|chapitres|chap|episode|episodes|read-chapter|volume|volumes|tome|tomes)$");
    private static final Pattern NUMBERED = Pattern.compile(
            "(?i)^" + WORDS + "[-_.]?\\d+([-_.].*)?$");
    private static final Pattern EMBEDDED = Pattern.compile(
            "(?i)^(.+?)[-_](?:chapter|chapitre|chap|ch|episode|ep|volume|vol|tome)[-_]?\\d+([-_.].*)?$");
    private static final Pattern NUMERIC = Pattern.compile(
            "(?i)^\\d+([._-]\\d+)?(\\.(html?|php))?$");
    private static final Pattern SLUG_NUMBER = Pattern.compile(
            "(?i)^(.*[a-z].*?)[-_]\\d+([.-]\\d+)?([-_](vf|fr|raw|vostfr))?(\\.(html?|php))?$");

    private static final Set<String> GENERIC = new HashSet<String>(Arrays.asList(
            "manga", "mangas", "serie", "series", "oeuvre", "oeuvres", "title", "titles",
            "comic", "comics", "webtoon", "webtoons", "manhwa", "manhua", "scan", "scans",
            "lecture", "lecture-en-ligne", "read", "reader", "book", "books", "story",
            "novel", "id", "fr", "en", "vf", "catalogue", "projet", "projets", "project",
            "chapter", "chapters", "chapitre", "chapitres", "episode", "volume", "volumes", "tome", "tomes",
            "vol", "page", "view", "viewer", "index", "php", "html", "htm", "aspx"));

    private static final Set<String> CHAPTER_PARAMS = new HashSet<String>(Arrays.asList(
            "chapter", "chapitre", "chap", "ch", "episode", "episode_no", "ep", "volume", "tome"));

    private Urls() {
    }

    /** Complète une adresse tapée à la main ; renvoie null si elle n'est pas utilisable. */
    static String normalizeInput(String text) {
        if (text == null) return null;
        String s = text.trim();
        if (s.length() == 0 || s.indexOf(' ') >= 0) return null;
        if (!s.matches("(?i)^https?://.*")) {
            if (s.contains("://")) return null;
            s = "https://" + s;
        }
        URL u = parse(s);
        if (u == null || u.getHost().indexOf('.') < 0) return null;
        return s;
    }

    private static URL parse(String url) {
        if (url == null) return null;
        try {
            URL u = new URL(url);
            String p = u.getProtocol();
            if (!p.equals("http") && !p.equals("https")) return null;
            return u.getHost().length() == 0 ? null : u;
        } catch (MalformedURLException e) {
            return null;
        }
    }

    static String host(String url) {
        URL u = parse(url);
        if (u == null) return "";
        String h = u.getHost().toLowerCase(Locale.ROOT);
        return h.startsWith("www.") ? h.substring(4) : h;
    }

    private static List<String> segments(URL u) {
        List<String> out = new ArrayList<String>();
        for (String s : u.getPath().split("/")) {
            if (s.length() > 0) out.add(s);
        }
        return out;
    }

    private static String name(String param) {
        int eq = param.indexOf('=');
        return (eq < 0 ? param : param.substring(0, eq)).toLowerCase(Locale.ROOT);
    }

    /** Paramètres de l'adresse, sans ceux qui ne servent qu'au pistage ou à l'anti-robot. */
    private static List<String> params(URL u) {
        List<String> out = new ArrayList<String>();
        if (u.getQuery() == null) return out;
        for (String p : u.getQuery().split("&")) {
            if (p.length() == 0) continue;
            String n = name(p);
            if (n.startsWith("utm_") || n.startsWith("__cf")) continue;
            out.add(p);
        }
        Collections.sort(out);
        return out;
    }

    private static String join(List<String> parts, String sep) {
        StringBuilder b = new StringBuilder();
        for (int i = 0; i < parts.size(); i++) {
            if (i > 0) b.append(sep);
            b.append(parts.get(i));
        }
        return b.toString();
    }

    /** Forme comparable d'une adresse (sans www, sans « / » final, sans ancre). */
    static String canonical(String url) {
        URL u = parse(url);
        if (u == null) return "";
        String q = join(params(u), "&");
        return host(url) + "/" + join(segments(u), "/") + (q.length() > 0 ? "?" + q : "");
    }

    /** Même chemin et mêmes paramètres, quel que soit le domaine (les sites en changent). */
    static boolean samePath(String a, String b) {
        URL x = parse(a);
        URL y = parse(b);
        if (x == null || y == null) return false;
        return segments(x).equals(segments(y)) && params(x).equals(params(y));
    }

    /** Vrai si les deux adresses appartiennent au même site (sous-domaines compris). */
    static boolean sameSite(String a, String b) {
        String x = base(host(a));
        return x.length() > 0 && x.equals(base(host(b)));
    }

    private static String base(String host) {
        if (host.matches("[0-9.]+")) return host;
        String[] p = host.split("\\.");
        int n = p.length;
        if (n <= 2) return host;
        boolean twoPartSuffix = p[n - 1].length() == 2 && p[n - 2].length() <= 3;
        int keep = twoPartSuffix ? 3 : 2;
        return join(Arrays.asList(p).subList(n - keep, n), ".");
    }

    private static boolean generic(String segment) {
        return segment.length() <= 2 || GENERIC.contains(segment.toLowerCase(Locale.ROOT));
    }

    private static boolean hasName(List<String> segs) {
        for (String s : segs) {
            if (!generic(s) && !NUMERIC.matcher(s).matches()) return true;
        }
        return false;
    }

    /** Nom réduit à ses lettres et chiffres, pour comparer deux adresses ; "" s'il n'identifie rien. */
    private static String slug(String segment) {
        String s = segment.toLowerCase(Locale.ROOT).replaceAll("\\.(html?|php)$", "");
        if (generic(s)) return "";
        s = s.replaceAll("[^\\p{L}\\p{Nd}]", "");
        return s.length() < 3 || s.matches("\\d+") ? "" : s;
    }

    /**
     * Vrai si la première adresse ressemble à la fiche de la série dont la seconde est un chapitre :
     * même site et même nom, par exemple « /catalogue/alpha/ » et « /alpha-chapitre-3/ ».
     */
    static boolean isSeriesPage(String page, String chapter) {
        URL p = parse(page);
        if (p == null || p.getQuery() != null || !host(page).equals(host(chapter))) return false;
        Info info = analyze(chapter);
        if (!info.chapter || info.key.indexOf('?') >= 0) return false;
        List<String> segs = segments(p);
        String[] key = info.key.split("/");
        if (segs.isEmpty() || key.length < 2) return false;
        String last = segs.get(segs.size() - 1);
        if (NUMBERED.matcher(last).matches() || EMBEDDED.matcher(last).matches()
                || NUMERIC.matcher(last).matches()) return false;
        String name = slug(last);
        return name.length() > 0 && name.equals(slug(key[key.length - 1]));
    }

    /** L'adresse avec chaque nombre remplacé par « # ». */
    private static String shape(String url) {
        return canonical(url).replaceAll("\\d+", "#");
    }

    /** Vrai si cette forme d'adresse contient un mot propre à une série. */
    private static boolean named(String shape) {
        String[] parts = shape.split("[/?&=]");
        for (int i = 1; i < parts.length; i++) { // 0 : le domaine
            if (generic(parts[i])) continue;
            for (String word : parts[i].split("[^\\p{L}]+")) {
                if (word.length() >= 3 && !generic(word)) return true;
            }
        }
        return false;
    }

    /**
     * La lectrice a rattaché elle-même la seconde page au suivi de la première : on en tire une
     * règle pour les chapitres suivants. Renvoie "" si aucune règle n'est assez sûre.
     */
    static String learn(String before, String after) {
        URL a = parse(before);
        URL b = parse(after);
        if (a == null || b == null || !host(before).equals(host(after))) return "";
        // mêmes adresses aux numéros près
        String shape = shape(before);
        if (shape.equals(shape(after)) && !canonical(before).equals(canonical(after)) && named(shape)) {
            return "T " + shape;
        }
        // même début d'adresse, contenant le nom de la série
        List<String> x = segments(a);
        List<String> y = segments(b);
        int k = 0;
        while (k < x.size() - 1 && k < y.size() - 1 && x.get(k).equals(y.get(k))) k++;
        List<String> common = x.subList(0, k);
        return hasName(common) ? "P " + host(before) + "/" + join(common, "/") + "/" : "";
    }

    static boolean matches(String rule, String url) {
        if (rule == null || rule.length() < 3) return false;
        String value = rule.substring(2);
        if (rule.startsWith("T ")) return shape(url).equals(value);
        return rule.startsWith("P ") && canonical(url).startsWith(value)
                && canonical(url).length() > value.length();
    }

    /** Rattachement d'une page à un suivi, quand ni l'adresse exacte ni la clé ne suffisent. */
    static boolean related(String url, String readUrl, String series, String rule) {
        if (matches(rule, url)) return true;
        if (series.length() > 0 && canonical(url).equals(canonical(series))) return true;
        return isSeriesPage(readUrl, url) || isSeriesPage(series, url) // chapitre d'une fiche suivie
                || isSeriesPage(url, readUrl);                        // fiche d'un chapitre suivi
    }

    private static final Pattern IN_TITLE = Pattern.compile(
            "(?iu)(?<!\\p{L})(?:chapitre|chapter|chap\\.?|ch\\.|[ée]pisode|ep\\.|volume|vol\\.?|tome|scan)"
                    + "\\s*[.#n°]*\\s*\\d+");

    /** Vrai si l'adresse nomme en toutes lettres un chapitre, un épisode ou un volume. */
    static boolean explicitChapter(String url) {
        URL u = parse(url);
        if (u == null) return false;
        for (String s : segments(u)) {
            if (NUMBERED.matcher(s).matches() || EMBEDDED.matcher(s).matches()
                    || BARE.matcher(s).matches()) return true;
        }
        for (String p : params(u)) {
            if (CHAPTER_PARAMS.contains(name(p))) return true;
        }
        return false;
    }

    /** Nom à donner à un suivi créé tout seul : ce qui précède « chapitre 12 » dans le titre. */
    static String seriesName(String title, String url) {
        String full = title == null ? "" : title.trim();
        Matcher m = IN_TITLE.matcher(full);
        if (m.find()) {
            String s = full.substring(0, m.start()).replaceFirst("(?iu)^(lire|read)\\s+", "")
                    .replaceAll("[\\s\\-–—:|•,(\\[]+$", "").trim();
            if (s.length() >= 2 && !s.matches("(?i)scans?|manga")) return s;
        }
        // à défaut : le nom contenu dans l'adresse
        String key = analyze(url).key;
        if (key.indexOf('?') >= 0) key = key.substring(0, key.indexOf('?'));
        String[] parts = key.split("/");
        if (parts.length >= 2 && slug(parts[parts.length - 1]).length() > 0) {
            String s = parts[parts.length - 1].replaceAll("\\.(html?|php)$", "")
                    .replaceAll("[-_+]+", " ").trim();
            return Character.toUpperCase(s.charAt(0)) + s.substring(1);
        }
        return full.length() > 0 ? full : host(url);
    }

    /** L'adresse à garder : sans l'ancre, sauf si elle désigne une page (« #3 », « #page=3 »). */
    static String clean(String url) {
        int hash = url.indexOf('#');
        if (hash < 0 || url.substring(hash).matches("(?s).*\\d.*")) return url;
        return url.substring(0, hash);
    }

    static Info analyze(String url) {
        URL u = parse(url);
        if (u == null) return new Info("", false);
        String host = host(url);
        List<String> segs = segments(u);
        List<String> kept = new ArrayList<String>();
        boolean chapterParam = false;
        for (String p : params(u)) {
            String n = name(p);
            if (n.equals("title_no")) { // Webtoon : ce paramètre désigne la série
                boolean reading = u.getPath().endsWith("/viewer") || u.getQuery().contains("episode_no=");
                return new Info(host + "?" + p, reading);
            }
            if (CHAPTER_PARAMS.contains(n)) chapterParam = true;
            else if (!n.equals("page") && !n.equals("p")) kept.add(p);
        }
        String query = kept.isEmpty() ? "" : "?" + join(kept, "&");
        String full = host + "/" + join(segs, "/") + query;

        for (int i = 0; i < segs.size(); i++) {
            String s = segs.get(i);
            List<String> prefix = new ArrayList<String>(segs.subList(0, i));
            if (BARE.matcher(s).matches() && i < segs.size() - 1) {
                // « /titre/12/chapitre/5 » : la série est ce qui précède, s'il y a quelque chose
                boolean ok = hasName(prefix) || (!prefix.isEmpty()
                        && NUMERIC.matcher(prefix.get(prefix.size() - 1)).matches());
                return ok ? new Info(host + "/" + join(prefix, "/") + query, true)
                          : new Info(full, false);
            }
            if (NUMBERED.matcher(s).matches()) {
                if (prefix.isEmpty()) return new Info(host + "/" + query, true); // site d'une seule série
                boolean ok = hasName(prefix) || NUMERIC.matcher(prefix.get(prefix.size() - 1)).matches();
                return ok ? new Info(host + "/" + join(prefix, "/") + query, true)
                          : new Info(full, false);
            }
            Matcher m = EMBEDDED.matcher(s);
            if (m.matches()) {
                prefix.add(m.group(1));
                return hasName(prefix) ? new Info(host + "/" + join(prefix, "/") + query, true)
                                       : new Info(full, false);
            }
        }

        // « /one-piece/1100/3 » : on retire les numéros de fin, sauf après un mot générique
        int k = segs.size();
        while (k > 1 && NUMERIC.matcher(segs.get(k - 1)).matches() && !generic(segs.get(k - 2))) k--;
        if (k < segs.size()) {
            return new Info(host + "/" + join(segs.subList(0, k), "/") + query, true);
        }

        // « /one-piece-1100-vf »
        if (!segs.isEmpty()) {
            Matcher m = SLUG_NUMBER.matcher(segs.get(segs.size() - 1));
            if (m.matches() && !generic(m.group(1))) {
                List<String> parts = new ArrayList<String>(segs.subList(0, segs.size() - 1));
                parts.add(m.group(1));
                return new Info(host + "/" + join(parts, "/") + query, true);
            }
        }

        // « lecture.php?manga=5&chapter=3 »
        if (chapterParam) {
            boolean identified = !kept.isEmpty() || hasName(segs) && segs.size() > 1;
            return identified ? new Info(full, true) : new Info(canonical(url), false);
        }
        return new Info(full, false);
    }
}
