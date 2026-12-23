package com.hideandping.app;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import java.util.ArrayList;

/** Shows the live game. Updates to the website reach the app without a new download. */
public class MainActivity extends Activity {
    static volatile boolean visible;
    private WebView web;
    private GeolocationPermissions.Callback askGeo; private String askOrigin;
    private String code, token;   // the game that the background GPS belongs to

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        FrameLayout root = new FrameLayout(this); root.setBackgroundColor(getColor(R.color.sun));
        web = new WebView(this); web.setBackgroundColor(getColor(R.color.sun)); root.addView(web); setContentView(root);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            if (Build.VERSION.SDK_INT >= 30) { Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime()); v.setPadding(i.left, i.top, i.right, i.bottom); return WindowInsets.CONSUMED; }
            v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom()); return in.consumeSystemWindowInsets();
        });
        WebSettings s = web.getSettings(); s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setGeolocationEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false); s.setAllowContentAccess(false); s.setTextZoom(100); s.setUserAgentString(s.getUserAgentString() + " HideAndPingApp/" + BuildConfig.VERSION_NAME);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG);
        web.addJavascriptInterface(new Bridge(), "HPApp");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (ours(r.getUrl())) return false;
                String scheme = r.getUrl().getScheme();
                if (r.hasGesture() && ("https".equals(scheme) || "http".equals(scheme))) try { startActivity(new Intent(Intent.ACTION_VIEW, r.getUrl())); } catch (Exception e) { }
                return true;
            }
            @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame()) v.loadDataWithBaseURL(null, "<meta name=viewport content='width=device-width'><body style='background:#ffd02e;color:#1c1a17;font:18px sans-serif;padding:30vh 28px;text-align:center'><h2>Can't reach the game</h2><p>Check your internet connection.</p><a style='display:inline-block;background:#1c1a17;color:#fff;padding:16px 28px;border-radius:14px;text-decoration:none;font-weight:bold' href='" + BuildConfig.HOME + "/'>Try again</a>", "text/html", "utf-8", null);
            }
            @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { recreate(); return true; }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback cb) {
                if (!ours(Uri.parse(origin))) { cb.invoke(origin, false, false); return; }
                if (hasGps()) { cb.invoke(origin, true, false); return; }
                askGeo = cb; askOrigin = origin;
                ArrayList<String> p = new ArrayList<>(); p.add(Manifest.permission.ACCESS_FINE_LOCATION); p.add(Manifest.permission.ACCESS_COARSE_LOCATION);
                if (Build.VERSION.SDK_INT >= 33) p.add(Manifest.permission.POST_NOTIFICATIONS);
                requestPermissions(p.toArray(new String[0]), 1);
            }
        });
        web.loadUrl(link(getIntent()));
    }
    private static boolean ours(Uri u) { Uri h = Uri.parse(BuildConfig.HOME); return h.getScheme().equals(u.getScheme()) && h.getAuthority().equals(u.getAuthority()); }
    // Invite links carry the room code after the #.
    private static String link(Intent i) {
        String f = i != null && i.getData() != null && ours(i.getData()) ? i.getData().getFragment() : null;
        return BuildConfig.HOME + "/" + (f != null && f.matches("[A-Za-z]{5}") ? "#" + f : "");
    }
    private boolean hasGps() { return checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED || checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED; }
    @Override public void onRequestPermissionsResult(int rc, String[] p, int[] r) { if (askGeo != null) askGeo.invoke(askOrigin, hasGps(), false); askGeo = null; startGame(); }
    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); setIntent(i); if (i.getData() != null && code == null) web.loadUrl(link(i)); }
    @Override protected void onStart() { super.onStart(); visible = true; GameService.clearAlerts(this); }
    @Override protected void onStop() { visible = false; super.onStop(); }
    @Override public void onBackPressed() { if (web.getUrl() != null && web.getUrl().contains("privacy") && web.canGoBack()) web.goBack(); else moveTaskToBack(true); }
    @Override protected void onDestroy() { web.destroy(); super.onDestroy(); }

    private void startGame() {
        if (code == null || !hasGps() || !visible) return;
        try { startForegroundService(new Intent(this, GameService.class).putExtra("code", code).putExtra("token", token)); } catch (Exception e) { }
    }
    /** What the web page can ask the app to do. */
    private class Bridge {
        @JavascriptInterface public void play(String c, String t) { runOnUiThread(() -> { code = c; token = t; startGame(); }); }
        @JavascriptInterface public void stop() { runOnUiThread(() -> { code = token = null; stopService(new Intent(MainActivity.this, GameService.class)); }); }
        @JavascriptInterface public String version() { return BuildConfig.VERSION_NAME; }
        @JavascriptInterface public void share(String text) { runOnUiThread(() -> startActivity(Intent.createChooser(new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text), "Invite players"))); }
    }
}
