package io.github.soryaluna.omnigaming.books;

import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** 2.0.1 : les livres du téléphone. Chaque fichier est copié dans l'application, nommé par son empreinte ; la liste est un fichier « livres.json ». */
public final class BookFiles {
    public static final long MAX = 2L * 1024 * 1024 * 1024;
    private static final int PIECE = 4 * 1024 * 1024;

    private BookFiles() { }

    private static File dir(Context context) {
        File folder = new File(context.getFilesDir(), "livres");
        folder.mkdirs();
        return folder;
    }

    public static boolean good(String id) {
        return id != null && id.matches("[a-f0-9]{64}");
    }

    private static File book(Context context, String id) {
        if (!good(id)) throw new IllegalArgumentException("livre");
        return new File(dir(context), id + ".book");
    }

    private static File part(Context context, String id) {
        if (!good(id)) throw new IllegalArgumentException("livre");
        return new File(dir(context), id + ".part");
    }

    /** La taille du livre, ou -1 s'il n'est pas là. */
    public static long size(Context context, String id) {
        if (!good(id)) return -1;
        File f = book(context, id);
        return f.isFile() ? f.length() : -1;
    }

    /** Un morceau du livre (4 Mo au plus) ; vide si le livre n'est pas là. */
    public static byte[] read(Context context, String id, long offset, long length) {
        if (!good(id) || offset < 0 || length <= 0) return new byte[0];
        File f = book(context, id);
        long left = f.isFile() ? f.length() - offset : 0;
        if (left <= 0) return new byte[0];
        byte[] bytes = new byte[(int) Math.min(Math.min(left, length), PIECE)];
        try {
            RandomAccessFile in = new RandomAccessFile(f, "r");
            try {
                in.seek(offset);
                in.readFully(bytes);
            } finally {
                in.close();
            }
            return bytes;
        } catch (IOException e) {
            return new byte[0];
        }
    }

    public static synchronized String index(Context context) {
        File f = new File(dir(context), "livres.json");
        if (!f.isFile()) return "";
        try {
            InputStream in = new FileInputStream(f);
            try {
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[65536];
                int n;
                while ((n = in.read(buffer)) > 0) bytes.write(buffer, 0, n);
                return bytes.toString("UTF-8");
            } finally {
                in.close();
            }
        } catch (IOException e) {
            return "";
        }
    }

    /** La liste est écrite à côté puis mise à sa place : une coupure ne l'abîme pas. */
    public static synchronized boolean saveIndex(Context context, String json) {
        if (json == null) return false;
        File f = new File(dir(context), "livres.json");
        File next = new File(f.getPath() + ".tmp");
        try {
            FileOutputStream out = new FileOutputStream(next);
            try {
                out.write(json.getBytes("UTF-8"));
                out.getFD().sync();
            } finally {
                out.close();
            }
            return next.renameTo(f);
        } catch (IOException e) {
            return false;
        }
    }

    public static void delete(Context context, String id) {
        if (!good(id)) return;
        book(context, id).delete();
        part(context, id).delete();
    }

    public static long partSize(Context context, String id) {
        return good(id) ? part(context, id).length() : 0;
    }

    /** Ajoute un morceau reçu du PC, seulement à la suite de ce qui est déjà là. Retourne la taille atteinte. */
    public static synchronized long append(Context context, String id, long at, byte[] data) {
        if (!good(id)) return 0;
        File f = part(context, id);
        long have = f.length();
        if (at != have || data == null || have + data.length > MAX) return have;
        try {
            FileOutputStream out = new FileOutputStream(f, true);
            try {
                out.write(data);
            } finally {
                out.close();
            }
        } catch (IOException e) {
            // plus de place : la taille réelle est rendue, l'échange s'arrête là
        }
        return f.length();
    }

    /** Le fichier reçu est-il bien celui annoncé (son empreinte) ? Oui : il est rangé. Non : il est effacé. */
    public static boolean finish(Context context, String id) {
        if (!good(id)) return false;
        File f = part(context, id);
        if (!f.isFile()) return false;
        try {
            MessageDigest digest = sha();
            InputStream in = new FileInputStream(f);
            try {
                byte[] buffer = new byte[65536];
                int n;
                while ((n = in.read(buffer)) > 0) digest.update(buffer, 0, n);
            } finally {
                in.close();
            }
            if (id.equals(hex(digest.digest())) && f.renameTo(book(context, id))) return true;
        } catch (IOException e) {
            // illisible : traité comme abîmé
        }
        f.delete();
        return false;
    }

    /** Copie un fichier choisi dans l'application. Retourne { empreinte, nom, taille }. */
    public static String[] copy(Context context, Uri uri) throws IOException {
        String name = name(context, uri);
        File temp = File.createTempFile("ajout-", ".tmp", dir(context));
        try {
            MessageDigest digest = sha();
            long total = 0;
            InputStream in = context.getContentResolver().openInputStream(uri);
            if (in == null) throw new IOException("illisible");
            try {
                OutputStream out = new FileOutputStream(temp);
                try {
                    byte[] buffer = new byte[65536];
                    int n;
                    while ((n = in.read(buffer)) > 0) {
                        total += n;
                        if (total > MAX) throw new IOException("trop gros");
                        digest.update(buffer, 0, n);
                        out.write(buffer, 0, n);
                    }
                } finally {
                    out.close();
                }
            } finally {
                in.close();
            }
            String id = hex(digest.digest());
            File target = book(context, id);
            if (!target.isFile() && !temp.renameTo(target)) throw new IOException("rangement");
            return new String[] { id, name, String.valueOf(total) };
        } finally {
            temp.delete();   // déjà déplacé : rien à effacer
        }
    }

    public static String name(Context context, Uri uri) {
        String name = null;
        try {
            Cursor cursor = context.getContentResolver().query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null);
            if (cursor != null) {
                try {
                    if (cursor.moveToFirst()) name = cursor.getString(0);
                } finally {
                    cursor.close();
                }
            }
        } catch (RuntimeException e) {
            // certaines applications de fichiers ne donnent pas le nom
        }
        if (name == null) name = uri.getLastPathSegment();
        return name == null ? "livre" : name;
    }

    private static MessageDigest sha() {
        try {
            return MessageDigest.getInstance("SHA-256");
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(Character.forDigit((b >> 4) & 15, 16)).append(Character.forDigit(b & 15, 16));
        return out.toString();
    }
}
