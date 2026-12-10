package com.qidu.reader;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.JSObject;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.Arrays;
import java.util.List;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

final class SpeechSettings {
    static final List<String> CLOUD_VOICES = Arrays.asList("zh-CN-XiaoxiaoNeural", "zh-CN-YunxiNeural", "zh-CN-XiaoyiNeural", "zh-CN-YunyangNeural");
    final SharedPreferences prefs;
    SpeechSettings(Context context) { prefs = context.getSharedPreferences("qidu-speech", Context.MODE_PRIVATE); }
    String provider() { return prefs.getString("provider", "local"); }
    String region() { return prefs.getString("region", "eastasia"); }
    String voice() { return prefs.getString("voice", "zh-CN-XiaoxiaoNeural"); }
    String localVoice() { return prefs.getString("localVoice", ""); }
    double rate() { return prefs.getFloat("rate", 1f); }
    boolean keySet() { return prefs.contains("secret"); }
    JSObject json() {
        JSObject result = new JSObject();
        result.put("provider", provider()); result.put("region", region()); result.put("voice", voice());
        result.put("localVoice", localVoice()); result.put("rate", rate()); result.put("keySet", keySet());
        return result;
    }
    void save(JSObject input) throws Exception {
        String provider = input.getString("provider", provider());
        String region = input.getString("region", region()).trim().toLowerCase(java.util.Locale.ROOT);
        String voice = input.getString("voice", voice());
        double rate = input.optDouble("rate", rate());
        if (!Arrays.asList("local", "azure").contains(provider) || !region.matches("[a-z][a-z0-9-]{1,39}") || !CLOUD_VOICES.contains(voice) || !Double.isFinite(rate) || rate < 0.5 || rate > 2) throw new IllegalArgumentException("请检查音色、语速与服务地区。");
        SharedPreferences.Editor editor = prefs.edit().putString("provider", provider).putString("region", region).putString("voice", voice)
            .putString("localVoice", input.getString("localVoice", localVoice())).putFloat("rate", (float) rate);
        String key = input.getString("apiKey", "").trim();
        if (input.optBoolean("clearKey", false)) editor.remove("secret").remove("secretIV");
        else if (!key.isEmpty()) {
            if (key.length() > 2048 || key.contains("\n") || key.contains("\r")) throw new IllegalArgumentException("访问密钥格式无效。");
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, encryptionKey());
            editor.putString("secret", Base64.encodeToString(cipher.doFinal(key.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP));
            editor.putString("secretIV", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP));
        }
        if (!editor.commit()) throw new IllegalStateException("听书设置保存失败，请检查可用空间。");
    }
    String apiKey() throws Exception {
        if (!keySet()) throw new IllegalStateException("请先填写在线语音服务的访问密钥。");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, encryptionKey(), new GCMParameterSpec(128, Base64.decode(prefs.getString("secretIV", ""), Base64.NO_WRAP)));
        return new String(cipher.doFinal(Base64.decode(prefs.getString("secret", ""), Base64.NO_WRAP)), StandardCharsets.UTF_8);
    }
    private SecretKey encryptionKey() throws Exception {
        KeyStore store = KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        String alias = "qidu-speech-azure";
        if (store.containsAlias(alias)) return (SecretKey) store.getKey(alias, null);
        KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        generator.init(new KeyGenParameterSpec.Builder(alias, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return generator.generateKey();
    }
}
