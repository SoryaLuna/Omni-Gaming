// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import java.text.Collator;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Tri et rangement de la bibliothèque. Aucune dépendance Android : testable sur un PC. */
final class Library {
    static final int RECENT = 0, TITLE = 1, ADDED = 2, STALE = 3, REVERSE = 4;
    static final String[] SORT_LABELS = {
            "Dernière lue", "A → Z", "Ajout récent", "Pas lu depuis longtemps", "Z → A"};
    static final int[] SORT_ORDER = {TITLE, REVERSE, RECENT, ADDED, STALE}; // ordre du menu

    static final String[] STATUSES = {"todo", "reading", "done", "dropped", "stopped"};
    static final String[] STATUS_LABELS = {"À lire", "En cours", "Terminé", "Abandonné", "Arrêté"};
    static final String[] STATUS_HELP = {"Pas encore commencé", "Je le lis en ce moment", "Lu jusqu’au bout",
            "J’ai laissé tomber", "La série ne sort plus"};
    static final int[] STATUS_COLORS = {0xFF8CC4FF, 0xFFFFB454, 0xFF7FDCAE, 0xFFFF9D8A, 0xFFC3C6D0};

    static boolean isStatus(String status) {
        for (String s : STATUSES) {
            if (s.equals(status)) return true;
        }
        return false;
    }

    /** Rang du statut dans STATUSES ; « en cours » quand rien n'est noté. */
    static int statusOf(String status) {
        for (int i = 0; i < STATUSES.length; i++) {
            if (STATUSES[i].equals(status)) return i;
        }
        return 1;
    }

    /* ---------- titres ---------- */

    private static final Pattern MARKS = Pattern.compile("\\p{M}");
    private static final Pattern ARTICLE = Pattern.compile("^(le |la |les |l' ?)(?=.)");

    /** Sans majuscules ni accents, pour comparer et chercher. */
    static String plain(String s) {
        String d = Normalizer.normalize(s == null ? "" : s, Normalizer.Form.NFD);
        return MARKS.matcher(d).replaceAll("").toLowerCase(Locale.FRENCH)
                .replace("œ", "oe").replace("æ", "ae").replace('’', '\'').trim();
    }

    /** « La Tour » se range à T, « L'Orfèvre » à O. */
    static String sortKey(String title) {
        return ARTICLE.matcher(plain(title)).replaceFirst("");
    }

    static char letterOf(String title) {
        String key = sortKey(title);
        char c = key.length() > 0 ? Character.toUpperCase(key.charAt(0)) : '#';
        return c >= 'A' && c <= 'Z' ? c : '#';
    }

    static boolean found(String title, String query) {
        return plain(title).contains(plain(query));
    }

    private static final Pattern IN_TITLE = Pattern.compile("(?<!\\p{L})(chapitre|chapter|chap\\.?|ch\\.|[ée]pisode"
            + "|ep\\.|tome|volume|vol\\.?|scan)\\s*[.#:n°]*\\s*(\\d+(?:[.,]\\d+)?)",
            Pattern.CASE_INSENSITIVE | Pattern.UNICODE_CASE);
    private static final Pattern IN_URL = Pattern.compile("(?:^|[/_=&?-])(chapitre|chapter|chap|ch|episode|episode_no"
            + "|ep|tome|volume|vol|scan)[-_/=]?(\\d+)(?!\\d)", Pattern.CASE_INSENSITIVE);
    private static final Pattern NUMBER = Pattern.compile("\\d+");

    private static String unit(String word) {
        String w = word.toLowerCase(Locale.FRENCH);
        if (w.startsWith("ep") || w.startsWith("ép")) return "Épisode";
        return w.startsWith("tome") || w.startsWith("vol") ? "Tome" : "Chapitre";
    }

    /** « Chapitre 42 » d'après le titre de la page ou son adresse ; "" si on ne sait pas. */
    static String chapterLabel(String page, String url) {
        String address = Urls.canonical(url);
        String path = address.substring(address.indexOf('/') + 1);
        Matcher m = IN_TITLE.matcher(page == null ? "" : page);
        if (m.find()) return unit(m.group(1)) + " " + m.group(2);
        m = IN_URL.matcher(path);
        if (m.find()) return unit(m.group(1)) + " " + m.group(2);
        Urls.Info info = Urls.analyze(url);
        if (!info.chapter || !address.startsWith(info.key)) return "";
        Matcher n = NUMBER.matcher(address.substring(info.key.length()));
        return n.find() ? "Chapitre " + n.group() : "";
    }

    /** La ligne sous le titre d'une série, selon son statut ; « where » : « Page 7 » ou "". */
    static String subtitle(String status, String page, String url, String where) {
        int s = statusOf(status);
        if (s == 0) return "Pas commencé";
        String chapter = chapterLabel(page, url);
        if (chapter.length() == 0) return where;
        if (s != 3 && s != 4) return chapter;
        return chapter.startsWith("Chapitre ") ? "Arrêt au chap. " + chapter.substring(9)
                : "Arrêt : " + chapter.toLowerCase(Locale.FRENCH);
    }

    /** Ordre de la bibliothèque : alphabétique sans les articles, les titres en chiffres d'abord. */
    static void arrange(List<Entry> list, final int mode) {
        if (mode != TITLE && mode != REVERSE) {
            sort(list, mode);
            return;
        }
        final Collator text = collator();
        Collections.sort(list, new Comparator<Entry>() {
            @Override
            public int compare(Entry a, Entry b) {
                int r = (letterOf(a.title) == '#' ? 0 : 1) - (letterOf(b.title) == '#' ? 0 : 1);
                if (r == 0) r = text.compare(sortKey(a.title), sortKey(b.title));
                return r != 0 ? r : text.compare(a.title, b.title);
            }
        });
        if (mode == REVERSE) Collections.reverse(list);
    }

    private static final Pattern GENERIC_COVER = Pattern.compile(
            "logo|favicon|default|placeholder|no[-_]?(image|cover)|banner", Pattern.CASE_INSENSITIVE);

    /** L'image d'un site (logo, bannière…) n'est pas la couverture d'une série. */
    static boolean genericCover(String url) {
        return GENERIC_COVER.matcher(url).find();
    }

    /**
     * Largeur (en dp) d'un livre sur l'étagère, selon la place : au moins deux par rangée,
     * du plus petit écran (ou écran partagé) à la plus grande tablette.
     */
    static int bookWidth(int contentDp) {
        int width = contentDp < 300 ? 88
                : contentDp < 600 ? Math.min(104, contentDp / 3 - 18) // téléphone : trois livres et leurs intercalaires
                : contentDp < 900 ? 128 : 140;
        return Math.max(64, Math.min(width, (contentDp - 40) / 2));
    }

    /** Un scan suivi, ou un site (seuls le titre et l'adresse comptent alors). */
    static final class Entry {
        final String title;
        final String url;
        final long updated;
        final long added;
        final Object data;

        Entry(String title, String url, long updated, long added, Object data) {
            this.title = title;
            this.url = url;
            this.updated = updated;
            this.added = added;
            this.data = data;
        }
    }

    /** Un site et ses scans ; « site » vaut null si le domaine n'a pas été ajouté aux sites. */
    static final class Group {
        final String name;
        final Entry site;
        final List<Entry> scans = new ArrayList<Entry>();

        Group(String name, Entry site) {
            this.name = name;
            this.site = site;
        }
    }

    private Library() {
    }

    /** Nombre de colonnes de l'accueil selon la largeur disponible (en dp). */
    static int columns(int widthDp) {
        if (widthDp >= 1300) return 4;
        if (widthDp >= 900) return 3;
        return widthDp >= 600 ? 2 : 1;
    }

    /** Vrai si l'écran est assez grand (tablette en largeur) pour proposer une colonne de lecture. */
    static boolean canNarrowReader(int smallestWidthDp, int widthDp) {
        return smallestWidthDp >= 600 && widthDp > 840;
    }

    /**
     * Faut-il créer le marque-page sans rien demander ? Seulement sur une vraie page de lecture :
     * un lecteur reconnu (plusieurs pages, menu de pages), ou une adresse qui dit « chapitre »
     * avec une image. Sans geste de la lectrice, on attend quelques secondes.
     */
    static boolean shouldFollow(boolean chapter, boolean explicit, boolean reader, boolean hasPage,
            boolean engaged, int seen) {
        return chapter && (reader || explicit && hasPage) && seen >= (engaged ? 2 : 4);
    }

    private static Collator collator() {
        Collator c = Collator.getInstance(Locale.FRENCH);
        c.setStrength(Collator.PRIMARY); // sans tenir compte des majuscules ni des accents
        return c;
    }

    static void sort(List<Entry> list, final int mode) {
        final Collator text = collator();
        Collections.sort(list, new Comparator<Entry>() {
            @Override
            public int compare(Entry a, Entry b) {
                int r = 0;
                if (mode == RECENT) r = Long.valueOf(b.updated).compareTo(a.updated);
                else if (mode == ADDED) r = Long.valueOf(b.added).compareTo(a.added);
                else if (mode == STALE) r = Long.valueOf(a.updated).compareTo(b.updated);
                return r != 0 ? r : text.compare(a.title, b.title);
            }
        });
    }

    /** Range les scans (déjà triés) sous leur site ; les sites sont classés par nom. */
    static List<Group> bySite(List<Entry> scans, List<Entry> sites) {
        List<Entry> ordered = new ArrayList<Entry>(sites);
        sort(ordered, TITLE);
        List<Group> groups = new ArrayList<Group>();
        for (Entry site : ordered) groups.add(new Group(site.title, site));
        for (Entry scan : scans) {
            Group target = null;
            for (Group g : groups) {
                boolean match = g.site != null ? Urls.sameSite(g.site.url, scan.url)
                        : g.name.equals(Urls.host(scan.url));
                if (match) {
                    target = g;
                    break;
                }
            }
            if (target == null) {
                target = new Group(Urls.host(scan.url), null);
                groups.add(target);
            }
            target.scans.add(scan);
        }
        return groups;
    }
}
