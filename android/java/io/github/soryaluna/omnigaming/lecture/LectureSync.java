// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.app.job.JobInfo;
import android.app.job.JobScheduler;
import android.content.ComponentName;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.security.GeneralSecurityException;
import java.security.KeyStore;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * Quand synchroniser et que faire sans connexion (voir syncer.js). Les passages réseau se font
 * sur un fil à part ; tout le reste sur le fil principal.
 */
final class LectureSync {
    static final String KOOFR = "https://app.koofr.net/dav/Koofr";
    private static final long[] RETRY = {5000, 15000, 30000, 60000, 120000};
    private static final long PERIOD = 120000; // de toute façon, toutes les deux minutes à l'écran
    private static final long QUIET = 15000;   // après une page lue : de quoi ménager un petit débit
    private static final int TIMEOUT = 60000;
    private static final int JOB = 1;

    /** Écran à prévenir. */
    interface Listener {
        void syncStatus();

        void syncChanged(); // les lectures ont changé
    }

    interface Result {
        void done(String code); // null si tout s'est bien passé
    }

    private static LectureSync instance;

    static synchronized LectureSync get(Context context) {
        if (instance == null) instance = new LectureSync(context.getApplicationContext());
        return instance;
    }

    private final Context context;
    private final SharedPreferences config;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final List<Listener> listeners = new ArrayList<Listener>();
    private final List<Result> waiting = new ArrayList<Result>(); // attendent le prochain passage
    private String state;   // off, waiting, syncing, ok, offline, error
    private String error;
    private int failures, screens, edits;
    private boolean running, again, settingUp;
    private long due;
    private final Runnable timer = new Runnable() {
        @Override
        public void run() {
            due = 0;
            LectureSync.this.run(null);
        }
    };

    private LectureSync(Context context) {
        this.context = context;
        config = context.getSharedPreferences("lectures-synchro", Context.MODE_PRIVATE);
        // réglage recopié par la sauvegarde Android sur un autre appareil : le mot de passe y est
        // illisible, il faudra le retaper
        if (configured() && !marker().exists()) config.edit().remove("password").remove("phrase").apply();
        state = configured() ? "waiting" : "off";
    }

    private File marker() {
        return new File(context.getNoBackupFilesDir(), "lectures-synchro");
    }

    boolean configured() {
        return config.getString("password", "").length() > 0;
    }

    String server() {
        return config.getString("server", KOOFR);
    }

    String user() {
        return config.getString("user", "");
    }

    long lastSync() {
        return config.getLong("lastSync", 0);
    }

    String state() {
        return state;
    }

    static String message(String code) {
        if (code == null) return "";
        if (code.equals("offline")) return "Pas de connexion : tout est gardé ici et sera envoyé plus tard.";
        if (code.equals("auth")) return "L'adresse e-mail ou le mot de passe d'application est refusé.";
        if (code.equals("phrase")) return "La phrase secrète n'est pas la même que sur ton autre appareil.";
        if (code.equals("address")) return "L'adresse du serveur n'est pas valable.";
        if (code.equals("format")) return "Un autre fichier porte déjà ce nom dans ton espace en ligne.";
        if (code.equals("short")) return "La phrase secrète doit faire au moins 6 caractères.";
        if (code.equals("missing")) return "Indique l'adresse e-mail et le mot de passe d'application.";
        if (code.equals("server")) return "Le serveur ne répond pas comme prévu. Nouvel essai plus tard.";
        return "Impossible d'enregistrer sur cet appareil.";
    }

    String error() {
        return error;
    }

    void listen(Listener l) {
        if (!listeners.contains(l)) listeners.add(l);
    }

    void forget(Listener l) {
        listeners.remove(l);
    }

    private void set(String newState, String code) {
        state = newState;
        error = code;
        for (Listener l : new ArrayList<Listener>(listeners)) l.syncStatus();
    }

    private void changed() {
        for (Listener l : new ArrayList<Listener>(listeners)) l.syncChanged();
    }

    /* ---------- à l'écran ou non ---------- */

    void screenStarted() {
        if (screens++ == 0 && System.currentTimeMillis() - lastSync() > 10000) request(0);
    }

    void screenStopped() {
        if (--screens > 0) return;
        screens = 0;
        if (configured() && config.getBoolean("dirty", false)) {
            run(null);        // tant que l'application vit encore…
            scheduleJob();    // …et sinon, Android s'en charge dès qu'il y a du réseau
        }
    }

    private void scheduleJob() {
        JobScheduler jobs = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
        jobs.schedule(new JobInfo.Builder(JOB, new ComponentName(context, SyncJob.class))
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setBackoffCriteria(30000, JobInfo.BACKOFF_POLICY_EXPONENTIAL)
                .build());
    }

    /** La lectrice a changé quelque chose. */
    void edited() {
        main.post(new Runnable() {
            @Override
            public void run() {
                edits++;
                if (!configured()) return;
                config.edit().putBoolean("dirty", true).apply();
                request(QUIET);
            }
        });
    }

    /** Programme un passage ; les demandes rapprochées n'en font qu'un. */
    void request(long delay) {
        if (!configured()) return;
        long at = System.currentTimeMillis() + delay;
        if (due != 0 && due <= at) return;
        main.removeCallbacks(timer);
        due = at;
        main.postDelayed(timer, delay);
    }

    private String secretOf(String name) throws Cloud.Failure {
        try {
            return show(config.getString(name, ""));
        } catch (Exception e) {
            throw new Cloud.Failure("auth"); // illisible (appareil restauré…) : à retaper
        }
    }

    /** Un passage maintenant (un seul à la fois). « then » est appelé à la fin. */
    void run(final Result then) {
        if (!configured() || settingUp) {
            if (then != null) then.done(null);
            return;
        }
        if (then != null) waiting.add(then);
        if (running) {
            again = true;
            return;
        }
        main.removeCallbacks(timer);
        due = 0;
        running = true;
        set("syncing", error);
        final Store store = new Store(context);
        final int editsBefore = edits;
        final String generation = config.getString("password", "");
        final JSONArray pending = pending();
        worker.execute(new Runnable() {
            @Override
            public void run() {
                String code = null;
                boolean different = false;
                try {
                    List<JSONObject> backups = new ArrayList<JSONObject>();
                    List<JSONObject> all = Backups.read(backupDir());
                    for (int i = all.size() - 1; i >= 0; i--) {
                        for (int j = 0; j < pending.length(); j++) {
                            if (pending.optLong(j) == all.get(i).optLong("time")) {
                                all.get(i).remove("file");
                                backups.add(all.get(i));
                            }
                        }
                    }
                    String before = Cloud.shape(store.snapshot());
                    Cloud.Dav dav = new Cloud.Dav(server(), user(), secretOf("password"), TIMEOUT);
                    try {
                        Cloud.sync(dav, secretOf("phrase"), store, backups, false, System.currentTimeMillis());
                    } finally {
                        different = !before.equals(Cloud.shape(store.snapshot()));
                    }
                } catch (Cloud.Failure e) {
                    code = e.code;
                } catch (RuntimeException e) {
                    code = "disk";
                }
                final String result = code;
                final boolean news = different;
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        finished(result, news, editsBefore, generation, pending);
                    }
                });
            }
        });
    }

    private void finished(String code, boolean news, int editsBefore, String generation, JSONArray sent) {
        running = false;
        List<Result> done = new ArrayList<Result>(waiting);
        waiting.clear();
        if (config.getString("password", "").equals(generation)) { // ni désactivée ni réglée autrement
            if (code == null) {
                failures = 0;
                SharedPreferences.Editor edit = config.edit().putLong("lastSync", System.currentTimeMillis());
                if (edits == editsBefore) edit.putBoolean("dirty", false);
                JSONArray left = new JSONArray(), now = pending();
                for (int i = 0; i < now.length(); i++) {
                    boolean done_ = false;
                    for (int j = 0; j < sent.length(); j++) done_ = done_ || sent.optLong(j) == now.optLong(i);
                    if (!done_) left.put(now.optLong(i));
                }
                edit.putString("pending", left.toString()).apply();
                set("ok", null);
                if (screens > 0) request(PERIOD);
            } else {
                set(code.equals("offline") ? "offline" : "error", code);
                if (code.equals("offline") || code.equals("server") || code.equals("disk")) {
                    if (screens > 0) request(RETRY[Math.min(failures, RETRY.length - 1)]);
                    failures++;
                }
            }
        }
        if (news) changed();
        for (Result r : done) r.done(code);
        if (again) {
            again = false;
            request(0);
        }
    }

    /** Attend au plus « ms » : avant d'ouvrir une série, sans bloquer si la connexion traîne. */
    void refresh(long ms, final Runnable then) {
        final boolean[] called = {false};
        final Runnable once = new Runnable() {
            @Override
            public void run() {
                if (called[0]) return;
                called[0] = true;
                then.run();
            }
        };
        if (!configured()) {
            once.run();
            return;
        }
        main.postDelayed(once, ms);
        run(new Result() {
            @Override
            public void done(String code) {
                once.run();
            }
        });
    }

    /* ---------- réglage ---------- */

    /** Premier réglage : enregistré seulement si la connexion, le mot de passe et la phrase sont bons. */
    void setup(String server, String user, String password, String phrase, final boolean replace,
            final Result then) {
        final String url = server.trim().length() == 0 ? KOOFR : server.trim();
        final String account = user.trim();
        final String key = password.replaceAll("\\s+", "");
        final String secret = Vault.normal(phrase);
        if (account.length() == 0 || key.length() == 0) {
            then.done("missing");
            return;
        }
        if (secret.length() < 6) {
            then.done("short");
            return;
        }
        settingUp = true; // aucun passage avec l'ancien réglage pendant ce temps
        main.removeCallbacks(timer);
        due = 0;
        final Store store = new Store(context);
        worker.execute(new Runnable() { // le fil unique passe après un éventuel passage en cours
            @Override
            public void run() {
                String code = null;
                try {
                    Cloud.sync(new Cloud.Dav(url, account, key, TIMEOUT), secret, store,
                            new ArrayList<JSONObject>(), replace, System.currentTimeMillis());
                } catch (Cloud.Failure e) {
                    code = e.code;
                } catch (RuntimeException e) {
                    code = "disk";
                }
                final String result = code;
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        finishSetup(result, url, account, key, secret, then);
                    }
                });
            }
        });
    }

    private void finishSetup(String code, String url, String account, String key, String secret, Result then) {
        settingUp = false;
        if (code == null) {
            try {
                JSONArray pending = new JSONArray();
                for (JSONObject b : Backups.read(backupDir())) pending.put(b.optLong("time"));
                config.edit().clear().putString("server", url).putString("user", account)
                        .putString("password", hide(key)).putString("phrase", hide(secret))
                        .putString("pending", pending.toString())
                        .putLong("lastSync", System.currentTimeMillis()).apply();
                if (!marker().exists() && !marker().createNewFile()) throw new IOException("repère");
                set("ok", null);
                changed();
                request(0); // envoie les sauvegardes déjà faites
            } catch (Exception e) {
                code = "disk";
            }
        } else request(PERIOD);
        then.done(code);
    }

    void disable() {
        main.removeCallbacks(timer);
        due = 0;
        config.edit().clear().apply();
        ((JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE)).cancel(JOB);
        set("off", null);
    }

    /* ---------- le mot de passe, chiffré par la puce du téléphone ---------- */

    private static SecretKey key() throws GeneralSecurityException, IOException {
        KeyStore keys = KeyStore.getInstance("AndroidKeyStore");
        keys.load(null);
        if (!keys.containsAlias("omni-lectures")) {
            KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder("omni-lectures",
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .build());
            generator.generateKey();
        }
        return (SecretKey) keys.getKey("omni-lectures", null);
    }

    private static String hide(String text) throws GeneralSecurityException, IOException {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key());
        return Vault.base64(cipher.getIV()) + ":" + Vault.base64(cipher.doFinal(Vault.utf8(text)));
    }

    private static String show(String hidden) throws GeneralSecurityException, IOException {
        String[] parts = hidden.split(":");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Vault.unbase64(parts[0])));
        return new String(cipher.doFinal(Vault.unbase64(parts[1])), "UTF-8");
    }

    /* ---------- sauvegardes ---------- */

    private File backupDir() {
        return new File(context.getFilesDir(), "lectures-sauvegardes");
    }

    private JSONArray pending() {
        try {
            return new JSONArray(config.getString("pending", "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /** Crée une sauvegarde si les lectures ont changé. spaced : pas plus d'une par heure. */
    void backup(boolean spaced) {
        Store store = new Store(context);
        try {
            JSONObject data = store.snapshot();
            JSONArray reads = data.getJSONArray(Store.READS);
            for (int i = 0; i < reads.length(); i++) reads.getJSONObject(i).remove("other");
            data.remove("gone");
            data.put("app", "Marque-Page").put("time", System.currentTimeMillis())
                    .put("device", store.device()).put("deviceName", store.deviceName());
            if (Backups.add(backupDir(), data, spaced) && configured()) {
                JSONArray all = pending().put(data.getLong("time")), last = new JSONArray();
                for (int i = Math.max(0, all.length() - Cloud.SLOTS); i < all.length(); i++) last.put(all.get(i));
                config.edit().putString("pending", last.toString()).apply();
            }
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Avant une suppression : la dernière sauvegarde doit contenir ce qu'on va effacer. */
    void beforeDelete(String kind, String id) {
        List<JSONObject> all = Backups.read(backupDir());
        JSONArray items = all.isEmpty() ? null : all.get(0).optJSONArray(kind);
        for (int i = 0; items != null && i < items.length(); i++) {
            if (id.equals(items.optJSONObject(i).optString("id"))) return;
        }
        backup(false);
    }

    interface Found {
        void done(List<JSONObject> backups, boolean online);
    }

    /** Toutes les sauvegardes connues : d'ici et, si possible, en ligne. */
    void backups(final Found then) {
        final List<JSONObject> local = Backups.read(backupDir());
        if (!configured()) {
            then.done(local, true);
            return;
        }
        worker.execute(new Runnable() {
            @Override
            public void run() {
                final List<JSONObject> all = new ArrayList<JSONObject>(local);
                boolean reached = false;
                try {
                    Cloud.Dav dav = new Cloud.Dav(server(), user(), secretOf("password"), 20000);
                    for (JSONObject b : Cloud.onlineBackups(dav, secretOf("phrase"))) {
                        boolean known = false;
                        for (JSONObject k : all) {
                            known = known || (k.optLong("time") == b.optLong("time")
                                    && k.optString("device").equals(b.optString("device")));
                        }
                        if (!known) all.add(b);
                    }
                    reached = true;
                } catch (Cloud.Failure e) {
                    // hors ligne : seulement celles d'ici
                }
                java.util.Collections.sort(all, new java.util.Comparator<JSONObject>() {
                    @Override
                    public int compare(JSONObject a, JSONObject b) {
                        return Long.compare(b.optLong("time"), a.optLong("time"));
                    }
                });
                final boolean online = reached;
                main.post(new Runnable() {
                    @Override
                    public void run() {
                        then.done(all, online);
                    }
                });
            }
        });
    }

    /** Remet une sauvegarde. L'état actuel est d'abord sauvegardé à son tour. */
    void restore(JSONObject saved) {
        Store store = new Store(context);
        backup(false);
        synchronized (store.lock()) {
            store.replaceAll(Merge.restore(store.snapshot(), saved, store.device(), store.deviceName(),
                    System.currentTimeMillis()), null);
        }
        edited();
        changed();
        request(0);
    }
}
