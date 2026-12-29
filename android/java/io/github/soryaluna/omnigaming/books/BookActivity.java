package io.github.soryaluna.omnigaming.books;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.io.IOException;

/** 2.0.1 : lire un livre du téléphone. La page est le même lecteur que sur PC ; elle ne voit que ses fichiers et ce livre. */
public class BookActivity extends Activity {
    public static final String BOOK = "livre";
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START = "https://" + HOST + "/assets/lecture/books/reader.html";

    private WebView web;
    private String id;
    private boolean gone;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        id = getIntent().getStringExtra(BOOK);
        if (!BookFiles.good(id) || BookFiles.size(this, id) < 0) {
            finish();
            return;
        }
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);   // l'écran reste allumé pendant la lecture
        web = new WebView(this);
        web.setBackgroundColor(0xFF0B0B14);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setSupportZoom(false);
        web.addJavascriptInterface(new Bridge(), "OmniBookNative");
        web.setWebViewClient(new WebViewClient() {
            // Pas de @Override : méthode d'Android 8 (API 26), absente du SDK 23 utilisé pour compiler.
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                gone = true;
                finish();
                return true;
            }

            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return answer(request.getUrl());
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                return true;   // un livre ne fait sortir nulle part
            }
        });
        setContentView(web);
        web.setFocusable(true);
        web.requestFocus(View.FOCUS_DOWN);
        web.loadUrl(START);
    }

    /** Les fichiers du lecteur et les octets du livre ; tout le reste est vide (aucun réseau). */
    private WebResourceResponse answer(Uri uri) {
        String scheme = uri.getScheme();
        if ("blob".equals(scheme) || "data".equals(scheme)) return null;
        String path = uri.getPath();
        if (HOST.equals(uri.getHost()) && path != null && !path.contains("..")) {
            if (path.equals("/livre/data")) {
                return new WebResourceResponse("application/octet-stream", null,
                        new ByteArrayInputStream(BookFiles.read(this, id, number(uri, "o"), number(uri, "n"))));
            }
            if (path.startsWith("/assets/lecture/books/") || path.equals("/assets/shared/i18n.js") || path.equals("/assets/shared/lang-en.js")) {
                String name = path.substring("/assets/".length());
                try {
                    return new WebResourceResponse(type(name), "utf-8", getAssets().open(name));
                } catch (IOException e) {
                    // fichier absent : réponse vide
                }
            }
        }
        return new WebResourceResponse("text/plain", "utf-8", new ByteArrayInputStream(new byte[0]));
    }

    private static long number(Uri uri, String name) {
        try {
            return Long.parseLong(uri.getQueryParameter(name));
        } catch (RuntimeException e) {
            return -1;
        }
    }

    private static String type(String name) {
        if (name.endsWith(".html")) return "text/html";
        if (name.endsWith(".js") || name.endsWith(".mjs")) return "text/javascript";
        if (name.endsWith(".css")) return "text/css";
        if (name.endsWith(".wasm")) return "application/wasm";
        if (name.endsWith(".woff2")) return "font/woff2";
        return "application/octet-stream";
    }

    // Le bouton retour : ferme d'abord les marque-pages, puis le livre (la place est gardée par la page avant de fermer).
    @Override
    public void onBackPressed() {
        if (web == null || gone) {
            finish();
            return;
        }
        web.evaluateJavascript("window.omniBookKey ? (window.omniBookKey('back'), true) : false", new ValueCallback<String>() {
            @Override
            public void onReceiveValue(String handled) {
                if (!"true".equals(handled)) finish();
            }
        });
    }

    @Override
    protected void onPause() {
        if (web != null && !gone) web.evaluateJavascript("window.omniBookSave && window.omniBookSave()", null);
        super.onPause();
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }

    /** Ce que le lecteur peut demander (liste fermée). */
    public final class Bridge {
        @JavascriptInterface
        public String id() {
            return id;
        }

        @JavascriptInterface
        public String index() {
            return BookFiles.index(BookActivity.this);
        }

        @JavascriptInterface
        public void saveIndex(String json) {
            BookFiles.saveIndex(BookActivity.this, json);
        }

        @JavascriptInterface
        public String lang() {
            return "fr";
        }

        @JavascriptInterface
        public void close() {
            runOnUiThread(new Runnable() {
                @Override
                public void run() {
                    finish();
                }
            });
        }
    }
}
