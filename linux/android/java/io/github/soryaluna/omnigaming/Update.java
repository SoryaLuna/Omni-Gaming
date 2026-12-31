package io.github.soryaluna.omnigaming;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.os.Build;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * 2.0.1 : les mises à jour d'Omni depuis GitHub. La page choisit le fichier (core/apkupdate.js) ; ici on le télécharge, on le vérifie
 * et on le confie à Android, qui demande toujours confirmation et refuse un fichier signé avec une autre clé.
 */
final class Update {
    private static final String LATEST = "https://api.github.com/repos/SoryaLuna/Omni/releases/latest";
    private static final String FROM = "https://github.com/SoryaLuna/";
    private static final long BIGGEST = 100L * 1024 * 1024;

    interface Progress {
        void at(int percent);
    }

    private Update() { }

    private static HttpURLConnection open(String address) throws IOException {
        HttpURLConnection link = (HttpURLConnection) new URL(address).openConnection();
        link.setConnectTimeout(8000);
        link.setReadTimeout(20000);
        link.setRequestProperty("User-Agent", "Omni");
        return link;
    }

    /** La dernière version publiée, telle que GitHub la décrit ; "{\"assets\":[]}" s'il n'y en a aucune. */
    static String latest() throws IOException {
        HttpURLConnection link = open(LATEST);
        link.setRequestProperty("Accept", "application/vnd.github+json");
        try {
            int status = link.getResponseCode();
            if (status == 404) return "{\"assets\":[]}";
            if (status != 200) throw new IOException("GitHub " + status);
            InputStream in = link.getInputStream();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[65536];
            int n;
            while ((n = in.read(buffer)) > 0) {
                bytes.write(buffer, 0, n);
                if (bytes.size() > 1024 * 1024) throw new IOException("réponse trop grosse");
            }
            in.close();
            return bytes.toString("UTF-8");
        } finally {
            link.disconnect();
        }
    }

    /** Télécharge, vérifie, puis demande à Android d'installer. Le message d'erreur est pour l'utilisateur. */
    static void install(Context context, String url, String sha256, Progress progress) throws IOException {
        if (url == null || !url.startsWith(FROM)) throw new IOException("Adresse refusée.");
        File apk = new File(context.getCacheDir(), "omni-maj.apk");
        try {
            download(url, apk, sha256, progress);
            check(context, apk);
            session(context, apk);
        } finally {
            apk.delete();
        }
    }

    private static void download(String url, File to, String sha256, Progress progress) throws IOException {
        MessageDigest digest;
        try {
            digest = MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IOException("Vérification impossible sur cet appareil.");
        }
        HttpURLConnection link = open(url);
        try {
            if (link.getResponseCode() != 200 || !"https".equals(link.getURL().getProtocol())) {
                throw new IOException("Le téléchargement a échoué.");
            }
            long total = link.getContentLength();
            long got = 0;
            int shown = -1;
            InputStream in = link.getInputStream();
            OutputStream out = new FileOutputStream(to);
            try {
                byte[] buffer = new byte[65536];
                int n;
                while ((n = in.read(buffer)) > 0) {
                    got += n;
                    if (got > BIGGEST) throw new IOException("Fichier trop gros.");
                    out.write(buffer, 0, n);
                    digest.update(buffer, 0, n);
                    int percent = total > 0 ? (int) (got * 100 / total) : 0;
                    if (percent != shown) {
                        shown = percent;
                        progress.at(percent);
                    }
                }
            } finally {
                out.close();
                in.close();
            }
            if (total > 0 && got != total) throw new IOException("Le téléchargement s'est arrêté avant la fin.");
        } finally {
            link.disconnect();
        }
        if (sha256 != null && sha256.length() == 64) {
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format("%02x", b & 0xff));
            if (!hex.toString().equalsIgnoreCase(sha256)) throw new IOException("Le fichier reçu est abîmé : réessaie.");
        }
    }

    /** Le fichier est-il bien Omni, et plus récent que celui installé ? */
    private static void check(Context context, File apk) throws IOException {
        PackageInfo info = context.getPackageManager().getPackageArchiveInfo(apk.getPath(), 0);
        if (info == null || !context.getPackageName().equals(info.packageName)) throw new IOException("Ce fichier n'est pas Omni.");
        try {
            if (info.versionCode <= context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionCode) {
                throw new IOException("Cette version n'est pas plus récente.");
            }
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            throw new IOException("Version installée introuvable.");
        }
    }

    private static void session(Context context, File apk) throws IOException {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        int id = installer.createSession(params);
        PackageInstaller.Session session = installer.openSession(id);
        boolean sent = false;
        try {
            InputStream in = new FileInputStream(apk);
            OutputStream out = session.openWrite("omni", 0, apk.length());
            try {
                byte[] buffer = new byte[65536];
                int n;
                while ((n = in.read(buffer)) > 0) out.write(buffer, 0, n);
                session.fsync(out);
            } finally {
                out.close();
                in.close();
            }
            // Android 12 et plus : la réponse du système doit pouvoir être complétée (FLAG_MUTABLE).
            int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? 0x02000000 : 0);
            PendingIntent answer = PendingIntent.getBroadcast(context, id, new Intent(context, UpdateReceiver.class), flags);
            session.commit(answer.getIntentSender());
            sent = true;
        } finally {
            if (!sent) session.abandon();
            session.close();
        }
    }
}
