// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.content.Context;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.text.TextUtils;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Petits éléments d'interface communs aux deux écrans. */
final class Ui {
    static final int BG = Color.parseColor("#0B0B14");
    static final int CARD = Color.parseColor("#14141F");
    static final int TEXT = Color.parseColor("#F1F0FA");
    static final int MUTED = Color.parseColor("#B3B1C9");
    static final int ACCENT = Color.parseColor("#A78BFA");

    private Ui() {
    }

    static int dp(Context c, int v) {
        return Math.round(v * c.getResources().getDisplayMetrics().density);
    }

    static TextView text(Context c, String s, int sp, int color) {
        TextView t = new TextView(c);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        return t;
    }

    static LinearLayout.LayoutParams fullWidth(Context c, int topMarginDp) {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        p.topMargin = dp(c, topMarginDp);
        return p;
    }

    static GradientDrawable rounded(Context c, int color, int radiusDp) {
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(color);
        bg.setCornerRadius(dp(c, radiusDp));
        return bg;
    }

    /** Bouton arrondi, mis en avant quand il est choisi. */
    static TextView chip(Context c, String label, boolean selected) {
        TextView t = text(c, label, 15, selected ? BG : TEXT);
        t.setGravity(Gravity.CENTER);
        t.setMinHeight(dp(c, 44));
        t.setPadding(dp(c, 16), 0, dp(c, 16), 0);
        t.setBackground(rounded(c, selected ? ACCENT : CARD, 22));
        t.setClickable(true);
        t.setFocusable(true);
        return t;
    }

    /** Carte : un titre puis des lignes de détail. */
    static View card(Context c, String title, String... details) {
        LinearLayout box = new LinearLayout(c);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(dp(c, 16), dp(c, 14), dp(c, 16), dp(c, 14));
        box.setBackground(rounded(c, CARD, 14));
        TextView first = text(c, title, 17, TEXT);
        first.setMaxLines(2);
        first.setEllipsize(TextUtils.TruncateAt.END);
        box.addView(first);
        for (String detail : details) {
            if (detail.length() == 0) continue;
            TextView line = text(c, detail, 13, MUTED);
            line.setSingleLine(true);
            line.setEllipsize(TextUtils.TruncateAt.END);
            box.addView(line);
        }
        box.setClickable(true);
        box.setFocusable(true);
        return box;
    }
}
