package fr.clementplane.recette;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.KeyEvent;
import android.webkit.ServiceWorkerClient;
import android.webkit.ServiceWorkerController;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import java.io.ByteArrayInputStream;
import java.util.Collections;

/** Disposable SDK emulator only. Never accepts an address from an intent. */
public final class MainActivity extends Activity {
    private static final String ORIGIN = "http://127.0.0.1:4279";
    private WebView page;

    private static boolean local(Uri uri) {
        return "http".equals(uri.getScheme()) && "127.0.0.1:4279".equals(uri.getEncodedAuthority());
    }

    private static WebResourceResponse intercept(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (local(uri) || "data".equals(uri.getScheme()) || uri.toString().startsWith("blob:" + ORIGIN + "/")) {
            return null;
        }
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked",
            Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        if (!Build.PRODUCT.startsWith("sdk") ||
            !("ranchu".equals(Build.HARDWARE) || "goldfish".equals(Build.HARDWARE))) {
            finish();
            return;
        }

        WebView.setWebContentsDebuggingEnabled(true);
        ServiceWorkerController workers = ServiceWorkerController.getInstance();
        workers.getServiceWorkerWebSettings().setAllowFileAccess(false);
        workers.getServiceWorkerWebSettings().setAllowContentAccess(false);
        workers.setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return intercept(request);
            }
        });

        page = new WebView(this);
        WebSettings settings = page.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setUseWideViewPort(true);
        page.setWebChromeClient(new WebChromeClient());
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !local(request.getUrl());
            }

            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return intercept(request);
            }
        });
        setContentView(page);
        page.loadUrl(ORIGIN + "/connexion");
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        // Returning from Home must retain the existing WebView, including draft input.
    }

    @Override protected void onPause() {
        if (page != null) page.onPause();
        super.onPause();
    }

    @Override protected void onResume() {
        super.onResume();
        if (page != null) page.onResume();
    }

    @Override public void onBackPressed() {
        if (page != null && page.canGoBack()) {
            android.util.Log.i("CpLab", "Back index " + page.copyBackForwardList().getCurrentIndex());
            page.goBack();
        }
        else super.onBackPressed();
    }

    @Override public boolean dispatchKeyEvent(KeyEvent event) {
        if (event.getKeyCode() != KeyEvent.KEYCODE_BACK) return super.dispatchKeyEvent(event);
        if (event.getAction() == KeyEvent.ACTION_UP && !event.isCanceled()) onBackPressed();
        return true;
    }

    @Override protected void onDestroy() {
        if (page != null) {
            ((android.view.ViewGroup) page.getParent()).removeView(page);
            page.destroy();
        }
        super.onDestroy();
    }
}
