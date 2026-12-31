// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import io.github.soryaluna.omnigaming.WebGone;
import org.json.JSONObject;

import java.io.IOException;
import java.io.InputStream;
import java.util.Scanner;

/**
 * Montre le QR code « continuer ailleurs ». Il ne contient que l'adresse de la page et la position, jamais de compte.
 * Il est dessiné par les mêmes fichiers que sur PC (qrcode.js et qr.js), dans une page sans accès à aucun site.
 */
public class CodeActivity extends Activity {
    private static final String EXTRA_CODE = "code";
    private static final String EXTRA_TITLE = "title";
    private static final String EXTRA_TEXT = "text";

    static void showPlace(Activity activity, Store store, JSONObject read) {
        String code = QrCodes.place(read, store.deviceName());
        if (code == null) {
            Toast.makeText(activity, "Cette adresse est trop longue pour un QR code", Toast.LENGTH_LONG).show();
            return;
        }
        String where = Places.where(read);
        activity.startActivity(new Intent(activity, CodeActivity.class)
                .putExtra(EXTRA_CODE, code)
                .putExtra(EXTRA_TITLE, read.optString("title"))
                .putExtra(EXTRA_TEXT, (where.length() > 0 ? where + ". " : "")
                        + "Sur l'autre appareil, dans Omni, touche « Synchroniser » puis vise ce code."));
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        String code = getIntent().getStringExtra(EXTRA_CODE);
        if (code == null) {
            finish();
            return;
        }
        WindowManager.LayoutParams light = getWindow().getAttributes();
        light.screenBrightness = 1f; // le code se lit plus facilement
        getWindow().setAttributes(light);

        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER_HORIZONTAL);
        int pad = Ui.dp(this, 20);
        box.setPadding(pad, pad, pad, pad);
        TextView head = Ui.text(this, getIntent().getStringExtra(EXTRA_TITLE), 20, Ui.TEXT);
        head.setGravity(Gravity.CENTER);
        box.addView(head, Ui.fullWidth(this, 0));

        int screen = Math.min(getResources().getConfiguration().screenWidthDp, getResources().getConfiguration().screenHeightDp);
        int side = Math.max(200, Math.min(420, screen - 40));
        WebView web = new WebView(this);
        web.setBackgroundColor(Ui.BG);
        web.setWebViewClient(new WebViewClient() {
            // Pas de @Override : méthode d'Android 8 (API 26), absente du SDK 23 utilisé pour compiler. Voir WebGone.
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                WebGone.reopen(CodeActivity.this);
                return true;
            }
        });
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        String text = JSONObject.quote(code).replace("<", "\\u003c");
        web.loadDataWithBaseURL(null, "<!doctype html><meta charset='utf-8'><meta name='viewport' content='width=device-width,initial-scale=1'>"
                + "<body style='margin:0;background:#0B0B14;display:flex;justify-content:center'><canvas id='c'></canvas>"
                + "<script>" + asset("qrcode.js") + "</script><script>" + asset("qr.js") + "</script>"
                + "<script>var c=document.getElementById('c'),r=window.devicePixelRatio||1;(window.Qr||Qr).draw(c," + text + "," + side + "*r);"
                + "c.style.width=(c.width/r)+'px';</script>", "text/html", "utf-8", null);
        LinearLayout.LayoutParams square = new LinearLayout.LayoutParams(Ui.dp(this, side), Ui.dp(this, side));
        square.topMargin = Ui.dp(this, 16);
        box.addView(web, square);

        TextView help = Ui.text(this, getIntent().getStringExtra(EXTRA_TEXT), 15, Ui.MUTED);
        help.setGravity(Gravity.CENTER);
        box.addView(help, Ui.fullWidth(this, 16));
        TextView close = Ui.chip(this, "Fermer", true);
        close.setOnClickListener(new View.OnClickListener() {
            @Override
            public void onClick(View v) {
                finish();
            }
        });
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT,
                LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = Ui.dp(this, 20);
        box.addView(close, p);

        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(Ui.BG);
        scroll.setFitsSystemWindows(true);
        scroll.setFillViewport(true);
        scroll.addView(box);
        setContentView(scroll);
    }

    private String asset(String name) {
        try (InputStream in = getAssets().open(name);
             Scanner s = new Scanner(in, "UTF-8")) {
            return s.useDelimiter("\\A").next();
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }
}
