// SPDX-License-Identifier: GPL-3.0-or-later
package io.github.soryaluna.omnigaming.lecture;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.format.DateUtils;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.ScrollView;

import org.json.JSONObject;

/** « Où reprendre ? » : ici, ou là où la lecture en est sur un autre appareil. */
final class Places {
    interface Chosen {
        void chosen(boolean other);
    }

    private Places() {
    }

    /** « Page 7 » ou « Image 12 » selon le type de lecteur ; vide si la position est inconnue. */
    static String where(JSONObject read) {
        JSONObject pos = read.optJSONObject("pos");
        int page = pos == null ? 0 : pos.optInt("page");
        return page > 0 ? (pos.has("sel") ? "Page " : "Image ") + page : "";
    }

    static CharSequence ago(long time) {
        return DateUtils.getRelativeTimeSpanString(time, System.currentTimeMillis(), DateUtils.MINUTE_IN_MILLIS);
    }

    private static View choice(Activity activity, String title, JSONObject place) {
        String where = where(place);
        View card = Ui.card(activity, title, place.optString("page"),
                (where.length() > 0 ? where + " · " : "") + ago(place.optLong("updated")));
        card.setBackground(Ui.rounded(activity, Ui.BG, 14));
        return card;
    }

    static void ask(Activity activity, final Store store, final JSONObject read, final Chosen then) {
        final JSONObject other = read.optJSONObject("other");
        if (other == null) return;
        String device = other.optString("deviceName");
        LinearLayout box = new LinearLayout(activity);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(Ui.dp(activity, 16), Ui.dp(activity, 8), Ui.dp(activity, 16), Ui.dp(activity, 8));
        View here = choice(activity, "Ici, sur cet appareil", read);
        View there = choice(activity,
                "Là où tu étais sur : " + (device.length() > 0 ? device : "un autre appareil"), other);
        box.addView(here, Ui.fullWidth(activity, 0));
        box.addView(there, Ui.fullWidth(activity, 10));
        ScrollView scroll = new ScrollView(activity); // téléphone en paysage
        scroll.addView(box);
        final AlertDialog dialog = new AlertDialog.Builder(activity)
                .setTitle("Où reprendre « " + read.optString("title") + " » ?")
                .setView(scroll)
                .show();
        View.OnClickListener click = new View.OnClickListener() {
            private boolean done;

            @Override
            public void onClick(View v) {
                if (done) return; // deux appuis rapides
                done = true;
                dialog.dismiss();
                boolean elsewhere = v.getTag() != null;
                store.choosePlace(read.optString("id"), elsewhere);
                then.chosen(elsewhere);
            }
        };
        there.setTag("other");
        here.setOnClickListener(click);
        there.setOnClickListener(click);
    }
}
