package io.github.soryaluna.omnigaming;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.Proxy;
import java.net.URL;
import java.nio.charset.Charset;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

import javax.crypto.Cipher;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * L'échange avec Omni sur le PC (voir src/core/phonesync.js). Java ordinaire, sans Android : essayé aussi sur PC.
 * Le QR code donne les adresses du PC, le port et une clé ; tout est chiffré avec elle (AES-256-GCM) dans les deux sens.
 */
public final class Sync {
    private static final Charset UTF8 = Charset.forName("UTF-8");
    static final byte[] AAD_REQUEST = "omni-tel-1-demande".getBytes(UTF8);
    static final byte[] AAD_REPLY = "omni-tel-1-reponse".getBytes(UTF8);
    private static final int MAX_REPLY = 40 * 1024 * 1024;
    private static final int MAX_JSON = 60 * 1024 * 1024;
    private static final String NOT_OMNI = "Ce QR code n'est pas celui d'Omni.";

    private Sync() { }

    /** Un problème expliqué pour la personne. */
    public static final class Problem extends Exception {
        private static final long serialVersionUID = 1L;
        Problem(String message) { super(message); }
    }

    public static String exchange(String code, String demand) throws Problem {
        String[] parts = code == null ? new String[0] : code.trim().split(":");
        if (parts.length != 4 || !"omni1".equals(parts[0])) throw new Problem(NOT_OMNI);
        int port;
        byte[] key;
        try {
            port = Integer.parseInt(parts[2]);
            key = base64url(parts[3]);
        } catch (IllegalArgumentException e) {
            throw new Problem(NOT_OMNI);
        }
        if (port < 1 || port > 65535 || key.length != 32) throw new Problem(NOT_OMNI);
        byte[] body;
        try {
            body = seal(key, demand, AAD_REQUEST);
        } catch (Exception e) {
            throw new Problem("Le chiffrement a échoué sur ce téléphone.");
        }
        for (String host : parts[1].split(",")) {
            if (!localAddress(host)) continue;
            HttpURLConnection c = null;
            try {
                c = (HttpURLConnection) new URL("http://" + host + ":" + port + "/omni").openConnection(Proxy.NO_PROXY);
                c.setConnectTimeout(4000);
                c.setReadTimeout(60000);
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                c.setRequestProperty("Content-Type", "application/octet-stream");
                OutputStream out = c.getOutputStream();
                out.write(body);
                out.close();
                int status = c.getResponseCode();
                if (status == 403) throw new Problem("Ce code n'est plus bon : rouvre la fenêtre du QR code, puis scanne à nouveau.");
                if (status != 200) throw new Problem("L'appareil en face n'a pas pu répondre (" + status + ").");
                InputStream in = c.getInputStream();
                byte[] reply = readAll(in, MAX_REPLY);
                in.close();
                return unseal(key, reply, AAD_REPLY);
            } catch (IOException e) {
                // cette adresse ne répond pas : la suivante
            } catch (GeneralSecurityException e) {
                throw new Problem("La réponse est illisible. Rouvre la fenêtre du QR code en face et recommence.");
            } finally {
                if (c != null) c.disconnect();
            }
        }
        throw new Problem("Je n'arrive pas à joindre l'appareil en face. Vérifie que les deux sont reliés à la même box et que la fenêtre du "
                + "QR code y est ouverte (sur PC : le pare-feu doit autoriser Omni). Sinon, passe par un fichier.");
    }

    /** Seulement une adresse du réseau de la maison (ou de cet appareil) : un QR code piégé ne peut pas viser Internet. */
    static boolean localAddress(String host) {
        String[] p = host.split("\\.");
        if (p.length != 4) return false;
        int[] n = new int[4];
        for (int i = 0; i < 4; i++) {
            if (!p[i].matches("\\d{1,3}")) return false;
            n[i] = Integer.parseInt(p[i]);
            if (n[i] > 255) return false;
        }
        return n[0] == 10 || n[0] == 127 || (n[0] == 192 && n[1] == 168) || (n[0] == 172 && n[1] >= 16 && n[1] <= 31)
                || (n[0] == 100 && n[1] >= 64 && n[1] <= 127);
    }

    static byte[] seal(byte[] key, String text, byte[] aad) throws IOException, GeneralSecurityException {
        byte[] iv = new byte[12];
        new SecureRandom().nextBytes(iv);
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        c.updateAAD(aad);
        byte[] data = c.doFinal(gzip(text));
        byte[] out = new byte[iv.length + data.length];
        System.arraycopy(iv, 0, out, 0, iv.length);
        System.arraycopy(data, 0, out, iv.length, data.length);
        return out;
    }

    static String unseal(byte[] key, byte[] sealed, byte[] aad) throws IOException, GeneralSecurityException {
        if (sealed.length < 28) throw new IOException("trop court");
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, sealed, 0, 12));
        c.updateAAD(aad);
        return gunzip(c.doFinal(sealed, 12, sealed.length - 12));
    }

    public static byte[] gzip(String text) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        GZIPOutputStream out = new GZIPOutputStream(bytes);
        out.write(text.getBytes(UTF8));
        out.close();
        return bytes.toByteArray();
    }

    public static String gunzip(byte[] data) throws IOException {
        InputStream in = new GZIPInputStream(new ByteArrayInputStream(data));
        byte[] plain = readAll(in, MAX_JSON);
        in.close();
        return new String(plain, UTF8);
    }

    private static byte[] readAll(InputStream in, int max) throws IOException {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        byte[] buffer = new byte[65536];
        int n;
        while ((n = in.read(buffer)) > 0) {
            if (bytes.size() + n > max) throw new IOException("trop gros");
            bytes.write(buffer, 0, n);
        }
        return bytes.toByteArray();
    }

    private static byte[] base64url(String s) {
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int value = 0;
        int bits = 0;
        for (int i = 0; i < s.length(); i++) {
            int d = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_".indexOf(s.charAt(i));
            if (d < 0) throw new IllegalArgumentException("base64");
            value = (value << 6) | d;
            bits += 6;
            if (bits >= 8) {
                bits -= 8;
                bytes.write((value >> bits) & 0xff);
            }
        }
        return bytes.toByteArray();
    }
}
