package com.hideandping.app;

import android.annotation.SuppressLint;
import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.location.*;
import android.os.*;
import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import org.json.*;

/** Keeps GPS and pings going while the phone is locked. Runs only during a lobby or game and always shows a notification. */
public class GameService extends Service implements LocationListener {
    private static final int RUNNING = 1, ALERT = 2;
    private volatile Location last; private volatile String code, token; private volatile int seen = -1;
    private long okAt; private ScheduledExecutorService net; private PowerManager.WakeLock wake; private LocationManager lm;

    @Override public IBinder onBind(Intent i) { return null; }
    static void clearAlerts(Context c) { c.getSystemService(NotificationManager.class).cancel(ALERT); }

    @SuppressLint("MissingPermission")
    @Override public int onStartCommand(Intent i, int flags, int id) {
        if (i == null) { stopSelf(); return START_NOT_STICKY; }
        String t = i.getStringExtra("token"); if (!t.equals(token)) seen = -1; code = i.getStringExtra("code"); token = t;
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel("run", "Game running", NotificationManager.IMPORTANCE_LOW));
        NotificationChannel a = new NotificationChannel("ping", "Pings and catches", NotificationManager.IMPORTANCE_HIGH); a.enableVibration(true); a.setVibrationPattern(new long[]{0, 400, 150, 400, 150, 400}); a.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); nm.createNotificationChannel(a);
        Notification n = note("run", "You're in a game", "Sharing your location until you leave. You can lock your phone.").setOngoing(true).build();
        try { if (Build.VERSION.SDK_INT >= 29) startForeground(RUNNING, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION); else startForeground(RUNNING, n); } catch (Exception e) { stopSelf(); return START_NOT_STICKY; }
        if (net != null) return START_NOT_STICKY;
        okAt = SystemClock.elapsedRealtime();
        wake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "hideandping:game"); wake.acquire(5 * 3600_000L);
        lm = getSystemService(LocationManager.class);
        try {
            if (Build.VERSION.SDK_INT >= 31 && lm.hasProvider(LocationManager.FUSED_PROVIDER)) lm.requestLocationUpdates(LocationManager.FUSED_PROVIDER, new LocationRequest.Builder(2000).setQuality(LocationRequest.QUALITY_HIGH_ACCURACY).build(), getMainExecutor(), this);
            for (String p : new String[]{LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER}) if (lm.getAllProviders().contains(p)) lm.requestLocationUpdates(p, 2000, 0, this);
        } catch (Exception e) { }
        net = Executors.newSingleThreadScheduledExecutor(); net.scheduleWithFixedDelay(this::send, 0, 3, TimeUnit.SECONDS);
        return START_NOT_STICKY;
    }
    // Keep the better fix when GPS and wifi disagree.
    @Override public void onLocationChanged(Location l) { Location o = last; if (o == null || l.getAccuracy() <= o.getAccuracy() * 1.5f || l.getElapsedRealtimeNanos() - o.getElapsedRealtimeNanos() > 8_000_000_000L) last = l; }
    @Override public void onProviderEnabled(String p) { } @Override public void onProviderDisabled(String p) { } @Override public void onStatusChanged(String p, int s, Bundle b) { }

    private void send() {
        HttpURLConnection c = null;
        try {
            JSONObject o = new JSONObject().put("code", code).put("token", token).put("seen", seen); Location l = last;
            if (l != null) o.put("lat", l.getLatitude()).put("lng", l.getLongitude()).put("acc", l.getAccuracy()).put("age", (SystemClock.elapsedRealtimeNanos() - l.getElapsedRealtimeNanos()) / 1_000_000);
            c = (HttpURLConnection) new URL(BuildConfig.HOME + "/api/pos").openConnection(); c.setConnectTimeout(10000); c.setReadTimeout(10000); c.setRequestMethod("POST"); c.setDoOutput(true); c.setRequestProperty("Content-Type", "application/json");
            try (OutputStream out = c.getOutputStream()) { out.write(o.toString().getBytes(StandardCharsets.UTF_8)); }
            if (c.getResponseCode() != 200) throw new IOException();
            ByteArrayOutputStream b = new ByteArrayOutputStream(); try (InputStream in = c.getInputStream()) { byte[] buf = new byte[4096]; for (int n; (n = in.read(buf)) > 0; ) b.write(buf, 0, n); }
            JSONObject r = new JSONObject(b.toString("UTF-8")); okAt = SystemClock.elapsedRealtime();
            if (!r.getBoolean("on")) { stopSelf(); return; }
            JSONArray notes = r.getJSONArray("notes"); seen = r.getInt("i");
            if (!MainActivity.visible && notes.length() > 0) { JSONObject n = notes.getJSONObject(notes.length() - 1); getSystemService(NotificationManager.class).notify(ALERT, note("ping", n.getString("title"), n.getString("text")).setAutoCancel(true).build()); }
        } catch (Exception e) { if (SystemClock.elapsedRealtime() - okAt > 15 * 60_000L) stopSelf(); }
        finally { if (c != null) c.disconnect(); }
    }
    private Notification.Builder note(String ch, String title, String text) {
        return new Notification.Builder(this, ch).setSmallIcon(R.drawable.ic_note).setColor(0xFFE5361F).setContentTitle(title).setContentText(text).setStyle(new Notification.BigTextStyle().bigText(text)).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE));
    }
    @Override public void onTaskRemoved(Intent i) { stopSelf(); }
    @Override public void onDestroy() { if (net != null) net.shutdownNow(); if (lm != null) lm.removeUpdates(this); if (wake != null && wake.isHeld()) wake.release(); super.onDestroy(); }
}
