// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.security.GeneralSecurityException;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.HashMap;
import java.util.Map;
import java.util.zip.GZIPInputStream;
import java.util.zip.GZIPOutputStream;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Chiffrement de la copie en ligne : gzip, puis AES-256-GCM avec une clé tirée de la phrase secrète
 * par PBKDF2 (même format que pc/src/core/vault.js).
 */
final class Vault {
    private static final int ITERATIONS = 150000;
    private static final String START = "{\"mp\":1,";
    private static final String B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Map<String, byte[]> KEYS = new HashMap<String, byte[]>(); // le calcul est lent

    private Vault() {
    }

    static final class Content {
        final String json;
        final byte[] salt;

        Content(String json, byte[] salt) {
            this.json = json;
            this.salt = salt;
        }
    }

    static String base64(byte[] data) {
        StringBuilder out = new StringBuilder((data.length + 2) / 3 * 4);
        for (int i = 0; i < data.length; i += 3) {
            int n = (data[i] & 255) << 16 | (i + 1 < data.length ? (data[i + 1] & 255) << 8 : 0)
                    | (i + 2 < data.length ? data[i + 2] & 255 : 0);
            out.append(B64.charAt(n >> 18)).append(B64.charAt(n >> 12 & 63))
                    .append(i + 1 < data.length ? B64.charAt(n >> 6 & 63) : '=')
                    .append(i + 2 < data.length ? B64.charAt(n & 63) : '=');
        }
        return out.toString();
    }

    static byte[] unbase64(String text) {
        ByteArrayOutputStream out = new ByteArrayOutputStream(text.length() / 4 * 3);
        int bits = 0, count = 0;
        for (int i = 0; i < text.length(); i++) {
            int v = B64.indexOf(text.charAt(i));
            if (v < 0) continue;
            bits = bits << 6 | v;
            count += 6;
            if (count >= 8) {
                count -= 8;
                out.write(bits >> count & 255);
            }
        }
        return out.toByteArray();
    }

    private static boolean space(int c) {
        return Character.isWhitespace(c) || Character.isSpaceChar(c) || c == 0xFEFF;
    }

    static String normal(String phrase) {
        String s = Normalizer.normalize(phrase, Normalizer.Form.NFC);
        int a = 0, b = s.length();
        while (a < b && space(s.charAt(a))) a++;
        while (b > a && space(s.charAt(b - 1))) b--;
        return s.substring(a, b);
    }

    // PBKDF2-HMAC-SHA256, un seul bloc (32 octets). Écrit ici car Android 7 ne le fournit pas.
    private static byte[] derive(String phrase, byte[] salt, int iterations) throws GeneralSecurityException {
        byte[] password = utf8(phrase);
        Mac mac = Mac.getInstance("HmacSHA256");
        mac.init(new SecretKeySpec(password, "HmacSHA256"));
        mac.update(salt);
        byte[] u = mac.doFinal(new byte[]{0, 0, 0, 1});
        byte[] key = u.clone();
        for (int i = 1; i < iterations; i++) {
            u = mac.doFinal(u);
            for (int j = 0; j < key.length; j++) key[j] ^= u[j];
        }
        return key;
    }

    private static synchronized byte[] key(String phrase, byte[] salt, int iterations)
            throws GeneralSecurityException {
        String id = iterations + ":" + base64(salt) + ":" + phrase;
        byte[] key = KEYS.get(id);
        if (key == null) {
            if (KEYS.size() > 8) KEYS.clear();
            key = derive(phrase, salt, iterations);
            KEYS.put(id, key);
        }
        return key;
    }

    static byte[] utf8(String s) {
        try {
            return s.getBytes("UTF-8");
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private static byte[] random(int n) {
        byte[] b = new byte[n];
        RANDOM.nextBytes(b);
        return b;
    }

    /** salt : celui du fichier déjà en ligne (ou null), pour ne pas recalculer la clé à chaque envoi. */
    static String seal(String json, String phrase, byte[] salt) {
        try {
            if (salt == null) salt = random(16);
            byte[] iv = random(12);
            ByteArrayOutputStream zipped = new ByteArrayOutputStream();
            try (GZIPOutputStream gzip = new GZIPOutputStream(zipped)) {
                gzip.write(utf8(json));
            }
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key(normal(phrase), salt, ITERATIONS), "AES"),
                    new GCMParameterSpec(128, iv));
            return START + "\"salt\":\"" + base64(salt) + "\",\"iter\":" + ITERATIONS + ",\"iv\":\"" + base64(iv)
                    + "\",\"data\":\"" + base64(cipher.doFinal(zipped.toByteArray())) + "\"}";
        } catch (IOException | GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Erreurs : « format » (pas un fichier Marque-Page), « damaged » (envoi coupé), « phrase ». */
    static Content open(String text, String phrase) throws Cloud.Failure {
        if (!text.startsWith(START)) throw new Cloud.Failure(START.startsWith(text) ? "damaged" : "format");
        byte[] salt, iv, data;
        int iterations;
        try {
            JSONObject box = new JSONObject(text);
            salt = unbase64(box.getString("salt"));
            iv = unbase64(box.getString("iv"));
            data = unbase64(box.getString("data"));
            iterations = box.getInt("iter");
        } catch (org.json.JSONException e) {
            throw new Cloud.Failure("damaged");
        }
        if (iterations <= 0 || iterations > 1000000 || salt.length < 8 || iv.length != 12 || data.length < 17) {
            throw new Cloud.Failure("damaged");
        }
        byte[] plain;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key(normal(phrase), salt, iterations), "AES"),
                    new GCMParameterSpec(128, iv));
            plain = cipher.doFinal(data);
        } catch (GeneralSecurityException e) {
            throw new Cloud.Failure("phrase");
        }
        try (InputStream in = new GZIPInputStream(new ByteArrayInputStream(plain))) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n = in.read(buffer); n >= 0; n = in.read(buffer)) out.write(buffer, 0, n);
            return new Content(out.toString("UTF-8"), salt);
        } catch (IOException e) {
            throw new Cloud.Failure("damaged");
        }
    }
}
