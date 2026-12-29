// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.res.Configuration;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Message;
import android.text.TextUtils;
import android.util.SparseArray;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.ViewConfiguration;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONException;
import org.json.JSONObject;

import io.github.soryaluna.omnigaming.WebGone;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.List;
import java.util.Scanner;

/** Navigateur de lecture : suit la position et la retrouve. */
public class ReaderActivity extends Activity implements LectureSync.Listener {
    static final String EXTRA_READ = "read";
    static final String EXTRA_URL = "url";
    private static final long TICK_MS = 700;
    private static final long[] PROBE_MS = {1000, 2000, 3000, 5000}; // tant que la connexion est coupée
    private static final int RETRIES = 3;       // essais d'affilée au plus, images ou page
    private static final long CALM_MS = 30000;  // après ce temps sans nouveauté, on recompte

    private Store store;
    private WebView web;
    private TextView title;
    private Button follow;
    private Button widthButton;
    private Button sendButton;        // QR code « continuer ailleurs »
    private int widthDp;              // largeur d'écran lors du dernier affichage
    private ProgressBar progress;
    private String script;
    private AdBlock ads;
    private Button adButton;
    // lus aussi hors du fil principal, par le filtre de publicités
    private volatile String pageUrl = "";
    private volatile boolean filtering = true;

    private String resumeId;          // suivi en cours de reprise, sinon null
    private String currentPage = "";  // adresse canonique affichée
    private boolean userScrolled;     // l'utilisatrice a fait défiler cette page
    private boolean touched;          // elle a touché la page depuis le dernier changement d'adresse
    private boolean firstLoadDone;
    private boolean warnedFailure;
    private String lastSeen = "";
    private int seen;
    private JSONObject lastResult;    // dernière position lue dans la page
    private String sheetUrl, sheetTitle, sheetCover; // dernière fiche de série vue et sa couverture

    // coupure internet (voir « probe »)
    private LinearLayout errorBox;
    private String failedUrl;         // la page n'a pas pu s'ouvrir : son adresse, sinon null
    private boolean lost;             // une image ou la page n'est pas arrivée
    private boolean offline;          // le site ne répond plus
    private boolean interrupted;      // la page affichée est peut-être incomplète
    private boolean probing, visible;
    private int retries, probes, reloads;
    private long retried;
    private boolean asked;            // « Où reprendre ? » déjà demandé pendant cette lecture

    private final Handler handler = new Handler();
    private boolean gone;      // le moteur de la page a été arrêté par Android : l'écran va se rouvrir
    private final Runnable ticker = new Runnable() {
        @Override
        public void run() {
            tick();
            handler.postDelayed(this, TICK_MS);
        }
    };

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        store = new Store(this);
        script = asset("position.js");
        ads = new AdBlock(asset("adblock.txt"));
        buildLayout();
        setupWebView();

        String url = null;
        String readId = getIntent().getStringExtra(EXTRA_READ);
        if (state != null && state.getString("url") != null) {
            url = state.getString("url");
        } else if (readId != null) {
            JSONObject read = store.byId(Store.READS, readId);
            if (read != null) {
                url = read.optString("url");
                resumeId = readId;
            }
        } else {
            url = getIntent().getStringExtra(EXTRA_URL);
        }
        if (url == null) {
            finish();
            return;
        }
        onPage(url);
        web.loadUrl(url);
    }

    /** La page affichée change : réglage de l'antipub propre à ce site. */
    private void onPage(String url) {
        if (url == null || Urls.host(url).length() == 0) return;
        pageUrl = url;
        filtering = store.option("ads:" + Urls.host(url), 0) == 0;
        adButton.setTextColor(filtering ? Ui.ACCENT : Ui.MUTED);
        adButton.setContentDescription(filtering ? "Antipub activé" : "Antipub coupé");
    }

    private String asset(String name) {
        try (InputStream in = getAssets().open(name);
             Scanner s = new Scanner(in, "UTF-8")) {
            return s.useDelimiter("\\A").next();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    private Button barButton(String label, View.OnClickListener action) {
        Button b = new Button(this, null, android.R.attr.borderlessButtonStyle);
        b.setText(label);
        b.setTextColor(Ui.ACCENT);
        b.setAllCaps(false);
        b.setTextSize(16);
        b.setMinWidth(Ui.dp(this, 44));
        b.setMinimumWidth(Ui.dp(this, 44));
        b.setOnClickListener(action);
        return b;
    }

    private void buildLayout() {
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(Ui.CARD);

        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        bar.addView(barButton("✕", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finish();
            }
        }));
        title = Ui.text(this, "", 14, Ui.TEXT);
        title.setSingleLine(true);
        title.setEllipsize(TextUtils.TruncateAt.END);
        bar.addView(title, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        bar.addView(barButton("↻", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                reload();
            }
        }));
        widthButton = barButton("⇔", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                store.setOption("fullWidth", 1 - store.option("fullWidth", 0));
                applyWidth(); // la page remarque le changement de largeur et garde sa place
            }
        });
        widthButton.setContentDescription("Largeur de lecture");
        bar.addView(widthButton);
        sendButton = barButton("▣", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                sendPlace();
            }
        });
        sendButton.setContentDescription("Continuer sur un autre appareil (QR code)");
        bar.addView(sendButton);
        adButton = barButton("Antipub", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                boolean on = !filtering;
                store.setOption("ads:" + Urls.host(pageUrl), on ? 0 : 1);
                onPage(pageUrl);
                Toast.makeText(ReaderActivity.this, on ? "Antipub activé sur ce site"
                        : "Antipub coupé sur ce site", Toast.LENGTH_SHORT).show();
                reload();
            }
        });
        adButton.setTextSize(14); // la barre est étroite sur téléphone
        bar.addView(adButton);
        follow = barButton("+ Suivre", new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                followClicked();
            }
        });
        bar.addView(follow);
        root.addView(bar);

        progress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        root.addView(progress, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, Ui.dp(this, 2)));

        web = new WebView(this);
        FrameLayout page = new FrameLayout(this);
        page.setBackgroundColor(Color.BLACK);
        page.addView(web, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER_HORIZONTAL));
        page.setOnTouchListener(marginScroll(ViewConfiguration.get(this).getScaledTouchSlop()));
        errorBox = errorScreen();
        page.addView(errorBox, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        root.addView(page, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);
        applyWidth();
    }

    private LinearLayout errorScreen() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setBackgroundColor(Ui.BG);
        box.setClickable(true); // la page cachée ne reçoit rien
        int pad = Ui.dp(this, 24);
        box.setPadding(pad, pad, pad, pad);
        TextView head = Ui.text(this, "La page ne s'ouvre pas", 20, Ui.TEXT);
        head.setGravity(Gravity.CENTER);
        box.addView(head);
        TextView detail = Ui.text(this, "", 15, Ui.MUTED);
        detail.setGravity(Gravity.CENTER);
        detail.setTag("detail");
        box.addView(detail, Ui.fullWidth(this, 12));
        TextView retry = Ui.chip(this, "Réessayer", true);
        retry.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                reload();
            }
        });
        box.addView(retry, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT));
        ((LinearLayout.LayoutParams) retry.getLayoutParams()).topMargin = Ui.dp(this, 20);
        box.setVisibility(View.GONE);
        return box;
    }

    private void showError(String url, String message, boolean network) {
        failedUrl = url;
        ((TextView) errorBox.findViewWithTag("detail")).setText((network
                ? "Pas de connexion ? Dès que le site répondra, la page s'ouvrira toute seule, "
                        + "à l'endroit enregistré."
                : "Vérifie la connexion, puis réessaie.")
                + "\n(" + Urls.host(url) + " : " + message + ")");
        errorBox.setVisibility(View.VISIBLE);
    }

    private void hideError() {
        failedUrl = null;
        errorBox.setVisibility(View.GONE);
    }

    private void reload() {
        userScrolled = false;
        touched = false;
        lastResult = null;
        if (failedUrl != null) {
            String url = failedUrl;
            hideError();
            web.loadUrl(url);
        } else web.reload();
    }

    /* ---------- connexion coupée ou instable ---------- */

    private final Runnable probe = new Runnable() {
        @Override
        public void run() {
            probe();
        }
    };

    private void scheduleProbe(long delay) {
        handler.removeCallbacks(probe);
        if (visible) handler.postDelayed(probe, delay);
    }

    /** Une image ou la page n'est pas arrivée : on regarde ce qu'il en est un peu plus tard. */
    private void suspect() {
        boolean waiting = lost || offline; // un essai est déjà prévu
        lost = true;
        interrupted = true; // par prudence, le marque-page ne recule plus
        if (!waiting && !probing) scheduleProbe(PROBE_MS[0]);
    }

    private static boolean reachable(String url) {
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL("https", new URL(url).getHost(), "/").openConnection();
            c.setRequestMethod("HEAD");
            c.setConnectTimeout(8000);
            c.setReadTimeout(8000);
            c.setUseCaches(false);
            c.getResponseCode(); // n'importe quelle réponse : le site est joignable
            return true;
        } catch (IOException e) {
            return false;
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private void probe() {
        if (probing || isFinishing()) return;
        probing = true;
        final String target = failedUrl != null ? failedUrl : pageUrl;
        new Thread() {
            @Override
            public void run() {
                final boolean online = reachable(target);
                handler.post(new Runnable() {
                    @Override
                    public void run() {
                        probing = false;
                        if (visible && !isDestroyed()) probed(online);
                    }
                });
            }
        }.start();
    }

    private void probed(boolean online) {
        if (!online) {
            if (!offline && failedUrl == null) {
                Toast.makeText(this, "Connexion perdue : ta place est gardée", Toast.LENGTH_LONG).show();
            }
            offline = true;
            probes++;
            scheduleProbe(PROBE_MS[Math.min(probes, PROBE_MS.length - 1)]);
            return;
        }
        boolean cut = offline;
        offline = false;
        probes = 0;
        if (failedUrl != null) { // la page elle-même n'avait pas pu s'ouvrir
            if (reloads < RETRIES) {
                reloads++;
                reload();
            }
        } else if (cut && lost) { // vraie coupure : on recharge, et la reprise ramène à la place
            Toast.makeText(this, "Connexion revenue : retour à ta page", Toast.LENGTH_SHORT).show();
            reload();
        } else retryImages(); // simple hoquet : on redemande seulement les images manquantes
    }

    /** Redemande sur place les images qui ne sont pas arrivées, sans recharger la page. */
    private void retryImages() {
        long now = System.currentTimeMillis();
        if (now - retried > CALM_MS) retries = 0; // connexion faible : les hoquets reviennent souvent
        if (!lost || retries >= RETRIES) {
            lost = false;
            return;
        }
        retries++;
        retried = now;
        lost = false;
        interrupted = false;
        web.evaluateJavascript("for (const img of document.images)"
                + " if (img.complete && !img.naturalWidth && img.getAttribute('src'))"
                + " img.setAttribute('src', img.getAttribute('src'));", null);
    }

    /* ---------- synchronisation ---------- */

    @Override
    public void syncStatus() {
    }

    /** Pendant la lecture, l'autre appareil se révèle plus avancé : on propose, une seule fois. */
    @Override
    public void syncChanged() {
        if (asked || userScrolled || isFinishing()) return;
        final JSONObject read = resumeId != null ? store.byId(Store.READS, resumeId)
                : store.findRead(web.getUrl() == null ? "" : web.getUrl());
        if (read == null || read.optJSONObject("other") == null) return;
        asked = true;
        Places.ask(this, store, read, new Places.Chosen() {
            @Override
            public void chosen(boolean other) {
                JSONObject latest = store.byId(Store.READS, read.optString("id"));
                if (!other || latest == null) return;
                resumeId = latest.optString("id");
                userScrolled = false;
                lastResult = null;
                hideError();
                web.loadUrl(latest.optString("url"));
            }
        });
    }

    /** Sur tablette en largeur : colonne de lecture centrée, ou pleine largeur au choix. */
    private void applyWidth() {
        Configuration c = getResources().getConfiguration();
        widthDp = c.screenWidthDp;
        boolean possible = Library.canNarrowReader(c.smallestScreenWidthDp, c.screenWidthDp);
        widthButton.setVisibility(possible ? View.VISIBLE : View.GONE);
        // sur un téléphone tenu droit, la barre est pleine : le menu « ✓ Suivi » suffit
        sendButton.setVisibility(c.screenWidthDp >= 480 ? View.VISIBLE : View.GONE);
        // très petit écran ou écran partagé : des boutons plus serrés, le titre laisse sa place
        boolean tight = c.screenWidthDp < 340;
        title.setVisibility(tight ? View.INVISIBLE : View.VISIBLE);
        LinearLayout bar = (LinearLayout) follow.getParent();
        for (int i = 0; i < bar.getChildCount(); i++) {
            View child = bar.getChildAt(i);
            if (!(child instanceof Button)) continue;
            Button b = (Button) child;
            boolean words = b == adButton || b == follow;
            b.setTextSize(words ? (tight ? 12 : b == adButton ? 14 : 16) : 16);
            b.setMinWidth(Ui.dp(this, tight ? 36 : 44));
            b.setMinimumWidth(Ui.dp(this, tight ? 36 : 44));
            b.setPadding(Ui.dp(this, tight ? 4 : 10), 0, Ui.dp(this, tight ? 4 : 10), 0);
        }
        ViewGroup.LayoutParams p = web.getLayoutParams();
        p.width = possible && store.option("fullWidth", 0) == 0
                ? Ui.dp(this, 800) : ViewGroup.LayoutParams.MATCH_PARENT;
        web.setLayoutParams(p);
    }

    /** Rotation ou écran partagé : l'écran est réorganisé sans recharger la page. */
    @Override
    public void onConfigurationChanged(Configuration config) {
        super.onConfigurationChanged(config);
        if (config.screenWidthDp != widthDp) applyWidth();
    }

    /**
     * Sur tablette en largeur, la colonne de lecture laisse deux bandes noires : un glissement du
     * doigt y est transmis à la page. Un simple appui n'est pas transmis, pour ne rien ouvrir.
     */
    private View.OnTouchListener marginScroll(final int slop) {
        return new View.OnTouchListener() {
            // point de départ de chaque doigt : un pouce posé ne doit pas bloquer l'autre
            private final SparseArray<float[]> starts = new SparseArray<float[]>();
            private int finger = -1;  // le doigt qui fait défiler
            private long downTime;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                int action = e.getActionMasked();
                int index = e.getActionIndex();
                if (action == MotionEvent.ACTION_DOWN) {
                    starts.clear();
                    finger = -1;
                }
                if (action == MotionEvent.ACTION_DOWN || action == MotionEvent.ACTION_POINTER_DOWN) {
                    starts.put(e.getPointerId(index), new float[]{e.getX(index), e.getY(index)});
                } else if (action == MotionEvent.ACTION_MOVE) {
                    for (int i = 0; finger < 0 && i < e.getPointerCount(); i++) {
                        float[] start = starts.get(e.getPointerId(i));
                        if (start == null) continue;
                        float dy = Math.abs(e.getY(i) - start[1]);
                        if (dy > slop && dy > Math.abs(e.getX(i) - start[0])) {
                            finger = e.getPointerId(i);
                            downTime = e.getEventTime();
                            forward(MotionEvent.ACTION_DOWN, start[1], downTime);
                        }
                    }
                    int i = finger < 0 ? -1 : e.findPointerIndex(finger);
                    if (i >= 0) forward(MotionEvent.ACTION_MOVE, e.getY(i), e.getEventTime());
                } else if (finger >= 0 && action == MotionEvent.ACTION_CANCEL) {
                    forward(MotionEvent.ACTION_CANCEL, e.getY(), e.getEventTime());
                    finger = -1;
                } else if (finger >= 0 && e.getPointerId(index) == finger) { // ce doigt se lève
                    forward(MotionEvent.ACTION_UP, e.getY(index), e.getEventTime());
                    finger = -1;
                    starts.clear();
                }
                return true;
            }

            private void forward(int action, float y, long time) {
                // ramené au milieu de la page, à la même hauteur
                MotionEvent copy = MotionEvent.obtain(downTime, time, action, web.getWidth() / 2f, y, 0);
                web.dispatchTouchEvent(copy);
                copy.recycle();
            }
        };
    }

    @SuppressLint({"SetJavaScriptEnabled", "ClickableViewAccessibility"})
    private void setupWebView() {
        web.setBackgroundColor(Color.BLACK);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setUseWideViewPort(true);
        s.setLoadWithOverviewMode(true);
        s.setBuiltInZoomControls(true);
        s.setDisplayZoomControls(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setSupportMultipleWindows(true); // pour pouvoir refuser les fenêtres publicitaires

        web.setWebViewClient(new WebViewClient() {
            // Pas de @Override : méthode d'Android 8 (API 26), absente du SDK 23 utilisé pour compiler. Voir WebGone.
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                gone = true;
                WebGone.reopen(ReaderActivity.this);
                return true;
            }

            // Pas de @Override : cette variante date d'Android 7 (API 24), absente du SDK 23
            // utilisé pour compiler. Elle est bien appelée sur le téléphone.
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                String url = request.getUrl().toString();
                String scheme = request.getUrl().getScheme();
                // liens qui ouvrent d'autres applications (boutique, intent://…) : bloqués
                boolean webLink = "http".equals(scheme) || "https".equals(scheme);
                if (!request.isForMainFrame()) { // cadres intégrés à la page
                    return !webLink && !"about".equals(scheme) && !"data".equals(scheme)
                            && !"blob".equals(scheme);
                }
                if (!webLink) return true;
                if (!firstLoadDone) return false;
                if (Urls.sameSite(url, view.getUrl())) return false;
                if (filtering && ads.blocks(url, view.getUrl())) {
                    Toast.makeText(ReaderActivity.this, "Publicité bloquée", Toast.LENGTH_SHORT).show();
                    return true;
                }
                askLeave(url);
                return true;
            }

            /** Antipub : les requêtes vers les serveurs de publicité reçoivent une réponse vide. */
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                if (request.isForMainFrame() || !filtering
                        || !ads.blocks(request.getUrl().toString(), pageUrl)) return null;
                return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
            }

            @Override
            public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                if (failedUrl != null && !failedUrl.equals(url)) hideError();
                // nouvelle page : les images manquantes de l'ancienne ne comptent plus
                if (failedUrl == null) {
                    lost = false;
                    retries = 0;
                    interrupted = offline;
                }
                onPage(url);
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                String description = String.valueOf(error.getDescription());
                if (description.endsWith("ERR_ABORTED")) return; // chargement interrompu exprès
                boolean network = Network.isLost(description);
                if (request.isForMainFrame()) {
                    showError(request.getUrl().toString(), description, network);
                }
                if (network) suspect(); // la page ou l'image reviendra quand le site répondra
            }

            @Override
            public void doUpdateVisitedHistory(WebView view, String url, boolean isReload) {
                onPage(url);
                String now = Urls.canonical(url);
                if (!now.equals(currentPage)) {
                    // partie ailleurs d'un appui : la reprise est abandonnée (une redirection la garde)
                    if (touched) resumeId = null;
                    touched = false;
                    currentPage = now;
                    userScrolled = false;
                    warnedFailure = false;
                    lastResult = null;
                }
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                if (failedUrl != null) return;
                firstLoadDone = true;
                reloads = 0;
                tick();
            }
        });

        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int value) {
                progress.setProgress(value);
                progress.setVisibility(value < 100 ? View.VISIBLE : View.INVISIBLE);
            }

            @Override
            public boolean onCreateWindow(WebView view, boolean dialog, boolean gesture, Message result) {
                // Lien « nouvel onglet » du même site : on l'ouvre ici. Tout le reste est refusé.
                WebView.HitTestResult hit = view.getHitTestResult();
                String target = hit == null ? null : hit.getExtra();
                if (gesture && target != null && hit.getType() == WebView.HitTestResult.SRC_ANCHOR_TYPE
                        && Urls.sameSite(target, view.getUrl())) {
                    view.loadUrl(target);
                }
                return false;
            }
        });

        final int slop = ViewConfiguration.get(this).getScaledTouchSlop();
        web.setOnTouchListener(new View.OnTouchListener() {
            private float startY;

            @Override
            public boolean onTouch(View v, MotionEvent e) {
                if (e.getActionMasked() == MotionEvent.ACTION_DOWN) {
                    startY = e.getY();
                    touched = true;
                    // la reprise est terminée et la lectrice touche la page : elle a la main
                    if (lastResult != null && !"running".equals(lastResult.optString("state"))) {
                        resumeId = null;
                    }
                } else if (e.getActionMasked() == MotionEvent.ACTION_MOVE
                        && Math.abs(e.getY() - startY) > slop && !userScrolled) {
                    // un vrai défilement (pas un simple appui sur une publicité)
                    userScrolled = true;
                    resumeId = null;
                    web.evaluateJavascript("window.__mp && window.__mp.cancel()", null);
                }
                return false;
            }
        });
    }

    private void askLeave(final String url) {
        if (isFinishing()) return;
        new AlertDialog.Builder(this)
                .setTitle("Quitter ce site ?")
                .setMessage("La page veut ouvrir " + Uri.parse(url).getHost()
                        + ". Si tu ne l'as pas demandé, c'est sûrement une publicité.")
                .setNegativeButton("Rester", null)
                .setPositiveButton("Ouvrir", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        hideError();
                        web.loadUrl(url);
                    }
                })
                .show();
    }

    /** Lit la position dans la page et, au chargement, demande à la retrouver. */
    private void tick() {
        if (gone) return;
        final String url = web.getUrl();
        if (failedUrl != null || url == null || Urls.canonical(url).length() == 0) return;

        JSONObject saved = null;
        if (!userScrolled) {
            JSONObject read = null;
            if (resumeId != null) {
                JSONObject r = store.byId(Store.READS, resumeId);
                if (r != null && Urls.samePath(r.optString("url"), url)) read = r;
            }
            if (read == null) {
                JSONObject r = store.findRead(url);
                if (r != null && Urls.canonical(r.optString("url")).equals(Urls.canonical(url))) read = r;
            }
            if (read != null) saved = read.optJSONObject("pos");
        }
        // « __mp » est absent sur une page de vérification anti-robot, qu'on laisse intacte
        String call = ";window.__mp && window.__mp.step(" + (saved == null ? "null" : saved.toString())
                + "," + JSONObject.quote(url) + ")";
        web.evaluateJavascript(script + call, new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String value) {
                onPosition(value);
            }
        });
    }

    private void onPosition(String value) {
        if (value == null || value.equals("null")) return;
        try {
            JSONObject result = new JSONObject(value);
            String url = result.getString("url");
            String canonical = Urls.canonical(url);
            if (canonical.length() == 0 || !canonical.equals(Urls.canonical(web.getUrl()))) return;
            lastResult = result;
            title.setText(result.optString("title"));

            // on attend de voir deux fois la même adresse avant d'enregistrer
            seen = canonical.equals(lastSeen) ? seen + 1 : 1;
            lastSeen = canonical;

            String state = result.optString("state");
            if (state.equals("failed") && !warnedFailure) {
                warnedFailure = true;
                Toast.makeText(this, "Position exacte introuvable sur cette page", Toast.LENGTH_LONG).show();
            }
            noteCover(result, url);
            record(result, url, canonical);
            if (state.equals("done") && seen >= 2) resumeId = null;
        } catch (JSONException e) {
            // réponse inattendue de la page : on réessaiera au prochain passage
        }
    }

    /** La couverture proposée par la page : prise sur la fiche d'une série, jamais sur un chapitre. */
    private void noteCover(JSONObject result, String url) throws JSONException {
        String first = result.optString("first");
        if (first.length() > 0 && seen >= 2) notePage(url, first);
        String cover = result.optString("cover");
        if (cover.length() == 0 || seen < 2 || result.optBoolean("reader") || Urls.analyze(url).chapter) return;
        sheetUrl = url;
        sheetTitle = result.optString("title");
        sheetCover = cover;
        JSONObject read = store.findRead(url);
        if (read != null && read.optString("cover").length() == 0 && usable(cover, read)) {
            read.put("cover", cover);
            store.put(Store.READS, read);
            Covers.get(this).load(cover, url, null); // gardée tout de suite, pour le train
        }
    }

    /** Sans affiche de série : la première page du chapitre lu sert de pochette, gardée sur l'appareil. */
    private void notePage(String url, String image) {
        JSONObject read = store.findRead(url);
        if (read == null || read.optString("cover").length() > 0 || !usable(image, read)) return;
        String key = "page:" + read.optString("id");
        String before = store.text(key);
        if (before.equals(image)) return;
        // la même image en tête d'une autre série : page d'annonce du site, pas une couverture
        for (JSONObject other : store.all(Store.READS)) {
            if (!other.optString("id").equals(read.optString("id"))
                    && image.equals(store.text("page:" + other.optString("id")))) return;
        }
        store.setText(key, image);
        Covers.get(this).drop(before);
        Covers.get(this).load(image, url, null);
    }

    /** Ni un logo, ni l'image que le site met partout. */
    private boolean usable(String cover, JSONObject read) {
        if (Library.genericCover(cover)) return false;
        for (JSONObject other : store.all(Store.READS)) {
            if (cover.equals(other.optString("cover")) && !other.optString("id").equals(read.optString("id"))) {
                return false;
            }
        }
        return true;
    }

    /** La fiche vue juste avant donne sa couverture à la série qu'on lit. */
    private void adopt(JSONObject read, String url) throws JSONException {
        if (read.optString("cover").length() > 0 || sheetCover == null || !Urls.sameSite(sheetUrl, url)) return;
        String name = Library.plain(read.optString("title"));
        if (!Urls.isSeriesPage(sheetUrl, url)
                && !(name.length() >= 4 && Library.plain(sheetTitle).contains(name))) return;
        if (!usable(sheetCover, read)) return;
        read.put("cover", sheetCover);
        Covers.get(this).load(sheetCover, sheetUrl, null);
    }

    /** Une série « à lire » dont on ouvre un chapitre passe « en cours ». */
    private static void begin(JSONObject read, JSONObject result) {
        if ("todo".equals(read.optString("status"))
                && (Urls.analyze(result.optString("url")).chapter || result.optBoolean("reader"))) {
            Store.mark(read, "reading");
        }
    }

    /** Met à jour le marque-page de la série, s'il y a lieu. */
    private void record(JSONObject result, String url, String canonical) throws JSONException {
        JSONObject read = store.findRead(url);
        boolean moved = false; // le site a changé de domaine pendant la reprise
        if (read == null && resumeId != null) {
            JSONObject r = store.byId(Store.READS, resumeId);
            if (r != null && Urls.samePath(r.optString("url"), url)) {
                read = r;
                moved = true;
            }
        }
        boolean turned = result.optBoolean("turned"); // page tournée dans un lecteur page par page
        if (turned) resumeId = null;
        follow.setText(read == null ? "+ Suivre" : "✓ Suivi");
        if (read == null) {
            autoFollow(result, url);
            return;
        }
        if (seen < 2) return;

        if (moved) {
            read.put("url", url); // nouvelle adresse, même position
            store.put(Store.READS, read);
            return;
        }
        // « à lire » : parcourir sa fiche n'est pas encore la lire
        if ("todo".equals(read.optString("status")) && !result.optBoolean("reader")
                && !Urls.analyze(url).chapter) return;
        boolean samePage = canonical.equals(Urls.canonical(read.optString("url")));
        if (!samePage) {
            String followed = read.optString("url");
            // le marque-page ne recule jamais sur la fiche de la série
            if (Urls.isSeriesPage(url, followed)
                    || canonical.equals(Urls.canonical(read.optString("series")))) return;
            // page rattachée par une règle apprise : elle doit contenir des pages à lire
            if (!Urls.analyze(url).chapter && !result.getJSONObject("pos").has("page")) return;
            // nouveau chapitre ; mais jamais tant qu'une reprise n'a pas abouti
            if (resumeId == null) {
                if (Urls.isSeriesPage(followed, url)) read.put("series", followed);
                begin(read, result);
                adopt(read, url);
                save(read, result);
            }
        } else if ((userScrolled || turned)
                && !String.valueOf(read.opt("pos")).equals(String.valueOf(result.opt("pos")))
                // pendant une coupure ou un chargement inachevé, le marque-page ne recule jamais
                && !((interrupted || result.optBoolean("busy"))
                        && Network.behind(result.optJSONObject("pos"), read.optJSONObject("pos")))) {
            begin(read, result);
            adopt(read, url);
            save(read, result);
        }
    }

    /** Première lecture d'une série : le marque-page est créé sans rien demander. */
    private void autoFollow(JSONObject result, String url) throws JSONException {
        JSONObject pos = result.getJSONObject("pos");
        Urls.Info page = Urls.analyze(url);
        if (resumeId != null || store.option("skip:" + page.key, 0) == 1
                || !Library.shouldFollow(page.chapter, Urls.explicitChapter(url),
                        result.optBoolean("reader"), pos.has("page"),
                        userScrolled || result.optBoolean("turned"), seen)) return;
        String name = Urls.seriesName(result.optString("title"), url);
        JSONObject read = null;
        for (JSONObject r : store.all(Store.READS)) { // notée « à lire » sous ce nom : c'est elle
            if ("todo".equals(r.optString("status")) && Library.plain(r.optString("title")).equals(Library.plain(name))
                    && (r.optString("url").length() == 0 || Urls.sameSite(r.optString("url"), url))) {
                read = r;
                break;
            }
        }
        if (read == null) {
            read = new JSONObject();
            read.put("title", name);
            read.put("added", System.currentTimeMillis());
        }
        begin(read, result);
        adopt(read, url);
        save(read, result);
        follow.setText("✓ Suivi");
        Toast.makeText(this, "Lecture enregistrée : " + read.optString("title"), Toast.LENGTH_SHORT).show();
    }

    private void save(JSONObject read, JSONObject result) throws JSONException {
        read.put("url", Urls.clean(result.getString("url")));
        read.put("page", result.optString("title"));
        read.put("pos", result.getJSONObject("pos"));
        store.moved(read);
        store.put(Store.READS, read);
    }

    private void followClicked() {
        final JSONObject result = lastResult;
        if (result == null) {
            Toast.makeText(this, "La page n'est pas encore prête", Toast.LENGTH_SHORT).show();
            return;
        }
        JSONObject known = store.findRead(result.optString("url"));
        if (known != null) {
            manage(known, result);
            return;
        }
        final EditText name = new EditText(this);
        name.setSingleLine(true);
        name.setText(result.optString("title"));
        name.setSelectAllOnFocus(true);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(Ui.dp(this, 20), Ui.dp(this, 8), Ui.dp(this, 20), 0);
        box.addView(name, Ui.fullWidth(this, 0));
        final boolean chapter = Urls.analyze(result.optString("url")).chapter;
        final CheckBox later = new CheckBox(this);
        later.setText("À lire : pas encore commencée");
        later.setChecked(!chapter && !result.optBoolean("reader")); // sur la fiche d'une série
        box.addView(later, Ui.fullWidth(this, 8));
        AlertDialog.Builder dialog = new AlertDialog.Builder(this)
                .setTitle("Nom de la série")
                .setView(box)
                .setNegativeButton("Annuler", null)
                .setPositiveButton("Suivre", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        String s = name.getText().toString().trim();
                        JSONObject read = new JSONObject();
                        store.setOption("skip:" + Urls.analyze(result.optString("url")).key, 0);
                        try {
                            read.put("title", s.length() > 0 ? s : Urls.host(result.getString("url")));
                            read.put("added", System.currentTimeMillis());
                            follow(read, result, later.isChecked());
                        } catch (JSONException e) {
                            throw new IllegalStateException(e);
                        }
                        follow.setText("✓ Suivi");
                        if (later.isChecked()) {
                            Toast.makeText(ReaderActivity.this, "Ajoutée à « À lire »", Toast.LENGTH_SHORT).show();
                        } else if (!chapter) {
                            Toast.makeText(ReaderActivity.this, "Fiche d'une série ? Ouvre un chapitre "
                                    + "et vérifie « ✓ Suivi »", Toast.LENGTH_LONG).show();
                        }
                    }
                });
        // secours quand la série n'a pas été reconnue automatiquement
        if (!store.all(Store.READS).isEmpty()) {
            dialog.setNeutralButton("Série déjà suivie…", new DialogInterface.OnClickListener() {
                @Override
                public void onClick(DialogInterface d, int which) {
                    chooseExisting(result, null);
                }
            });
        }
        dialog.show();
    }

    /** Suit la page affichée, comme lecture en cours ou « à lire ». */
    private void follow(JSONObject read, JSONObject result, boolean later) throws JSONException {
        String url = result.getString("url");
        boolean chapter = Urls.analyze(url).chapter;
        if (later) {
            read.put("status", "todo");
            read.put("statusAt", read.getLong("added"));
        }
        String cover = result.optString("cover");
        if (cover.length() > 0 && !chapter && !result.optBoolean("reader") && usable(cover, read)) {
            read.put("cover", cover);
            Covers.get(this).load(cover, url, null);
        } else adopt(read, url);
        if (later && !chapter) { // une fiche : rien à reprendre, seulement à retrouver
            read.put("url", Urls.clean(url));
            read.put("series", Urls.clean(url));
            read.put("page", result.optString("title"));
            read.put("updated", 0);
            store.put(Store.READS, read);
        } else save(read, result);
    }

    /** Appui sur « ✓ Suivi » : statut, renommer, rattacher à une autre série ou arrêter le suivi. */
    private void manage(final JSONObject read, final JSONObject result) {
        // rattacher n'a de sens que depuis la page où se trouve ce marque-page
        boolean here = Urls.canonical(read.optString("url")).equals(Urls.canonical(result.optString("url")));
        final boolean movable = here && store.all(Store.READS).size() > 1;
        final String send = "Continuer sur un autre appareil (QR code)";
        final String status = "Statut : " + Library.STATUS_LABELS[Library.statusOf(read.optString("status"))] + "…";
        final String[] actions = movable
                ? new String[]{status, send, "Renommer", "Ne plus suivre", "C'est la suite d'une autre série…"}
                : new String[]{status, send, "Renommer", "Ne plus suivre"};
        new AlertDialog.Builder(this)
                .setTitle(read.optString("title"))
                .setItems(actions, new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        if (which == 0) chooseStatus(read.optString("id"));
                        else if (which == 1) sendPlace();
                        else if (which == 2) rename(read.optString("id"));
                        else if (which == 4) chooseExisting(result, read.optString("id"));
                        else {
                            store.remove(Store.READS, read.optString("id"));
                            // ne pas le recréer tout seul au prochain chapitre
                            store.setOption("skip:" + Urls.analyze(read.optString("url")).key, 1);
                            resumeId = null;
                            follow.setText("+ Suivre");
                        }
                    }
                })
                .show();
    }

    private void chooseStatus(final String id) {
        JSONObject read = store.byId(Store.READS, id);
        if (read == null) return;
        new AlertDialog.Builder(this)
                .setTitle("Statut")
                .setSingleChoiceItems(Library.STATUS_LABELS, Library.statusOf(read.optString("status")),
                        new DialogInterface.OnClickListener() {
                            @Override
                            public void onClick(DialogInterface d, int which) {
                                store.setStatus(id, Library.STATUSES[which]);
                                d.dismiss();
                            }
                        })
                .show();
    }

    /** QR code de la lecture en cours : le marque-page de la série, sinon la page affichée. */
    private void sendPlace() {
        String url = web.getUrl() == null ? "" : web.getUrl();
        JSONObject read = store.findRead(url);
        JSONObject result = lastResult;
        if (read == null && result != null && result.optJSONObject("pos") != null) {
            try {
                read = new JSONObject();
                read.put("title", Urls.seriesName(result.optString("title"), result.getString("url")));
                read.put("url", Urls.clean(result.getString("url")));
                read.put("page", result.optString("title"));
                read.put("pos", result.getJSONObject("pos"));
            } catch (JSONException e) {
                throw new IllegalStateException(e);
            }
        }
        if (read == null) {
            Toast.makeText(this, "La page n'est pas encore prête", Toast.LENGTH_SHORT).show();
            return;
        }
        CodeActivity.showPlace(this, store, read);
    }

    private void rename(final String id) {
        JSONObject read = store.byId(Store.READS, id);
        if (read == null) return;
        final EditText name = new EditText(this);
        name.setSingleLine(true);
        name.setText(read.optString("title"));
        LinearLayout box = new LinearLayout(this);
        box.setPadding(Ui.dp(this, 20), Ui.dp(this, 8), Ui.dp(this, 20), 0);
        box.addView(name, Ui.fullWidth(this, 0));
        new AlertDialog.Builder(this)
                .setTitle("Renommer")
                .setView(box)
                .setNegativeButton("Annuler", null)
                .setPositiveButton("Enregistrer", new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        store.rename(id, name.getText().toString().trim()); // la position a pu avancer
                    }
                })
                .show();
    }

    /** Déplace ici le marque-page d'une série choisie ; « doublon » est alors supprimé. */
    private void chooseExisting(final JSONObject result, final String duplicate) {
        final List<JSONObject> reads = store.all(Store.READS);
        for (int i = reads.size() - 1; i >= 0; i--) {
            if (reads.get(i).optString("id").equals(duplicate)) reads.remove(i);
        }
        String[] names = new String[reads.size()];
        for (int i = 0; i < names.length; i++) names[i] = reads.get(i).optString("title");
        new AlertDialog.Builder(this)
                .setTitle("Déplacer quel marque-page ici ?")
                .setItems(names, new DialogInterface.OnClickListener() {
                    @Override
                    public void onClick(DialogInterface d, int which) {
                        try {
                            JSONObject read = reads.get(which);
                            // on apprend de ce choix pour les prochains chapitres de ce site
                            String rule = Urls.learn(read.optString("url"), result.optString("url"));
                            if (rule.length() > 0) read.put("rule", rule);
                            if (duplicate != null) store.remove(Store.READS, duplicate, true);
                            begin(read, result);
                            save(read, result);
                            Toast.makeText(ReaderActivity.this, rule.length() > 0
                                    ? "C'est noté : les prochains chapitres devraient être reconnus"
                                    : "Marque-page déplacé. Au prochain chapitre, vérifie qu'il a suivi",
                                    Toast.LENGTH_LONG).show();
                        } catch (JSONException e) {
                            throw new IllegalStateException(e);
                        }
                        follow.setText("✓ Suivi");
                    }
                })
                .show();
    }

    @Override
    protected void onStart() {
        super.onStart();
        LectureSync.get(this).listen(this);
        LectureSync.get(this).screenStarted();
    }

    @Override
    protected void onStop() {
        LectureSync.get(this).forget(this);
        LectureSync.get(this).backup(true); // au plus une sauvegarde de lecture par heure
        LectureSync.get(this).request(0);
        LectureSync.get(this).screenStopped();
        super.onStop();
    }

    @Override
    protected void onResume() {
        super.onResume();
        visible = true;
        if (!gone) web.onResume();
        handler.postDelayed(ticker, TICK_MS);
        if (lost || offline || failedUrl != null) scheduleProbe(PROBE_MS[0]);
    }

    @Override
    protected void onPause() {
        tick();
        visible = false;
        handler.removeCallbacks(probe);
        handler.removeCallbacks(ticker);
        if (!gone) web.onPause();
        CookieManager.getInstance().flush();
        super.onPause();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("url", failedUrl != null ? failedUrl : gone ? pageUrl : web.getUrl());
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(probe);
        handler.removeCallbacks(ticker);
        if (web != null) {
            ((ViewGroup) web.getParent()).removeView(web);
            web.destroy();
        }
        super.onDestroy();
    }

    @Override
    public void onBackPressed() {
        if (!gone && web.canGoBack()) {
            resumeId = null;
            hideError();
            web.goBack();
        } else finish();
    }
}
