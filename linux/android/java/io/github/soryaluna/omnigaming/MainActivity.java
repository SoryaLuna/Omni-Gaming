package io.github.soryaluna.omnigaming;

import android.Manifest;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioManager;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.Drawable;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Vibrator;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import io.github.soryaluna.omnigaming.books.BookActivity;
import io.github.soryaluna.omnigaming.books.BookFiles;
import io.github.soryaluna.omnigaming.lecture.Reading;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;

/** L'application : une page (assets) affichée dans une vue web, et les quelques gestes qu'elle ne peut pas faire seule. */
public class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/index.html";
    private static final int ASK_CAMERA = 1;
    private static final int ASK_NOTICES = 2;
    // écrit en entier : le SDK 23 utilisé pour compiler ne connaît pas cette autorisation
    private static final String NOTICES = "android.permission.POST_NOTIFICATIONS";
    private boolean noticesAsked;
    private static final int PICK_FILE = 2;
    private static final int CREATE_FILE = 3;
    private static final int PICK_BOOKS = 4;

    private WebView web;
    private boolean gone;      // le moteur de la page a été arrêté par Android : l'écran va se rouvrir
    private final Map<String, String> results = new ConcurrentHashMap<String, String>();
    // 2.0.1 : cet appareil affiche un QR code (Host) ; chaque demande reçue passe par la page, qui répond.
    private Host host;
    private int asks;
    private final Map<String, String> demands = new ConcurrentHashMap<String, String>();
    private final Map<String, BlockingQueue<String>> answers = new ConcurrentHashMap<String, BlockingQueue<String>>();
    private String cameraId;
    private String createId;
    private String pickId;     // « Mes livres » : en attente du choix des fichiers
    private byte[] createData;
    private ValueCallback<Uri[]> chooser;
    private Reading reading;   // la page « Lecture » : bibliothèque, lecteur et synchronisation Koofr

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        // 2.0.1 : les boutons de volume règlent le son d'Omni (multimédia), même quand rien ne joue encore.
        setVolumeControlStream(AudioManager.STREAM_MUSIC);
        web = new WebView(this);
        reading = new Reading(this, new Reading.Page() {
            @Override
            public void readingChanged() {
                web.post(new Runnable() {
                    @Override
                    public void run() {
                        if (!gone) web.evaluateJavascript("window.omniReading && window.omniReading()", null);
                    }
                });
            }
        });
        web.setBackgroundColor(0xFF0B0B14);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);   // la mémoire de la Roue des choix (tes roues)
        settings.setAllowFileAccess(false);
        settings.setSupportZoom(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "OmniNative");
        RadioService.listen(radioChanged);   // 2.1.5 : la page suit la radio (notification, casque)
        web.setWebViewClient(new WebViewClient() {
            // Pas de @Override : méthode d'Android 8 (API 26), absente du SDK 23 utilisé pour compiler. Voir WebGone.
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                gone = true;
                WebGone.reopen(MainActivity.this);
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return asset(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                if (url.startsWith("https://" + HOST + "/")) return false;
                open(url);
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                runOnUiThread(new Runnable() {
                    @Override
                    public void run() {
                        if (HOST.equals(request.getOrigin().getHost()) && hasCamera()) {
                            request.grant(new String[] { PermissionRequest.RESOURCE_VIDEO_CAPTURE });
                        } else {
                            request.deny();
                        }
                    }
                });
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                String[] types = params.getAcceptTypes();
                Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(types.length > 0 && types[0].startsWith("image/") ? "image/*" : "*/*");
                try {
                    startActivityForResult(Intent.createChooser(intent, "Choisir un fichier"), PICK_FILE);
                } catch (ActivityNotFoundException e) {
                    chooser = null;
                    return false;
                }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(START);
    }

    private WebResourceResponse asset(Uri uri) {
        if (!HOST.equals(uri.getHost())) return null;   // les jaquettes : le réseau, comme d'habitude
        String path = uri.getPath();
        if (path != null && path.startsWith("/cover/")) {   // la couverture d'une série, gardée sur le téléphone
            byte[] picture = reading.cover(path.substring("/cover/".length()));
            return new WebResourceResponse(picture == null ? "text/plain" : "image/jpeg", null,
                    new ByteArrayInputStream(picture == null ? new byte[0] : picture));
        }
        if (path != null && path.startsWith("/assets/") && !path.contains("..")) {
            String name = path.substring("/assets/".length());
            String type = name.endsWith(".html") ? "text/html" : name.endsWith(".js") ? "text/javascript"
                    : name.endsWith(".css") ? "text/css" : "text/plain";
            try {
                return new WebResourceResponse(type, "utf-8", getAssets().open(name));
            } catch (IOException e) {
                // fichier absent : réponse vide
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
    }

    /** Une image en https (3 Mo au plus), en « données » pour la page. */
    private static String picture(String address) throws IOException {
        if (address == null || !address.startsWith("https://")) throw new IOException("adresse");
        HttpURLConnection link = (HttpURLConnection) new URL(address).openConnection();
        link.setConnectTimeout(6000);
        link.setReadTimeout(8000);
        try {
            String type = link.getContentType();
            if (link.getResponseCode() != 200 || type == null || !type.matches("image/(jpeg|png|webp)(;.*)?")) throw new IOException("image");
            InputStream in = link.getInputStream();
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[65536];
            int n;
            while ((n = in.read(buffer)) > 0) {
                bytes.write(buffer, 0, n);
                if (bytes.size() > 3 * 1024 * 1024) throw new IOException("trop grosse");
            }
            in.close();
            return "data:" + type.split(";")[0] + ";base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
        } finally {
            link.disconnect();
        }
    }

    private boolean hasCamera() {
        return checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
    }

    private void done(final String id, final boolean ok, String data) {
        results.put(id, data == null ? "" : data);
        final String call = "window.omniDone && window.omniDone('" + id.replaceAll("[^a-z0-9]", "") + "'," + ok + ")";
        web.post(new Runnable() {
            @Override
            public void run() {
                if (!gone) web.evaluateJavascript(call, null);
            }
        });
    }

    private void open(String url) {
        if (url == null || !url.startsWith("https://")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "Aucun navigateur pour ouvrir cette adresse.", Toast.LENGTH_LONG).show();
        }
    }

    private File file(String name) {
        if (name == null || !name.matches("[a-z]{1,20}")) throw new IllegalArgumentException("nom");
        return new File(getFilesDir(), name + ".json");
    }

    @Override
    public void onBackPressed() {
        if (gone) return;
        web.evaluateJavascript("window.omniBack ? window.omniBack() : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(int code, String[] permissions, int[] grants) {
        if (code == ASK_CAMERA && cameraId != null) {
            done(cameraId, grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED, "");
            cameraId = null;
        } else if (code == ASK_NOTICES && grants.length > 0 && grants[0] == PackageManager.PERMISSION_GRANTED && RadioService.active()) {
            radioAsk(new Intent(this, RadioService.class).setAction(RadioService.SHOW));   // la radio joue déjà : sa barre apparaît
        }
    }

    @Override
    protected void onActivityResult(int code, int result, Intent data) {
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        if (code == PICK_FILE && chooser != null) {
            chooser.onReceiveValue(uri == null ? null : new Uri[] { uri });
            chooser = null;
        } else if (code == PICK_BOOKS && pickId != null) {
            addBooks(pickId, result == RESULT_OK ? data : null);
            pickId = null;
        } else if (code == CREATE_FILE && createId != null) {
            boolean ok = false;
            if (uri != null && createData != null) {
                try {
                    OutputStream out = getContentResolver().openOutputStream(uri);
                    out.write(createData);
                    out.close();
                    ok = true;
                } catch (Exception e) {
                    Toast.makeText(this, "Le fichier n'a pas pu être enregistré.", Toast.LENGTH_LONG).show();
                }
            }
            done(createId, ok, "");
            createId = null;
            createData = null;
        }
    }

    // 2.0.1 : les fichiers choisis sont copiés dans l'application (hors de l'écran : un gros livre prend du temps).
    private void addBooks(final String id, Intent data) {
        final List<Uri> files = new ArrayList<Uri>();
        if (data != null && data.getClipData() != null) {
            for (int i = 0; i < data.getClipData().getItemCount(); i++) files.add(data.getClipData().getItemAt(i).getUri());
        } else if (data != null && data.getData() != null) {
            files.add(data.getData());
        }
        if (files.isEmpty()) {
            done(id, false, "");
            return;
        }
        Toast.makeText(this, "Ajout en cours…", Toast.LENGTH_SHORT).show();
        new Thread(new Runnable() {
            @Override
            public void run() {
                JSONArray list = new JSONArray();
                for (Uri uri : files) {
                    try {
                        JSONObject one = new JSONObject();
                        try {
                            String[] copied = BookFiles.copy(MainActivity.this, uri);
                            one.put("id", copied[0]).put("name", copied[1]).put("size", Long.parseLong(copied[2]));
                        } catch (IOException e) {
                            one.put("name", BookFiles.name(MainActivity.this, uri)).put("error", true);
                        } catch (RuntimeException e) {
                            one.put("name", "fichier").put("error", true);
                        }
                        list.put(one);
                    } catch (JSONException e) {
                        // impossible ici : des textes et des nombres
                    }
                }
                done(id, true, list.toString());
            }
        }).start();
    }

    @Override
    protected void onStart() {
        super.onStart();
        if (!gone) {
            web.onResume();
            radioChanged.changed();
            // de retour d'un livre : la place lue s'affiche
            web.postDelayed(new Runnable() {
                @Override
                public void run() {
                    if (!gone) web.evaluateJavascript("window.omniBooksChanged && window.omniBooksChanged()", null);
                }
            }, 300);
        }
        reading.start();
    }

    @Override
    protected void onStop() {
        reading.stop();
        if (!gone) web.onPause();   // rien ne bouge derrière le lecteur ou une autre application
        super.onStop();
    }

    private String askPage(String demand) throws InterruptedException, IOException {
        final String n;
        synchronized (demands) {
            n = "h" + (++asks);
        }
        BlockingQueue<String> queue = new ArrayBlockingQueue<String>(1);
        demands.put(n, demand);
        answers.put(n, queue);
        web.post(new Runnable() {
            @Override
            public void run() {
                if (!gone) web.evaluateJavascript("window.omniHostAsk && window.omniHostAsk('" + n + "')", null);
            }
        });
        try {
            String reply = queue.poll(60, TimeUnit.SECONDS);
            if (reply == null) throw new IOException("pas de réponse");
            return reply;
        } finally {
            demands.remove(n);
            answers.remove(n);
        }
    }

    private void keepScreen(final boolean on) {
        runOnUiThread(new Runnable() {
            @Override
            public void run() {
                if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
        });
    }

    private synchronized void closeHost() {
        if (host != null) host.close();
        host = null;
    }

    private final RadioService.Listener radioChanged = new RadioService.Listener() {
        @Override
        public void changed() {
            web.post(new Runnable() {
                @Override
                public void run() {
                    if (!gone) web.evaluateJavascript("window.omniRadio && window.omniRadio()", null);
                }
            });
        }
    };

    /** Android 13 et plus : sans cet accord, la barre « Pause / Arrêter » de la radio n'apparaît pas. Demandé à la première écoute. */
    private void askNotices() {
        if (Build.VERSION.SDK_INT < 33 || noticesAsked || checkSelfPermission(NOTICES) == PackageManager.PERMISSION_GRANTED) return;
        noticesAsked = true;
        requestPermissions(new String[] { NOTICES }, ASK_NOTICES);
    }

    private void radioAsk(Intent intent) {
        try {
            startService(intent);
        } catch (IllegalStateException e) {
            // Android refuse un service si Omni n'est plus à l'écran : rien à faire ici
        }
    }

    @Override
    protected void onDestroy() {
        RadioService.forget(radioChanged);
        closeHost();
        web.destroy();
        super.onDestroy();
    }

    /** Ce que la page peut demander (liste fermée). La page est la nôtre : rien d'autre n'est chargé dans cette vue. */
    public final class Bridge {
        @JavascriptInterface
        public String version() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (PackageManager.NameNotFoundException e) {
                return "";
            }
        }

        @JavascriptInterface
        public String load(String name) {
            try {
                File f = file(name);
                if (!f.exists()) return "";
                InputStream in = new FileInputStream(f);
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                byte[] buffer = new byte[65536];
                int n;
                while ((n = in.read(buffer)) > 0) bytes.write(buffer, 0, n);
                in.close();
                return bytes.toString("UTF-8");
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public synchronized boolean save(String name, String text) {
            try {
                File f = file(name);
                File next = new File(f.getPath() + ".tmp");
                FileOutputStream out = new FileOutputStream(next);
                out.write(text.getBytes("UTF-8"));
                out.getFD().sync();
                out.close();
                return next.renameTo(f);
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public String result(String id) {
            String r = results.remove(id);
            return r == null ? "" : r;
        }

        @JavascriptInterface
        public void camera(final String id) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (hasCamera()) {
                        done(id, true, "");
                    } else {
                        cameraId = id;
                        requestPermissions(new String[] { Manifest.permission.CAMERA }, ASK_CAMERA);
                    }
                }
            });
        }

        @JavascriptInterface
        public void sync(final String id, final String code, final String demand) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    noDirectLink(code);
                    try {
                        done(id, true, Sync.exchange(code, demand));
                    } catch (Sync.Problem e) {
                        done(id, false, e.getMessage());
                    } catch (RuntimeException e) {
                        done(id, false, "L'échange a échoué.");
                    } catch (OutOfMemoryError e) {
                        done(id, false, "La liste est trop grosse pour ce téléphone.");
                    } finally {
                        noDirectLink(code);
                    }
                }
            }).start();
        }

        // 1.4.15 : avec certaines cartes Wi-Fi de PC, la liaison directe (TDLS) entre le téléphone et le PC bloque les réponses du PC. On demande à ne pas
        // l'utiliser avec le PC, avant et après chaque envoi. Un téléphone qui refuse : rien ne change.
        private void noDirectLink(String code) {
            try {
                String[] parts = code == null ? new String[0] : code.trim().split(":");
                if (parts.length != 4) return;
                WifiManager wifi = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
                if (wifi == null) return;
                for (String host : parts[1].split(",")) {
                    if (Sync.localAddress(host)) wifi.setTdlsEnabled(InetAddress.getByName(host), false);
                }
            } catch (Exception e) {
                // refusé par ce téléphone : sans conséquence
            }
        }

        /** 2.0.1 : la dernière version publiée sur GitHub (la page y cherche le fichier d'Omni). */
        @JavascriptInterface
        public void updateCheck(final String id) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        done(id, true, Update.latest());
                    } catch (IOException e) {
                        done(id, false, "");
                    } catch (RuntimeException e) {
                        done(id, false, "");
                    }
                }
            }).start();
        }

        /** 2.0.1 : télécharge la mise à jour, la vérifie et la confie à Android. L'avancement arrive par window.omniUpdate. */
        @JavascriptInterface
        public void updateInstall(final String id, final String url, final String sha256) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        Update.install(MainActivity.this, url, sha256, new Update.Progress() {
                            @Override
                            public void at(final int percent) {
                                web.post(new Runnable() {
                                    @Override
                                    public void run() {
                                        if (!gone) web.evaluateJavascript("window.omniUpdate && window.omniUpdate(" + percent + ")", null);
                                    }
                                });
                            }
                        });
                        done(id, true, "");
                    } catch (IOException e) {
                        done(id, false, e.getMessage());
                    } catch (RuntimeException e) {
                        done(id, false, "");
                    }
                }
            }).start();
        }

        /** 2.0.1 : ouvre la porte et donne le texte du QR code ; "" si l'appareil n'est sur aucun réseau local. */
        @JavascriptInterface
        public String hostStart() {
            synchronized (MainActivity.this) {
                closeHost();
                try {
                    host = new Host(new Host.Answer() {
                        @Override
                        public String answer(String demand) throws Exception {
                            return askPage(demand);
                        }
                    });
                } catch (IOException e) {
                    return "";
                }
                String code = host.code(Host.addresses());
                if (code.length() == 0) closeHost();
                else keepScreen(true);
                return code;
            }
        }

        @JavascriptInterface
        public void hostStop() {
            closeHost();
            keepScreen(false);
        }

        @JavascriptInterface
        public String hostDemand(String n) {
            String demand = n == null ? null : demands.remove(n);
            return demand == null ? "" : demand;
        }

        @JavascriptInterface
        public void hostReply(String n, String json) {
            BlockingQueue<String> queue = n == null ? null : answers.get(n);
            if (queue != null && json != null) queue.offer(json);
        }

        @JavascriptInterface
        public String gzip(String text) {
            try {
                return Base64.encodeToString(Sync.gzip(text), Base64.NO_WRAP);
            } catch (IOException e) {
                return "";
            }
        }

        @JavascriptInterface
        public String gunzip(String base64) {
            try {
                return Sync.gunzip(Base64.decode(base64, Base64.DEFAULT));
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void exportFile(final String id, final String name, final String base64) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    createId = id;
                    createData = Base64.decode(base64, Base64.DEFAULT);
                    Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("application/octet-stream");
                    intent.putExtra(Intent.EXTRA_TITLE, name);
                    try {
                        startActivityForResult(intent, CREATE_FILE);
                    } catch (ActivityNotFoundException e) {
                        createId = null;
                        done(id, false, "");
                    }
                }
            });
        }

        @JavascriptInterface
        public void openUrl(final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    open(url);
                }
            });
        }

        // ---------- 2.1.5 : la radio ----------
        /** Une recherche dans l'annuaire des radios (la page n'a pas le droit d'aller sur le réseau). */
        @JavascriptInterface
        public void radioSearch(final String id, final String path) {
            final String agent = "Omni/" + version();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        done(id, true, Radios.search(path, agent));
                    } catch (IOException e) {
                        done(id, false, "");
                    } catch (RuntimeException e) {
                        done(id, false, "");
                    } catch (OutOfMemoryError e) {
                        done(id, false, "");
                    }
                }
            }).start();
        }

        /** Une radio tapée à la main : ce que son adresse répond (voir Radios.look). */
        @JavascriptInterface
        public void radioProbe(final String id, final String url) {
            final String agent = "Omni/" + version();
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        done(id, true, Radios.look(url, agent));
                    } catch (IOException e) {
                        done(id, false, "");
                    } catch (RuntimeException e) {
                        done(id, false, "");
                    } catch (OutOfMemoryError e) {
                        done(id, false, "");
                    }
                }
            }).start();
        }

        @JavascriptInterface
        public void radioPlay(String station, String name, String url) {
            if (!Radios.playable(url)) return;
            radioAsk(new Intent(MainActivity.this, RadioService.class).setAction(RadioService.PLAY)
                    .putExtra("id", station).putExtra("name", name).putExtra("url", url));
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    askNotices();
                }
            });
        }

        /** « pause », « resume » ou « stop ». */
        @JavascriptInterface
        public void radioDo(String what) {
            if (!RadioService.active()) return;
            String action = "pause".equals(what) ? RadioService.PAUSE : "resume".equals(what) ? RadioService.RESUME : "stop".equals(what) ? RadioService.STOP : null;
            if (action != null) radioAsk(new Intent(MainActivity.this, RadioService.class).setAction(action));
        }

        @JavascriptInterface
        public String radioState() {
            return RadioService.state();
        }

        /** L'application est-elle installée sur ce téléphone ? */
        @JavascriptInterface
        public boolean installed(String packageName) {
            return packageName != null && getPackageManager().getLaunchIntentForPackage(packageName) != null;
        }

        /** L'icône de l'application installée, en image pour la page ; vide si elle n'est pas là. */
        @JavascriptInterface
        public String appIcon(String packageName) {
            try {
                Drawable icon = getPackageManager().getApplicationIcon(packageName);
                Bitmap picture = Bitmap.createBitmap(144, 144, Bitmap.Config.ARGB_8888);
                icon.setBounds(0, 0, 144, 144);
                icon.draw(new Canvas(picture));
                ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                picture.compress(Bitmap.CompressFormat.PNG, 100, bytes);
                picture.recycle();
                return "data:image/png;base64," + Base64.encodeToString(bytes.toByteArray(), Base64.NO_WRAP);
            } catch (Exception e) {
                return "";
            }
        }

        /** Une jaquette pour les cartes de la roue : la page n'a pas le droit d'aller la chercher elle-même. */
        @JavascriptInterface
        public void image(final String id, final String url) {
            new Thread(new Runnable() {
                @Override
                public void run() {
                    try {
                        done(id, true, picture(url));
                    } catch (IOException e) {
                        done(id, false, "");
                    } catch (RuntimeException e) {
                        done(id, false, "");
                    } catch (OutOfMemoryError e) {
                        done(id, false, "");
                    }
                }
            }).start();
        }

        /** Ouvre une adresse dans un navigateur précis (Firefox ou Brave, pour le site sans publicité). */
        @JavascriptInterface
        public void openIn(final String packageName, final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    if (url == null || !url.startsWith("https://")) return;
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).setPackage(packageName));
                    } catch (ActivityNotFoundException e) {
                        open(url);
                    }
                }
            });
        }

        @JavascriptInterface
        public void copy(final String text) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    ClipboardManager board = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
                    board.setPrimaryClip(ClipData.newPlainText("Omni", text));
                }
            });
        }

        /** Les petits « clics » de la roue. */
        @JavascriptInterface
        public void vibrate(int milliseconds) {
            Vibrator motor = (Vibrator) getSystemService(VIBRATOR_SERVICE);
            if (motor != null && motor.hasVibrator()) motor.vibrate(Math.max(1, Math.min(400, milliseconds)));
        }

        // ---------- « Mes livres » (2.0.1) ----------
        @JavascriptInterface
        public void bookPick(final String request) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    pickId = request;
                    Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                    intent.addCategory(Intent.CATEGORY_OPENABLE);
                    intent.setType("*/*");   // beaucoup d'applications ne connaissent pas le type des CBZ et CBR
                    intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
                    try {
                        startActivityForResult(intent, PICK_BOOKS);
                    } catch (ActivityNotFoundException e) {
                        pickId = null;
                        done(request, false, "");
                    }
                }
            });
        }

        @JavascriptInterface
        public String bookIndex() {
            return BookFiles.index(MainActivity.this);
        }

        @JavascriptInterface
        public boolean bookIndexSave(String json) {
            return BookFiles.saveIndex(MainActivity.this, json);
        }

        @JavascriptInterface
        public double bookSize(String id) {
            return BookFiles.size(MainActivity.this, id);
        }

        @JavascriptInterface
        public String bookChunk(String id, double offset, double length) {
            return Base64.encodeToString(BookFiles.read(MainActivity.this, id, (long) offset, (long) length), Base64.NO_WRAP);
        }

        @JavascriptInterface
        public double bookPartSize(String id) {
            return BookFiles.partSize(MainActivity.this, id);
        }

        @JavascriptInterface
        public double bookAppend(String id, double at, String base64) {
            try {
                return BookFiles.append(MainActivity.this, id, (long) at, Base64.decode(base64, Base64.DEFAULT));
            } catch (IllegalArgumentException e) {
                return BookFiles.partSize(MainActivity.this, id);
            }
        }

        @JavascriptInterface
        public boolean bookFinish(String id) {
            return BookFiles.finish(MainActivity.this, id);
        }

        @JavascriptInterface
        public void bookDelete(String id) {
            BookFiles.delete(MainActivity.this, id);
        }

        @JavascriptInterface
        public void bookOpen(final String id) {
            if (!BookFiles.good(id)) return;
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    startActivity(new Intent(MainActivity.this, BookActivity.class).putExtra(BookActivity.BOOK, id));
                }
            });
        }

        // ---------- la page « Lecture » ----------
        private Reading.Done answer(final String id) {
            return new Reading.Done() {
                @Override
                public void done(boolean ok, String message) {
                    MainActivity.this.done(id, ok, message);
                }
            };
        }

        @JavascriptInterface
        public String readingData() {
            return reading.data();
        }

        @JavascriptInterface
        public void readingOpen(String id) {
            reading.open(id);
        }

        @JavascriptInterface
        public void readingOpenSite(String id) {
            reading.openSite(id);
        }

        @JavascriptInterface
        public void readingOpenHome(String id) {
            reading.openHome(id);
        }

        @JavascriptInterface
        public void readingAdd(String request, String title, String url) {
            reading.add(title, url, answer(request));
        }

        @JavascriptInterface
        public void readingSite(String request, String id, String url, String name) {
            reading.saveSite(id, url, name, answer(request));
        }

        @JavascriptInterface
        public void readingSiteRemove(String id) {
            reading.removeSite(id);
        }

        @JavascriptInterface
        public void readingStatus(String id, String status) {
            reading.status(id, status);
        }

        @JavascriptInterface
        public void readingRename(String id, String title) {
            reading.rename(id, title);
        }

        @JavascriptInterface
        public void readingRemove(String id) {
            reading.remove(id);
        }

        @JavascriptInterface
        public void readingSetup(String request, String user, String password, String phrase, boolean replace) {
            reading.setup(user, password, phrase, replace, answer(request));
        }

        @JavascriptInterface
        public void readingSyncNow(String request) {
            reading.syncNow(answer(request));
        }

        @JavascriptInterface
        public void readingSyncOff() {
            reading.disable();
        }

        @JavascriptInterface
        public void readingBackups(String request) {
            reading.backups(answer(request));
        }

        @JavascriptInterface
        public void readingRestore(int index) {
            reading.restore(index);
        }

        @JavascriptInterface
        public String readingSnapshot() {
            return reading.snapshot();
        }

        @JavascriptInterface
        public boolean readingReceive(String json) {
            return reading.receive(json);
        }

        @JavascriptInterface
        public boolean readingCode(String text) {
            return reading.code(text);
        }

        @JavascriptInterface
        public void openApp(final String packageName, final String url) {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    Intent launch = getPackageManager().getLaunchIntentForPackage(packageName);
                    if (launch != null) {
                        startActivity(launch);
                    } else {
                        open(url);
                    }
                }
            });
        }
    }
}
