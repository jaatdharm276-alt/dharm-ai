package ai.dharm.orion;

import android.app.Activity;
import android.app.AlertDialog;
import android.graphics.Bitmap;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Bundle;
import android.view.ViewGroup;
import android.webkit.SslErrorHandler;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.HorizontalScrollView;
import android.widget.TextView;
import android.widget.ScrollView;
import android.widget.Toast;
import org.json.JSONObject;
import java.net.InetAddress;
import java.util.Locale;

public final class BrowserActivity extends Activity {
    private WebView browser;
    private TextView addressView;
    private String pendingAction;
    private String pendingSelector;
    private String pendingText;
    private String pendingOrigin;
    private String pendingPageUrl;
    private boolean commandExecutionPending;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().setStatusBarColor(0xFFFFFFFF);
        getWindow().setNavigationBarColor(0xFFFFFFFF);
        getWindow().getDecorView().setSystemUiVisibility(android.view.View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | android.view.View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setFitsSystemWindows(true);
        root.setBackgroundColor(0xFFFFFFFF);
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setOrientation(LinearLayout.VERTICAL);
        toolbar.setPadding(6, 4, 6, 4);
        toolbar.setBackgroundColor(0xFFF4F6FA);
        HorizontalScrollView actionScroll = new HorizontalScrollView(this);
        actionScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.HORIZONTAL);
        addButton(actions, "←", v -> { if (browser.canGoBack()) browser.goBack(); else finish(); });
        addButton(actions, "ORION", v -> finish());
        addButton(actions, "Click", v -> askClick());
        addButton(actions, "Type", v -> askType());
        addButton(actions, "Read", v -> readPage());
        addButton(actions, "↻", v -> browser.reload());
        addressView = new TextView(this);
        addressView.setTextColor(0xFF475569);
        addressView.setTextSize(11);
        addressView.setSingleLine(true);
        addressView.setPadding(8, 2, 8, 5);
        actionScroll.addView(actions, new HorizontalScrollView.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        toolbar.addView(actionScroll, new LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT));
        toolbar.addView(addressView);
        browser = new WebView(this);
        WebSettings settings = browser.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setSafeBrowsingEnabled(true);
        browser.setWebChromeClient(new WebChromeClient());
        browser.setWebViewClient(new WebViewClient() {
            // WebView has no DNS-pinning API. Re-resolve every top-level and
            // subresource request and fail closed if any answer is non-public.
            // This materially reduces private-network access, but is not a
            // substitute for a network stack with connection-level IP pinning.
            @Override public android.webkit.WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                if (!allowed(uri) || !resolvesOnlyToPublicAddresses(uri.getHost())) {
                    return new android.webkit.WebResourceResponse(
                        "text/plain", "UTF-8", 403, "Blocked by ORION network policy",
                        java.util.Collections.singletonMap("Cache-Control", "no-store"),
                        new java.io.ByteArrayInputStream("Blocked by ORION network policy".getBytes(java.nio.charset.StandardCharsets.UTF_8))
                    );
                }
                return super.shouldInterceptRequest(view, request);
            }

            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !allowed(request.getUrl());
            }
            @Override public void onPageStarted(WebView view, String url, Bitmap favicon) {
                addressView.setText(url);
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (commandExecutionPending) {
                    commandExecutionPending = false;
                    if (!sameOrigin(pendingOrigin, url)) {
                        clearPendingCommand();
                        toast("AI action cancelled because the page redirected to another website.");
                    } else {
                        confirmPreparedAction();
                    }
                }
            }
            @Override public void onReceivedSslError(WebView view, SslErrorHandler handler, SslError error) {
                handler.cancel();
            }
        });
        root.addView(toolbar, new LinearLayout.LayoutParams(-1, ViewGroup.LayoutParams.WRAP_CONTENT));
        root.addView(browser, new LinearLayout.LayoutParams(-1, 0, 1));
        setContentView(root);
        openFromIntent(getIntent());
    }

    private void addButton(LinearLayout row, String label, android.view.View.OnClickListener listener) {
        Button button = new Button(this);
        button.setText(label);
        button.setTextSize(12);
        button.setAllCaps(false);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setMinHeight(dp(44));
        button.setPadding(dp(10), 0, dp(10), 0);
        row.addView(button, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44)));
        button.setOnClickListener(listener);
    }

    private void openFromIntent(android.content.Intent intent) {
        Uri data = intent == null ? null : intent.getData();
        String target = data == null ? null : data.getQueryParameter("url");
        if (target == null || target.trim().isEmpty()) target = "https://example.com";
        Uri uri = Uri.parse(target);
        if (!allowed(uri)) { toast("Only public HTTP/HTTPS websites are allowed."); return; }

        pendingOrigin = originOf(uri.toString());
        pendingAction = data == null ? null : data.getQueryParameter("action");
        pendingSelector = data == null ? null : data.getQueryParameter("selector");
        pendingText = data == null ? null : data.getQueryParameter("text");
        if (pendingAction == null || pendingAction.isEmpty()) {
            browser.loadUrl(uri.toString());
            return;
        }
        if (!("open".equals(pendingAction) || "click".equals(pendingAction)
            || "type".equals(pendingAction) || "read".equals(pendingAction))) {
            toast("Unsupported AI browser command.");
            pendingAction = null;
            return;
        }
        if (("click".equals(pendingAction) || "type".equals(pendingAction))
            && (pendingSelector == null || pendingSelector.trim().isEmpty() || pendingSelector.length() > 300)) {
            toast("AI browser command has an invalid selector.");
            pendingAction = null;
            return;
        }
        if ("type".equals(pendingAction) && (pendingText == null || pendingText.length() > 1000)) {
            toast("AI browser text is invalid or too long.");
            pendingAction = null;
            return;
        }
        new AlertDialog.Builder(this)
            .setTitle("ORION AI wants to open a website")
            .setMessage("Open " + uri.getHost() + " in the on-device browser? No page action will run without another confirmation.")
            .setNegativeButton("Cancel", (dialog, which) -> { pendingAction = null; })
            .setPositiveButton("Open", (dialog, which) -> {
                commandExecutionPending = !"open".equals(pendingAction);
                browser.loadUrl(uri.toString());
                if ("open".equals(pendingAction)) pendingAction = null;
            })
            .show();
    }

    private void confirmPreparedAction() {
        final String action = pendingAction;
        if (action == null || "open".equals(action)) { clearPendingCommand(); return; }
        pendingPageUrl = browser.getUrl();
        StringBuilder details = new StringBuilder("Website: ").append(pendingPageUrl)
            .append("\\nAction: ").append(action);
        if (pendingSelector != null) details.append("\\nCSS selector: ").append(pendingSelector);
        if ("type".equals(action)) details.append("\\nExact text to enter: ").append(pendingText == null ? "" : pendingText);
        new AlertDialog.Builder(this)
            .setTitle("Review exact ORION AI browser action")
            .setMessage(details.toString())
            .setNegativeButton("Cancel", (dialog, which) -> clearPendingCommand())
            .setPositiveButton("Allow once", (dialog, which) -> {
                if (!sameOrigin(pendingOrigin, browser.getUrl()) || !samePage(pendingPageUrl, browser.getUrl())) {
                    clearPendingCommand();
                    toast("Action blocked: the page navigated after approval was requested.");
                    return;
                }
                if ("click".equals(action)) click(pendingSelector);
                else if ("type".equals(action)) type(pendingSelector, pendingText);
                else if ("read".equals(action)) readPage();
                clearPendingCommand();
            })
            .show();
    }

    private String originOf(String value) {
        if (value == null) return "";
        Uri uri = Uri.parse(value);
        if (!"https".equalsIgnoreCase(uri.getScheme()) || uri.getHost() == null) return "";
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        int port = uri.getPort();
        return "https://" + host + (port == -1 || port == 443 ? "" : ":" + port);
    }

    private boolean sameOrigin(String expected, String actual) {
        return expected != null && !expected.isEmpty() && expected.equals(originOf(actual));
    }

    private boolean samePage(String expected, String actual) {
        return expected != null && !expected.isEmpty() && expected.equals(actual);
    }

    private void clearPendingCommand() {
        pendingAction = null;
        pendingSelector = null;
        pendingText = null;
        pendingOrigin = null;
        pendingPageUrl = null;
        commandExecutionPending = false;
    }

    private boolean allowed(Uri uri) {
        String scheme = uri.getScheme();
        if (!"https".equalsIgnoreCase(scheme)) return false;
        String host = uri.getHost();
        if (host == null || uri.getUserInfo() != null || (uri.getPort() != -1 && uri.getPort() != 443)) return false;
        String h = host.toLowerCase(Locale.ROOT);
        while (h.endsWith(".")) h = h.substring(0, h.length() - 1);
        if (h.isEmpty() || h.equals("localhost") || h.endsWith(".localhost") || h.equals("metadata.google.internal")) return false;

        // Reject literal IPv6 addresses that point to local, private, link-local,
        // multicast, or otherwise non-public interfaces.
        if (h.indexOf(':') >= 0) {
            try {
                InetAddress address = InetAddress.getByName(h);
                if (address.isAnyLocalAddress() || address.isLoopbackAddress()
                    || address.isLinkLocalAddress() || address.isSiteLocalAddress()
                    || address.isMulticastAddress()) return false;
                byte[] bytes = address.getAddress();
                if (bytes.length == 16 && (bytes[0] & 0xFE) == 0xFC) return false; // IPv6 ULA fc00::/7
            } catch (Exception e) { return false; }
        }

        // Reject private/reserved IPv4 literals, including common special-use ranges.
        if (h.matches("\\d{1,3}(\\.\\d{1,3}){3}")) {
            try {
                byte[] b = InetAddress.getByName(h).getAddress();
                if (b.length != 4) return false;
                int a=b[0]&255, c=b[1]&255;
                if (a==0 || a==10 || a==127 || a>=224 || (a==100&&c>=64&&c<=127)
                    || (a==169&&c==254) || (a==172&&c>=16&&c<=31)
                    || (a==192&&c==168) || (a==198&&(c==18||c==19))) return false;
            } catch (Exception e) { return false; }
        }
        return true;
    }

    private boolean resolvesOnlyToPublicAddresses(String host) {
        if (host == null || host.isEmpty()) return false;
        try {
            // Literal addresses and DNS names use the same policy.
            InetAddress[] answers = InetAddress.getAllByName(host);
            if (answers.length == 0) return false;
            for (InetAddress address : answers) {
                if (isNonPublicAddress(address)) return false;
            }
            return true;
        } catch (Exception error) {
            return false; // fail closed on DNS errors
        }
    }

    private boolean isNonPublicAddress(InetAddress address) {
        if (address.isAnyLocalAddress() || address.isLoopbackAddress()
            || address.isLinkLocalAddress() || address.isSiteLocalAddress()
            || address.isMulticastAddress()) return true;
        byte[] b = address.getAddress();
        if (b.length == 4) {
            int a=b[0]&255, c=b[1]&255, d=b[2]&255;
            return a==0 || a==10 || a==127 || a>=224
                || (a==100&&c>=64&&c<=127)
                || (a==169&&c==254)
                || (a==172&&c>=16&&c<=31)
                || (a==192&&(c==0||c==168))
                || (a==192&&c==0&&d==2)
                || (a==198&&(c==18||c==19||c==51&&d==100))
                || (a==203&&c==0&&d==113);
        }
        if (b.length == 16) {
            // IPv6 unique-local fc00::/7 and IPv4-mapped addresses.
            if ((b[0] & 0xFE) == 0xFC) return true;
            boolean mapped = true;
            for (int i=0;i<10;i++) if (b[i] != 0) mapped = false;
            if (mapped && b[10] == (byte)0xFF && b[11] == (byte)0xFF) {
                try {
                    byte[] v4 = java.util.Arrays.copyOfRange(b, 12, 16);
                    return isNonPublicAddress(InetAddress.getByAddress(v4));
                } catch (Exception ignored) { return true; }
            }
        }
        return false;
    }

    private void askClick() {
        EditText selector = new EditText(this);
        selector.setHint("CSS selector, e.g. button[type=submit]");
        new AlertDialog.Builder(this).setTitle("Click page element").setView(selector)
            .setNegativeButton("Cancel", null).setPositiveButton("Click", (d,w) -> click(selector.getText().toString())).show();
    }

    private void askType() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        EditText selector = new EditText(this);
        selector.setHint("CSS selector (password inputs blocked)");
        EditText value = new EditText(this);
        value.setHint("Text to type");
        box.addView(selector);
        box.addView(value);
        new AlertDialog.Builder(this).setTitle("Type into page").setView(box)
            .setNegativeButton("Cancel", null).setPositiveButton("Type", (d,w) -> type(selector.getText().toString(), value.getText().toString())).show();
    }

    private void click(String selector) {
        if (selector == null || selector.length() == 0 || selector.length() > 300) { toast("Invalid selector."); return; }
        String js = "(function(){try{var e=document.querySelector(" + JSONObject.quote(selector) + ");if(!e)return 'not-found';if(e.disabled)return 'disabled';e.click();return 'clicked';}catch(x){return 'invalid-selector';}})()";
        browser.evaluateJavascript(js, result -> toast("Click: " + result));
    }

    private void type(String selector, String value) {
        if (selector == null || selector.length() == 0 || selector.length() > 300 || value == null || value.length() > 5000) { toast("Input too long or invalid."); return; }
        String js = "(function(){try{var e=document.querySelector(" + JSONObject.quote(selector) + ");if(!e)return 'not-found';if(e.disabled||e.readOnly||e.type==='password')return 'blocked';if(!(e instanceof HTMLInputElement||e instanceof HTMLTextAreaElement||e.isContentEditable))return 'not-editable';e.focus();if(e.isContentEditable)e.textContent=" + JSONObject.quote(value) + ";else{var p=e instanceof HTMLTextAreaElement?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(p,'value').set.call(e," + JSONObject.quote(value) + ");}e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));return 'typed';}catch(x){return 'error';}})()";
        browser.evaluateJavascript(js, result -> toast("Type: " + result));
    }

    private void readPage() {
        browser.evaluateJavascript("(function(){return document.body?document.body.innerText.slice(0,10000):''})()", result -> {
            String text = result == null ? "" : result;
            try { text = new org.json.JSONTokener(text).nextValue().toString(); } catch (Exception ignored) {}
            TextView content = new TextView(this);
            content.setText(text);
            content.setTextSize(15);
            content.setTextColor(0xFF1F2937);
            content.setTextIsSelectable(true);
            content.setPadding(dp(16), dp(12), dp(16), dp(12));
            ScrollView scroll = new ScrollView(this);
            scroll.setFillViewport(true);
            scroll.addView(content, new ScrollView.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT
            ));
            new AlertDialog.Builder(this)
                .setTitle("Page text · first 10,000 characters")
                .setView(scroll)
                .setPositiveButton("Close", null)
                .show();
        });
    }

    private int dp(int value) { return (int) (value * getResources().getDisplayMetrics().density + 0.5f); }

    private void toast(String message) { Toast.makeText(this, message, Toast.LENGTH_SHORT).show(); }

    @Override protected void onNewIntent(android.content.Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        openFromIntent(intent);
    }

    @Override public void onBackPressed() {
        if (browser != null && browser.canGoBack()) browser.goBack();
        else super.onBackPressed();
    }

    @Override protected void onDestroy() {
        if (browser != null) { browser.stopLoading(); browser.destroy(); browser = null; }
        super.onDestroy();
    }
}
