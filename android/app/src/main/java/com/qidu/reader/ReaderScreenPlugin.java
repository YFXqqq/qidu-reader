package com.qidu.reader;

import android.graphics.Color;
import android.os.Build;
import android.view.Window;
import android.view.WindowManager;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "ReaderScreen")
public class ReaderScreenPlugin extends Plugin {
    @PluginMethod
    public void setReading(PluginCall call) {
        final boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            if (enabled) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            call.resolve();
        });
    }

    @SuppressWarnings("deprecation")
    @PluginMethod
    public void setBackground(PluginCall call) {
        final String color = call.getString("color", "#f7f5ef");
        final int parsed;
        try { parsed = Color.parseColor(color); }
        catch (IllegalArgumentException error) { call.reject("无效的阅读背景色。"); return; }
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            window.getDecorView().setBackgroundColor(parsed);
            window.setStatusBarColor(parsed);
            window.setNavigationBarColor(Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1 ? parsed : Color.rgb(104, 65, 45));
            call.resolve();
        });
    }
}
