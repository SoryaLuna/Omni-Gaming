// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.util.LruCache;
import android.webkit.CookieManager;
import android.webkit.WebSettings;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Les couvertures : l'image que la fiche d'une série propose, gardée sur l'appareil pour rester
 * visible sans connexion. Sans image, la bibliothèque dessine une couverture avec le titre.
 */
final class Covers {
    interface Ready {
        void ready(Bitmap picture);
    }

    private static final int MAX_BYTES = 5 * 1024 * 1024;
    private static final int WIDTH = 400; // assez pour la plus grande étagère
    private static final long RETRY_MS = 2 * 60 * 1000;
    private static Covers instance;

    private final File folder;
    private final String agent;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newFixedThreadPool(2);
    // les trois champs suivants ne servent que sur le fil principal
    private final LruCache<String, Bitmap> memory;
    private final Map<String, List<Ready>> waiting = new HashMap<String, List<Ready>>();
    private final Map<String, Long> failed = new HashMap<String, Long>();

    static synchronized Covers get(Context context) {
        if (instance == null) instance = new Covers(context.getApplicationContext());
        return instance;
    }

    private Covers(Context context) {
        folder = new File(context.getNoBackupFilesDir(), "lectures-couvertures");
        String ua = null;
        try {
            ua = WebSettings.getDefaultUserAgent(context);
        } catch (RuntimeException e) {
            // WebView en cours de mise à jour : on fera sans
        }
        agent = ua;
        int memoryKb = (int) (Runtime.getRuntime().maxMemory() / 1024 / 8);
        memory = new LruCache<String, Bitmap>(memoryKb) {
            @Override
            protected int sizeOf(String key, Bitmap value) {
                return value.getByteCount() / 1024;
            }
        };
    }

    /** Appelle « then » quand la couverture est là (tout de suite si elle est en mémoire). */
    void load(final String url, final String page, Ready then) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return;
        Bitmap known = memory.get(url);
        if (known != null) {
            if (then != null) then.ready(known);
            return;
        }
        Long before = failed.get(url);
        if (before != null && System.currentTimeMillis() - before < RETRY_MS) return;
        List<Ready> queue = waiting.get(url);
        if (queue != null) {
            if (then != null) queue.add(then);
            return;
        }
        queue = new ArrayList<Ready>();
        if (then != null) queue.add(then);
        waiting.put(url, queue);
        worker.execute(new Runnable() {
            @Override
            public void run() {
                Bitmap found = null;
                try {
                    found = fetch(url, page);
                } catch (IOException | RuntimeException e) {
                    // hors ligne ou image illisible : la couverture dessinée reste
                } catch (OutOfMemoryError e) {
                    // image démesurée
                }
                final Bitmap picture = found;
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        List<Ready> all = waiting.remove(url);
                        if (picture == null) {
                            failed.put(url, System.currentTimeMillis());
                            return;
                        }
                        memory.put(url, picture);
                        if (all != null) for (Ready r : all) r.ready(picture);
                    }
                });
            }
        });
    }

    /** Les octets de la couverture (gardée sur l'appareil, téléchargée au besoin) pour l'écran d'Omni. Hors du fil principal. */
    byte[] jpeg(String url, String page) {
        if (url == null || !(url.startsWith("https://") || url.startsWith("http://"))) return null;
        try {
            File kept = file(url);
            if (!kept.isFile()) fetch(url, page);
            if (!kept.isFile()) return null;
            try (InputStream in = new java.io.FileInputStream(kept)) {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[16384];
                for (int n = in.read(buffer); n > 0; n = in.read(buffer)) bytes.write(buffer, 0, n);
                return bytes.toByteArray();
            }
        } catch (IOException | RuntimeException e) {
            return null; // hors ligne : la couverture dessinée reste
        } catch (OutOfMemoryError e) {
            return null;
        }
    }

    /** Retire de l'appareil une image gardée qui ne sert plus. */
    void drop(String url) {
        if (url == null || url.length() == 0) return;
        memory.remove(url);
        file(url).delete();
    }

    private File file(String url) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(url.getBytes("UTF-8"));
            StringBuilder name = new StringBuilder();
            for (int i = 0; i < 16; i++) name.append(String.format("%02x", hash[i] & 0xff));
            return new File(folder, name + ".jpg");
        } catch (NoSuchAlgorithmException | IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private Bitmap fetch(String url, String page) throws IOException {
        File kept = file(url);
        if (kept.isFile()) {
            Bitmap b = BitmapFactory.decodeFile(kept.getPath());
            if (b != null) return b;
            kept.delete();
        }
        Bitmap b = shrink(download(url, page));
        if (b == null) return null;
        folder.mkdirs();
        File part = new File(folder, kept.getName() + ".part");
        try (OutputStream out = new FileOutputStream(part)) {
            b.compress(Bitmap.CompressFormat.JPEG, 85, out);
        }
        part.renameTo(kept);
        return b;
    }

    /** L'adresse vient d'une page web : jamais vers un appareil du réseau de la maison. */
    private static void check(URL url, String page) throws IOException {
        String protocol = url.getProtocol();
        if (!protocol.equals("https") && !protocol.equals("http")) throw new IOException("adresse refusée");
        if (url.getHost().equalsIgnoreCase(Urls.host(page)) || url.getHost().equalsIgnoreCase("www." + Urls.host(page))) {
            return;
        }
        InetAddress a = InetAddress.getByName(url.getHost());
        if (a.isLoopbackAddress() || a.isSiteLocalAddress() || a.isLinkLocalAddress() || a.isAnyLocalAddress()) {
            throw new IOException("adresse locale refusée");
        }
    }

    private byte[] download(String address, String page) throws IOException {
        URL url = new URL(address);
        for (int hop = 0; hop < 4; hop++) {
            check(url, page);
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            try {
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(10000);
                c.setReadTimeout(20000);
                if (agent != null) c.setRequestProperty("User-Agent", agent);
                // comme le navigateur : certains sites ne donnent leurs images qu'à leurs propres pages
                if (Urls.host(page).length() > 0) {
                    URL from = new URL(page);
                    c.setRequestProperty("Referer", from.getProtocol() + "://" + from.getAuthority() + "/");
                }
                String cookies = null;
                try {
                    cookies = CookieManager.getInstance().getCookie(url.toString());
                } catch (RuntimeException e) {
                    // pas de navigateur disponible
                }
                if (cookies != null) c.setRequestProperty("Cookie", cookies);
                int code = c.getResponseCode();
                if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                    url = new URL(url, c.getHeaderField("Location"));
                    continue;
                }
                if (code != 200) throw new IOException("réponse " + code);
                try (InputStream in = c.getInputStream()) {
                    ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                    byte[] buffer = new byte[16384];
                    for (int n = in.read(buffer); n > 0; n = in.read(buffer)) {
                        bytes.write(buffer, 0, n);
                        if (bytes.size() > MAX_BYTES) throw new IOException("image trop lourde");
                    }
                    return bytes.toByteArray();
                }
            } finally {
                c.disconnect();
            }
        }
        throw new IOException("trop de redirections");
    }

    private static Bitmap shrink(byte[] bytes) {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        int w = options.outWidth, h = options.outHeight;
        if (w < 40 || h < 40 || w > 8000 || h > 16000) return null;
        options.inJustDecodeBounds = false;
        options.inSampleSize = 1;
        while (w / (options.inSampleSize * 2) >= WIDTH) options.inSampleSize *= 2;
        Bitmap b = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        if (b == null) return null;
        if (b.getHeight() > b.getWidth() * 2) { // bande toute en hauteur : on garde le haut
            b = Bitmap.createBitmap(b, 0, 0, b.getWidth(), b.getWidth() * 3 / 2);
        }
        if (b.getWidth() > WIDTH) {
            b = Bitmap.createScaledBitmap(b, WIDTH, Math.max(1, b.getHeight() * WIDTH / b.getWidth()), true);
        }
        return b;
    }
}
