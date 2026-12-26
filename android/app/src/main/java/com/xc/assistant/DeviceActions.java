package com.xc.assistant;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.provider.MediaStore;
import android.provider.Settings;
import java.text.Normalizer;
import java.util.Locale;

// Only foreground activities exposed through the launcher or a standard Android action.
final class DeviceActions {
    private static final String CREATE_NOTE = "com.google.android.gms.actions.CREATE_NOTE";

    private static String page(String name) {
        switch (name) {
            case "settings": return Settings.ACTION_SETTINGS;
            case "wifi": return Settings.ACTION_WIFI_SETTINGS;
            case "bluetooth": return Settings.ACTION_BLUETOOTH_SETTINGS;
            case "display": return Settings.ACTION_DISPLAY_SETTINGS;
            case "sound": return Settings.ACTION_SOUND_SETTINGS;
            case "apps": return Settings.ACTION_APPLICATION_SETTINGS;
            case "battery": return Settings.ACTION_BATTERY_SAVER_SETTINGS;
            case "privacy": return Settings.ACTION_PRIVACY_SETTINGS;
            case "network": return Settings.ACTION_WIRELESS_SETTINGS;
            case "notifications": return "android.settings.NOTIFICATION_SETTINGS";
            case "storage": return Settings.ACTION_INTERNAL_STORAGE_SETTINGS;
            case "accessibility": return Settings.ACTION_ACCESSIBILITY_SETTINGS;
            case "date": return Settings.ACTION_DATE_SETTINGS;
            case "about": return Settings.ACTION_DEVICE_INFO_SETTINGS;
            default: return null;
        }
    }

    private static String key(String name) {
        return Normalizer.normalize(name, Normalizer.Form.NFKC).toLowerCase(Locale.ROOT).replaceAll("[\\s._-]", "");
    }

    private static Intent launcher(Activity activity, String name) {
        if (name.length() > 80 || name.trim().isEmpty()) return null;
        if ("calculator".equals(name)) return Intent.makeMainSelectorActivity(Intent.ACTION_MAIN,Intent.CATEGORY_APP_CALCULATOR);
        if ("browser".equals(name)) return Intent.makeMainSelectorActivity(Intent.ACTION_MAIN,Intent.CATEGORY_APP_BROWSER);
        if ("camera".equals(name)) return new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA);
        if ("files".equals(name)) return new Intent("android.intent.action.VIEW_DOWNLOADS");
        String label = key(name);
        Intent query = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
        Intent result = null;
        for (ResolveInfo item : activity.getPackageManager().queryIntentActivities(query, 0)) {
            if (!item.activityInfo.exported || activity.getPackageName().equals(item.activityInfo.packageName)) continue;
            if (!label.equals(key(item.loadLabel(activity.getPackageManager()).toString()))) continue;
            if (result != null) return null; // Don't guess between two installed apps with the same name.
            result = new Intent(query).setClassName(item.activityInfo.packageName, item.activityInfo.name)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        }
        return result;
    }

    private static boolean open(Activity activity, Intent intent) {
        if (intent == null) return false;
        try {
            activity.startActivity(intent);
            return true;
        } catch (ActivityNotFoundException | SecurityException ignored) { return false; }
    }

    static String execute(Activity activity, String origin, String action, String value) {
        if (origin == null || action == null || value == null || value.length() > 4000 || value.indexOf(0) >= 0) return "blocked";
        Uri source = Uri.parse(origin);
        if (!"https".equals(source.getScheme()) || !"localhost".equals(source.getHost()) ||
            source.getPort() != -1 || !activity.hasWindowFocus()) return "blocked";
        try {
            switch (action) {
                case "google":
                case "youtube": {
                    boolean google = action.equals("google");
                    Uri.Builder url = Uri.parse(google ? "https://www.google.com/" : "https://www.youtube.com/").buildUpon();
                    if (!value.trim().isEmpty()) {
                        url.path(google ? "/search" : "/results")
                           .appendQueryParameter(google ? "q" : "search_query", value.trim());
                    }
                    return open(activity, new Intent(Intent.ACTION_VIEW, url.build())) ? "opened" : "missing";
                }
                case "settings": {
                    String target = page(value);
                    if (target == null) return "missing";
                    if (open(activity,new Intent(target))) return "opened";
                    return open(activity,new Intent(Settings.ACTION_SETTINGS)) ? "general" : "missing";
                }
                case "note": {
                    Intent note = new Intent(CREATE_NOTE).setType("text/plain")
                        .putExtra("com.google.android.gms.actions.extra.TEXT", value)
                        .putExtra(Intent.EXTRA_TEXT, value);
                    if (open(activity,note)) return "opened";
                    if (value.isEmpty() && open(activity,new Intent("android.intent.action.CREATE_NOTE"))) return "opened";
                    return "editor";
                }
                case "notes": return "editor";
                case "app": return open(activity,launcher(activity,value)) ? "opened" : "missing";
                case "folder":
                    if ("downloads".equals(value)) return open(activity,launcher(activity,"files")) ? "opened" : "missing";
                    return "missing";
                default: return "missing";
            }
        } catch (RuntimeException ignored) { return "failed"; }
    }
}
