package io.github.soryaluna.omnigaming;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.net.wifi.WifiManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * 2.1.5 : la radio joue ici, hors de la page : elle continue écran éteint, avec une notification « Pause / Arrêter » (et les boutons du
 * casque). Une radio est en direct : « Pause » coupe la connexion, « Reprendre » se rebranche sur ce qui passe.
 */
public final class RadioService extends Service implements AudioManager.OnAudioFocusChangeListener {
    static final String PLAY = "omni.radio.PLAY";
    static final String PAUSE = "omni.radio.PAUSE";
    static final String RESUME = "omni.radio.RESUME";
    static final String STOP = "omni.radio.STOP";
    static final String SHOW = "omni.radio.SHOW";   // les notifications viennent d'être autorisées : réafficher la barre
    // « radio2 » : certains téléphones cachaient la barre d'un canal « sans bruit ». Importance ordinaire, mais son et vibration coupés.
    private static final String CHANNEL = "radio2";
    private static final int NOTICE = 215;
    private static final long WAIT = 20000;                  // une radio qui ne répond pas est abandonnée
    private static final long PAUSED_END = 30 * 60 * 1000L;  // en pause depuis une demi-heure : on range la notification
    private static final int[] COLORS = { 0xFF5B3A8E, 0xFF1F5C7A, 0xFF7A4A1F, 0xFF8A2B36, 0xFF1F6B46, 0xFF3A3F8E, 0xFF8A2B6E, 0xFF1F4A8E };

    interface Listener {
        void changed();
    }

    // Ce que la page peut lire (un seul lecteur à la fois).
    private static volatile String station = "", name = "", address = "", status = "idle", problem = "";
    private static volatile int failures;
    private static volatile Listener listener;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MediaPlayer player;
    private MediaSession session;
    private WifiManager.WifiLock wifi;
    private BroadcastReceiver noisy;
    private boolean resumeOnGain, heard;

    static void listen(Listener l) {
        listener = l;
    }

    static void forget(Listener l) {
        if (listener == l) listener = null;
    }

    /** {"id":…, "status": "idle" | "loading" | "playing" | "paused", "problem": …, "failures": n} */
    static String state() {
        try {
            return new JSONObject().put("id", station).put("status", status).put("problem", problem).put("failures", failures).toString();
        } catch (JSONException e) {
            return "";
        }
    }

    static boolean active() {
        return !"idle".equals(status);
    }

    private final Runnable tooSlow = new Runnable() {
        @Override
        public void run() {
            if ("loading".equals(status)) fail();
        }
    };
    private final Runnable tooLong = new Runnable() {
        @Override
        public void run() {
            if ("paused".equals(status)) end();
        }
    };

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (PLAY.equals(action)) {
            String url = intent.getStringExtra("url");
            if (Radios.playable(url)) {
                station = text(intent.getStringExtra("id"));
                name = text(intent.getStringExtra("name"));
                address = url;
                connect();
            }
        } else if (PAUSE.equals(action)) {
            userPause();
        } else if (RESUME.equals(action)) {
            if (address.length() > 0) connect();
        } else if (STOP.equals(action)) {
            end();
        } else if (SHOW.equals(action)) {
            publish();
        }
        if ("idle".equals(status)) stopSelf();
        return START_NOT_STICKY;
    }

    @Override
    public void onTaskRemoved(Intent root) {
        // 2.1.5.1 (demandé) : fermer complètement Omni arrête la radio. En arrière-plan ou écran éteint, elle continue.
        if (!"idle".equals(status)) end();
    }

    @Override
    public void onDestroy() {
        if (!"idle".equals(status)) end();
        super.onDestroy();
    }

    private static String text(String s) {
        if (s == null) return "";
        return s.length() > 80 ? s.substring(0, 80) : s;
    }

    private void connect() {
        handler.removeCallbacks(tooSlow);
        handler.removeCallbacks(tooLong);
        releasePlayer();
        status = "loading";
        problem = "";
        heard = false;
        resumeOnGain = false;
        openSession();
        startForeground(NOTICE, notice());
        AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
        if (audio.requestAudioFocus(this, AudioManager.STREAM_MUSIC, AudioManager.AUDIOFOCUS_GAIN) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
            userPause();   // un appel en cours, par exemple
            return;
        }
        listenNoisy();
        lockWifi();
        final MediaPlayer p = new MediaPlayer();
        player = p;
        p.setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build());
        p.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
        p.setOnPreparedListener(new MediaPlayer.OnPreparedListener() {
            @Override
            public void onPrepared(MediaPlayer ready) {
                if (ready != player) return;
                handler.removeCallbacks(tooSlow);
                ready.start();
                heard = true;
                status = "playing";
                publish();
            }
        });
        p.setOnInfoListener(new MediaPlayer.OnInfoListener() {
            @Override
            public boolean onInfo(MediaPlayer from, int what, int extra) {
                if (from != player) return false;
                if (what == MediaPlayer.MEDIA_INFO_BUFFERING_START && "playing".equals(status)) status = "loading";
                else if (what == MediaPlayer.MEDIA_INFO_BUFFERING_END && "loading".equals(status)) status = "playing";
                else return false;
                publish();
                return true;
            }
        });
        p.setOnErrorListener(new MediaPlayer.OnErrorListener() {
            @Override
            public boolean onError(MediaPlayer from, int what, int extra) {
                if (from == player) fail();
                return true;
            }
        });
        p.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
            @Override
            public void onCompletion(MediaPlayer from) {
                if (from == player) fail();   // un direct ne se termine pas : la connexion est coupée
            }
        });
        try {
            Map<String, String> headers = new HashMap<String, String>();
            headers.put("User-Agent", "Omni (radio)");
            p.setDataSource(this, Uri.parse(address), headers);
            p.prepareAsync();
        } catch (IOException e) {
            fail();
            return;
        } catch (RuntimeException e) {
            fail();
            return;
        }
        handler.postDelayed(tooSlow, WAIT);
        publish();
    }

    /** La radio ne répond pas (rien entendu : elle est abandonnée) ou la connexion est coupée (on peut réessayer). */
    private void fail() {
        failures++;
        if (heard) {
            problem = "lost";
            userPause();
        } else {
            problem = "silent";
            end();
        }
    }

    private void userPause() {
        if ("idle".equals(status)) return;
        handler.removeCallbacks(tooSlow);
        handler.removeCallbacks(tooLong);
        releasePlayer();
        unlockWifi();
        forgetNoisy();
        resumeOnGain = false;
        status = "paused";
        handler.postDelayed(tooLong, PAUSED_END);
        publish();
    }

    private void end() {
        handler.removeCallbacks(tooSlow);
        handler.removeCallbacks(tooLong);
        releasePlayer();
        unlockWifi();
        forgetNoisy();
        resumeOnGain = false;
        ((AudioManager) getSystemService(AUDIO_SERVICE)).abandonAudioFocus(this);
        status = "idle";
        station = "";
        name = "";
        address = "";
        if (session != null) {
            session.setActive(false);
            session.release();
            session = null;
        }
        stopForeground(true);
        tell();
        stopSelf();
    }

    @Override
    public void onAudioFocusChange(int change) {
        if (change == AudioManager.AUDIOFOCUS_LOSS) {
            resumeOnGain = false;
            userPause();
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            if ("playing".equals(status) || "loading".equals(status)) {
                userPause();
                resumeOnGain = true;   // un appel, une indication de trajet : on reprendra ensuite
            }
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT_CAN_DUCK) {
            if (player != null) player.setVolume(0.25f, 0.25f);
        } else if (change == AudioManager.AUDIOFOCUS_GAIN) {
            if (player != null) player.setVolume(1f, 1f);
            if (resumeOnGain && "paused".equals(status)) connect();
        }
    }

    private void releasePlayer() {
        MediaPlayer old = player;
        player = null;
        if (old == null) return;
        try {
            old.reset();
        } catch (RuntimeException e) {
            // déjà fermé
        }
        old.release();
    }

    private void lockWifi() {
        if (wifi == null) {
            WifiManager manager = (WifiManager) getApplicationContext().getSystemService(Context.WIFI_SERVICE);
            if (manager == null) return;
            wifi = manager.createWifiLock(WifiManager.WIFI_MODE_FULL_HIGH_PERF, "omni-radio");
            wifi.setReferenceCounted(false);
        }
        wifi.acquire();
    }

    private void unlockWifi() {
        if (wifi != null && wifi.isHeld()) wifi.release();
    }

    // Casque débranché ou Bluetooth coupé : la radio ne doit pas partir dans le haut-parleur.
    private void listenNoisy() {
        if (noisy != null) return;
        noisy = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                userPause();
            }
        };
        registerReceiver(noisy, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
    }

    private void forgetNoisy() {
        if (noisy == null) return;
        unregisterReceiver(noisy);
        noisy = null;
    }

    private void openSession() {
        if (session != null) return;
        session = new MediaSession(this, "omni-radio");
        session.setFlags(MediaSession.FLAG_HANDLES_MEDIA_BUTTONS | MediaSession.FLAG_HANDLES_TRANSPORT_CONTROLS);
        session.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                if (address.length() > 0) connect();
            }

            @Override
            public void onPause() {
                userPause();
            }

            @Override
            public void onStop() {
                end();
            }

            @Override
            public void onCustomAction(String action, android.os.Bundle extras) {
                if (STOP.equals(action)) end();
            }
        }, handler);
        session.setActive(true);
    }

    private void publish() {
        if (session != null) ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTICE, notice());
        tell();
    }

    private void tell() {
        Listener l = listener;
        if (l != null) l.changed();
    }

    private String line() {
        if ("loading".equals(status)) return "Omni · connexion…";
        if ("paused".equals(status)) return "lost".equals(problem) ? "Omni · connexion perdue" : "Omni · en pause";
        return "Omni · radio en direct";
    }

    // La pastille de la radio : sa première lettre sur sa couleur, comme dans la liste.
    private static Bitmap tile(String title) {
        int hash = 0;
        for (int i = 0; i < title.length(); i = title.offsetByCodePoints(i, 1)) hash = hash * 31 + title.codePointAt(i);
        String letter = "R";
        for (int i = 0; i < title.length(); i = title.offsetByCodePoints(i, 1)) {
            int c = title.codePointAt(i);
            if (Character.isLetterOrDigit(c)) {
                letter = new String(Character.toChars(c)).toUpperCase();
                break;
            }
        }
        Bitmap picture = Bitmap.createBitmap(256, 256, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(picture);
        canvas.drawColor(COLORS[(int) ((hash & 0xFFFFFFFFL) % COLORS.length)]);
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        paint.setColor(0xFFF1F0FA);
        paint.setTextSize(120);
        paint.setTypeface(Typeface.DEFAULT_BOLD);
        paint.setTextAlign(Paint.Align.CENTER);
        canvas.drawText(letter, 128, 128 - (paint.ascent() + paint.descent()) / 2, paint);
        return picture;
    }

    private PendingIntent ask(String action, int code) {
        return PendingIntent.getService(this, code, new Intent(this, RadioService.class).setAction(action),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // Android 8 et plus : une notification a besoin d'une « catégorie ». Le SDK 23 utilisé pour compiler ne la connaît pas : on la demande par son nom.
    private Notification.Builder builder() {
        if (Build.VERSION.SDK_INT >= 26) {
            try {
                Class<?> type = Class.forName("android.app.NotificationChannel");
                Object channel = type.getConstructor(String.class, CharSequence.class, int.class).newInstance(CHANNEL, "Radio", 3);   // 3 : importance ordinaire
                type.getMethod("setSound", Uri.class, AudioAttributes.class).invoke(channel, null, null);
                type.getMethod("enableVibration", boolean.class).invoke(channel, false);
                type.getMethod("setShowBadge", boolean.class).invoke(channel, false);
                NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
                NotificationManager.class.getMethod("createNotificationChannel", type).invoke(manager, channel);
                NotificationManager.class.getMethod("deleteNotificationChannel", String.class).invoke(manager, "radio");   // l'ancien canal
                Notification.Builder builder = Notification.Builder.class.getConstructor(Context.class, String.class).newInstance(this, CHANNEL);
                if (Build.VERSION.SDK_INT >= 31) {   // Android 12 et plus : afficher tout de suite, sans les 10 secondes d'attente
                    Notification.Builder.class.getMethod("setForegroundServiceBehavior", int.class).invoke(builder, 1);
                }
                return builder;
            } catch (Exception e) {
                throw new IllegalStateException(e);
            }
        }
        return new Notification.Builder(this);
    }

    private Notification notice() {
        boolean on = "playing".equals(status) || "loading".equals(status);
        Bitmap picture = tile(name);
        long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP;
        int how = "playing".equals(status) ? PlaybackState.STATE_PLAYING : "loading".equals(status) ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PAUSED;
        // Android 13 et plus dessine ses boutons d'après la « session » : « Arrêter » y est déclaré aussi.
        session.setPlaybackState(new PlaybackState.Builder().setActions(actions).setState(how, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1f)
                .addCustomAction(new PlaybackState.CustomAction.Builder(STOP, "Arrêter", R.drawable.ic_radio_stop).build()).build());
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, name)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, line()).putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, picture).build());
        // toucher la notification : revenir dans Omni, là où on en était
        PendingIntent open = PendingIntent.getActivity(this, 0, getPackageManager().getLaunchIntentForPackage(getPackageName()),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return builder()
                .setSmallIcon(R.drawable.ic_radio)
                .setCategory(Notification.CATEGORY_TRANSPORT)
                .setLargeIcon(picture)
                .setContentTitle(name)
                .setContentText(line())
                .setContentIntent(open)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setOngoing(on)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .addAction(on ? R.drawable.ic_radio_pause : R.drawable.ic_radio_play, on ? "Pause" : "Reprendre", ask(on ? PAUSE : RESUME, 1))
                .addAction(R.drawable.ic_radio_stop, "Arrêter", ask(STOP, 2))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1))
                .build();
    }
}
