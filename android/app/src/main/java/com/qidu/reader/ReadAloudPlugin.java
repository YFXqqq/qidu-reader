package com.qidu.reader;

import android.content.Intent;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.Voice;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.function.Consumer;

@CapacitorPlugin(name = "ReadAloud")
public class ReadAloudPlugin extends Plugin {
    private final Consumer<JSObject> observer = state -> notifyListeners("speechState", state);
    @Override public void load() { ReadAloudService.observers.add(observer); }
    @Override protected void handleOnDestroy() { ReadAloudService.observers.remove(observer); }
    @PluginMethod public void getState(PluginCall call) {
        getActivity().runOnUiThread(() -> call.resolve(ReadAloudService.snapshot(getContext())));
    }
    @PluginMethod public void getConfig(PluginCall call) { call.resolve(new SpeechSettings(getContext()).json()); }
    @PluginMethod public void saveConfig(PluginCall call) {
        try {
            SpeechSettings settings = new SpeechSettings(getContext()); settings.save(call.getData()); call.resolve(settings.json());
        } catch (IllegalArgumentException error) { call.reject(error.getMessage()); }
        catch (Exception error) { call.reject("语音设置保存失败，请检查设备存储后重试。"); }
    }
    @PluginMethod public void command(PluginCall call) {
        String action = call.getString("action", "");
        if (!java.util.Arrays.asList("start", "resume", "pause", "stop", "next", "previous", "sleep", "apply").contains(action)) { call.reject("无效的听书操作。"); return; }
        if ("start".equals(action) && !call.getString("bookId", "").matches("[a-zA-Z0-9-]+")) { call.reject("请先选择一本书。"); return; }
        getActivity().runOnUiThread(() -> {
            try {
                if (!ReadAloudService.isRunning() && java.util.Arrays.asList("pause", "stop", "sleep", "apply").contains(action)) {
                    if ("stop".equals(action)) ReadAloudService.stopSaved(getContext());
                    call.resolve(); return;
                }
                Intent intent = new Intent(getContext(), ReadAloudService.class).putExtra("action", action)
                    .putExtra("bookId", call.getString("bookId", "")).putExtra("chapter", call.getInt("chapter", 0))
                    .putExtra("offset", call.getInt("offset", 0)).putExtra("minutes", call.getInt("minutes", 0));
                getContext().startForegroundService(intent); call.resolve();
            } catch (Exception error) { call.reject("请回到栖读前台后再开始听书。"); }
        });
    }
    @PluginMethod public void getVoices(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            final TextToSpeech[] engine = new TextToSpeech[1];
            final boolean[] finished = { false };
            Handler main = new Handler(Looper.getMainLooper());
            Runnable timeout = () -> {
                if (finished[0]) return;
                finished[0] = true; if (engine[0] != null) engine[0].shutdown();
                call.resolve(new JSObject().put("voices", new JSArray()));
            };
            main.postDelayed(timeout, 10000);
            engine[0] = new TextToSpeech(getContext().getApplicationContext(), code -> main.post(() -> {
                if (finished[0]) return;
                finished[0] = true; main.removeCallbacks(timeout);
                JSArray voices = new JSArray();
                if (code == TextToSpeech.SUCCESS && engine[0] != null && engine[0].getVoices() != null) for (Voice voice : engine[0].getVoices()) {
                    if (!"zh".equals(voice.getLocale().getLanguage()) || voice.isNetworkConnectionRequired() || voice.getFeatures() != null && voice.getFeatures().contains("notInstalled")) continue;
                    JSObject item = new JSObject(); item.put("id", voice.getName()); item.put("name", voice.getName()); voices.put(item);
                }
                if (engine[0] != null) engine[0].shutdown();
                JSObject result = new JSObject(); result.put("voices", voices); call.resolve(result);
            }));
        });
    }
    @PluginMethod public void openVoiceSettings(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try { getActivity().startActivity(new Intent("com.android.settings.TTS_SETTINGS")); call.resolve(); }
            catch (Exception error) {
                try { getActivity().startActivity(new Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS)); call.resolve(); }
                catch (Exception unavailable) { call.reject("请打开手机设置，搜索“文字转语音”或“语音合成”来安装中文语音。"); }
            }
        });
    }
}
