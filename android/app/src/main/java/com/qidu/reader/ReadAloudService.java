package com.qidu.reader;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import com.getcapacitor.JSObject;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CopyOnWriteArraySet;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.function.Consumer;

/** Playback belongs to Android, so a suspended WebView cannot interrupt narration. */
public class ReadAloudService extends Service {
    static final String CHANNEL = "qidu-listening";
    static final int NOTIFICATION = 7301;
    private static ReadAloudService instance;
    static final CopyOnWriteArraySet<Consumer<JSObject>> observers = new CopyOnWriteArraySet<>();
    static boolean isRunning() { return instance != null; }
    static void stopSaved(Context context) {
        JSObject saved = snapshot(context); saved.put("status", "idle"); saved.put("message", "");
        new SpeechSettings(context).prefs.edit().putString("position", saved.toString()).apply();
        for (Consumer<JSObject> observer : observers) observer.accept(saved);
    }
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final AudioAttributes attributes = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
    private SpeechSettings settings;
    private SpeechBook book;
    private TextToSpeech tts;
    private boolean ttsReady;
    private MediaPlayer player;
    private File audioFile;
    private volatile HttpURLConnection connection;
    private MediaSession mediaSession;
    private AudioManager audioManager;
    private AudioFocusRequest focus;
    private PowerManager.WakeLock wakeLock;
    private String bookId = "", title = "栖读听书", status = "idle", message = "", snippet = "";
    private String provider = "local", utterance = "";
    private int chapter, offset, chunkEnd;
    private volatile int generation;
    private long clockStart = -1, sleepAt;
    private double seconds;
    private volatile boolean destroyed;
    private boolean hasFocus;

    static JSObject snapshot(Context context) {
        if (instance != null) return instance.state();
        SpeechSettings settings = new SpeechSettings(context);
        JSObject result;
        try { result = new JSObject(settings.prefs.getString("position", "{}")); }
        catch (Exception error) { result = new JSObject(); }
        // A killed process restores a bookmark, never an automatic playback session.
        String previousStatus = result.optString("status", "idle");
        if ("playing".equals(previousStatus) || "loading".equals(previousStatus)) { result.put("status", "paused"); result.put("message", ""); }
        result.put("sleepMinutes", 0);
        return result;
    }

    @Override public void onCreate() {
        super.onCreate(); instance = this; settings = new SpeechSettings(this);
        audioManager = (AudioManager) getSystemService(AUDIO_SERVICE);
        wakeLock = ((PowerManager) getSystemService(POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "qidu:listening");
        wakeLock.setReferenceCounted(false);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(attributes)
            .setWillPauseWhenDucked(true).setOnAudioFocusChangeListener(change -> {
                if (change < 0) { pause("其他声音正在播放，听书已暂停。"); }
            }, main).build();
        NotificationChannel channel = new NotificationChannel(CHANNEL, "栖读听书", NotificationManager.IMPORTANCE_LOW);
        channel.setSound(null, null);
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).createNotificationChannel(channel);
        mediaSession = new MediaSession(this, "QiduListening");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override public void onPlay() { resume(); }
            @Override public void onPause() { pause(""); }
            @Override public void onStop() { stop(); }
            @Override public void onSkipToNext() { skip(1); }
            @Override public void onSkipToPrevious() { skip(-1); }
        }, main);
        mediaSession.setActive(true);
        androidx.core.content.ContextCompat.registerReceiver(this, unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), androidx.core.content.ContextCompat.RECEIVER_NOT_EXPORTED);
        main.postDelayed(tick, 5000);
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) { stopSelf(); return START_NOT_STICKY; }
        // Foreground status must precede audio focus on recent Android versions.
        foreground();
        String action = intent.getStringExtra("action");
        if ("start".equals(action)) load(intent.getStringExtra("bookId"), intent.getIntExtra("chapter", 0), intent.getIntExtra("offset", 0));
        else if ("resume".equals(action) || "toggle".equals(action) && !active()) resume();
        else if ("pause".equals(action) || "toggle".equals(action)) pause("");
        else if ("next".equals(action)) skip(1);
        else if ("previous".equals(action)) skip(-1);
        else if ("sleep".equals(action)) {
            int minutes = intent.getIntExtra("minutes", 0);
            sleepAt = minutes > 0 ? SystemClock.elapsedRealtime() + Math.min(120, minutes) * 60000L : 0;
            emit();
        } else if ("apply".equals(action)) { if (active()) resume(); else emit(); }
        else if ("stop".equals(action)) stop();
        return START_NOT_STICKY;
    }

    private boolean active() { return "playing".equals(status) || "loading".equals(status); }
    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { if (active()) pause("耳机已断开，听书已暂停。"); }
    };
    private final Runnable tick = new Runnable() {
        @Override public void run() {
            if (destroyed) return;
            if (sleepAt > 0 && SystemClock.elapsedRealtime() >= sleepAt) { sleepAt = 0; pause("定时结束，听书已暂停。"); }
            else if (active()) { settle(); emit(); }
            main.postDelayed(this, 5000);
        }
    };

    private void load(String id, int targetChapter, int targetOffset) {
        cancelAudio(); releaseFocus(); sleepAt = 0;
        final int token = generation;
        status = "loading"; message = "正在打开书籍…"; emit();
        worker.execute(() -> {
            try {
                SpeechBook loaded = new SpeechBook(this, id == null ? "" : id);
                main.post(() -> {
                    if (destroyed || token != generation) return;
                    book = loaded; bookId = loaded.id; title = loaded.title;
                    chapter = Math.max(0, Math.min(targetChapter, loaded.size() - 1));
                    offset = SpeechText.sentenceStart(book.text(chapter), targetOffset);
                    seconds = settings.prefs.getFloat("time." + bookId, 0f);
                    resume();
                });
            } catch (Exception error) { main.post(() -> { if (token == generation && !destroyed) fail("这本书未能打开，请确认书籍仍在书架中。"); }); }
        });
    }

    private void resume() {
        if (book == null) {
            JSObject previous;
            try { previous = new JSObject(settings.prefs.getString("position", "{}")); }
            catch (Exception error) { previous = new JSObject(); }
            String id = previous.optString("bookId", "");
            if (id.isEmpty()) { fail("请先在阅读页选择一本书开始听。"); return; }
            load(id, previous.optInt("chapter", 0), previous.optInt("offset", 0)); return;
        }
        cancelAudio(); foreground();
        provider = settings.provider();
        if ("azure".equals(provider) && !settings.keySet()) { fail("请先配置在线语音服务，或切换到系统离线朗读。"); return; }
        hasFocus = audioManager.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        if (!hasFocus) { fail("暂时无法播放，请结束通话或其他占用声音的应用后重试。"); return; }
        wakeLock.acquire(2 * 60 * 60 * 1000L);
        message = ""; status = "loading"; emit();
        if ("azure".equals(provider)) playChunk();
        else if (ttsReady) startLocal();
        else if (tts == null) {
            tts = new TextToSpeech(getApplicationContext(), result -> main.post(() -> {
                if (destroyed) return;
                if (result != TextToSpeech.SUCCESS) { fail("手机的朗读引擎无法启动，请在系统设置中安装中文语音。"); return; }
                ttsReady = true;
                tts.setAudioAttributes(attributes);
                tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                    @Override public void onStart(String id) { main.post(() -> { if (id.equals(utterance) && active()) began(); }); }
                    @Override public void onDone(String id) { main.post(() -> { if (id.equals(utterance) && active()) completedChunk(); }); }
                    @Override public void onError(String id) { main.post(() -> { if (id.equals(utterance) && active()) fail("系统朗读失败，请检查中文离线语音包后重试。"); }); }
                });
                if (active() && "local".equals(provider)) startLocal();
            }));
            final TextToSpeech initializing = tts;
            main.postDelayed(() -> {
                if (!destroyed && tts == initializing && !ttsReady && active() && "local".equals(provider)) {
                    tts.shutdown(); tts = null;
                    fail("朗读引擎长时间未响应，请检查系统语音设置。");
                }
            }, 12000);
        }
    }

    private void startLocal() {
        Voice selected = null;
        if (tts.getVoices() != null) for (Voice voice : tts.getVoices()) {
            if (!"zh".equals(voice.getLocale().getLanguage()) || voice.isNetworkConnectionRequired() || voice.getFeatures() != null && voice.getFeatures().contains("notInstalled")) continue;
            if (selected == null || voice.getName().equals(settings.localVoice()) || !selected.getName().equals(settings.localVoice()) && voice.getQuality() > selected.getQuality()) selected = voice;
        }
        if (selected == null || tts.setVoice(selected) == TextToSpeech.ERROR) { fail("没有可用的中文离线音色。请在系统语音设置中安装中文语音包，或配置在线自然音色。"); return; }
        tts.setSpeechRate((float) settings.rate());
        playChunk();
    }

    private void playChunk() {
        if (destroyed || !active() || book == null) return;
        String text = book.text(chapter);
        while (offset >= text.length() || text.substring(offset).trim().isEmpty()) {
            if (chapter + 1 >= book.size()) { cancelAudio(); releaseFocus(); status = "completed"; message = "这本书已朗读完。"; emit(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); return; }
            chapter++; offset = 0; text = book.text(chapter);
        }
        chunkEnd = SpeechText.endOfChunk(text, offset);
        snippet = text.substring(offset, chunkEnd).trim();
        status = "loading"; utterance = generation + ":" + chapter + ":" + offset;
        emit();
        if ("local".equals(provider)) {
            if (tts.speak(snippet, TextToSpeech.QUEUE_FLUSH, null, utterance) == TextToSpeech.ERROR) fail("系统未能开始朗读，请检查语音包。");
        } else fetchCloud(snippet, generation);
    }

    private void fetchCloud(String text, int token) {
        String region = settings.region(), voice = settings.voice(); double rate = settings.rate();
        worker.execute(() -> {
            File downloaded = null; HttpURLConnection request = null;
            try {
                if (token != generation || destroyed) return;
                request = (HttpURLConnection) new URL("https://" + region + ".tts.speech.microsoft.com/cognitiveservices/v1").openConnection();
                connection = request;
                request.setInstanceFollowRedirects(false); request.setConnectTimeout(12000); request.setReadTimeout(25000);
                request.setRequestMethod("POST"); request.setDoOutput(true);
                request.setRequestProperty("Ocp-Apim-Subscription-Key", settings.apiKey());
                request.setRequestProperty("Content-Type", "application/ssml+xml; charset=utf-8");
                request.setRequestProperty("X-Microsoft-OutputFormat", "audio-24khz-48kbitrate-mono-mp3");
                request.setRequestProperty("User-Agent", "QiduReader");
                byte[] payload = SpeechText.ssml(text, voice, rate).getBytes(StandardCharsets.UTF_8);
                request.setFixedLengthStreamingMode(payload.length);
                try (java.io.OutputStream stream = request.getOutputStream()) { stream.write(payload); }
                int code = request.getResponseCode();
                if (code == 401 || code == 403) throw new SpeechFailure("在线服务验证失败，请检查访问密钥、服务地区和账户权限。");
                if (code == 429) throw new SpeechFailure("在线服务额度不足或请求过多，请稍后重试，或切换离线朗读。");
                if (code != 200) throw new SpeechFailure("在线服务暂时不可用，请检查地区和音色，或切换离线朗读。");
                downloaded = File.createTempFile("qidu-speech-", ".mp3", getCacheDir());
                try (InputStream input = request.getInputStream(); FileOutputStream output = new FileOutputStream(downloaded)) {
                    byte[] buffer = new byte[8192]; int count, total = 0;
                    while ((count = input.read(buffer)) != -1) {
                        if (token != generation || destroyed) throw new java.io.IOException("Cancelled");
                        total += count; if (total > 8 * 1024 * 1024) throw new SpeechFailure("在线声音文件过大，请切换离线朗读。");
                        output.write(buffer, 0, count);
                    }
                }
                final File file = downloaded; downloaded = null;
                main.post(() -> {
                    if (destroyed || token != generation || !active()) { file.delete(); return; }
                    try {
                        audioFile = file; player = new MediaPlayer();
                        player.setAudioAttributes(attributes); player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
                        player.setDataSource(file.getAbsolutePath());
                        player.setOnPreparedListener(ready -> { if (token == generation && active()) { ready.start(); began(); } });
                        player.setOnCompletionListener(done -> { if (token == generation && active()) { releasePlayer(); completedChunk(); } });
                        player.setOnErrorListener((failed, what, extra) -> { if (token == generation) fail("在线声音无法播放，请重试或切换离线朗读。"); return true; });
                        player.prepareAsync();
                    } catch (Exception error) { fail("在线声音未能播放，请重试。"); }
                });
            } catch (Exception error) {
                String detail = error instanceof SpeechFailure ? error.getMessage() : "在线朗读连接失败，请检查网络。已保留当前听书位置。";
                main.post(() -> { if (!destroyed && token == generation) fail(detail); });
            } finally {
                if (downloaded != null) downloaded.delete();
                if (request != null) request.disconnect();
                if (connection == request) connection = null;
            }
        });
    }

    private void began() { wakeLock.acquire(10 * 60 * 1000L); clockStart = SystemClock.elapsedRealtime(); status = "playing"; message = ""; emit(); }
    private void completedChunk() { settle(); clockStart = -1; offset = chunkEnd; playChunk(); }
    private void settle() {
        if (clockStart >= 0) { long now = SystemClock.elapsedRealtime(); seconds += Math.max(0, now - clockStart) / 1000.0; clockStart = now; }
    }
    private void releasePlayer() {
        if (player != null) { player.release(); player = null; }
        if (audioFile != null) { audioFile.delete(); audioFile = null; }
    }
    private void cancelAudio() {
        settle(); clockStart = -1; generation++; utterance = "";
        if (tts != null) tts.stop();
        releasePlayer();
        HttpURLConnection request = connection; connection = null;
        if (request != null) new Thread(request::disconnect, "qidu-cancel-speech").start();
    }
    private void releaseFocus() {
        if (hasFocus) { audioManager.abandonAudioFocusRequest(focus); hasFocus = false; }
        if (wakeLock.isHeld()) wakeLock.release();
    }
    private void pause(String reason) { cancelAudio(); releaseFocus(); status = "paused"; message = reason; emit(); }
    private void fail(String reason) { cancelAudio(); releaseFocus(); status = "error"; message = reason; emit(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
    private void stop() { cancelAudio(); releaseFocus(); sleepAt = 0; status = "idle"; message = ""; emit(); stopForeground(STOP_FOREGROUND_REMOVE); stopSelf(); }
    private void skip(int direction) {
        if (book == null) { resume(); return; }
        cancelAudio(); chapter = Math.max(0, Math.min(book.size() - 1, chapter + direction)); offset = 0; resume();
    }

    private JSObject state() {
        JSObject result = new JSObject();
        result.put("bookId", bookId); result.put("title", title); result.put("status", status); result.put("message", message);
        result.put("chapter", chapter); result.put("offset", offset); result.put("text", snippet);
        result.put("chapterTitle", book == null ? "" : book.chapterTitle(chapter));
        result.put("provider", provider); result.put("seconds", seconds); result.put("rate", settings.rate());
        result.put("sleepMinutes", sleepAt == 0 ? 0 : Math.max(0, (int) Math.ceil((sleepAt - SystemClock.elapsedRealtime()) / 60000.0)));
        return result;
    }
    private void emit() {
        JSObject result = state();
        if (!bookId.isEmpty()) settings.prefs.edit().putString("position", result.toString()).putFloat("time." + bookId, (float) seconds).apply();
        for (Consumer<JSObject> observer : observers) observer.accept(result);
        if (!destroyed) updateNotification();
    }
    private PendingIntent action(String command, int code) {
        return PendingIntent.getService(this, code, new Intent(this, ReadAloudService.class).putExtra("action", command), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
    private Notification notification() {
        boolean playing = active();
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(this, CHANNEL).setSmallIcon(R.drawable.ic_listening).setContentTitle(title)
            .setContentText(book == null ? "正在准备听书" : book.chapterTitle(chapter) + (playing ? " · 正在朗读" : " · 已暂停"))
            .setContentIntent(open).setOngoing(playing).setOnlyAlertOnce(true).setVisibility(Notification.VISIBILITY_PUBLIC)
            .setCategory(Notification.CATEGORY_TRANSPORT).setDeleteIntent(action("stop", 5))
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_previous, "上一章", action("previous", 1)).build())
            .addAction(new Notification.Action.Builder(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? "暂停" : "继续", action("toggle", 2)).build())
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_media_next, "下一章", action("next", 3)).build())
            .addAction(new Notification.Action.Builder(android.R.drawable.ic_menu_close_clear_cancel, "停止", action("stop", 4)).build())
            .setStyle(new Notification.MediaStyle().setMediaSession(mediaSession.getSessionToken()).setShowActionsInCompactView(0, 1, 2)).build();
    }
    private void foreground() {
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTIFICATION, notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        else startForeground(NOTIFICATION, notification());
    }
    @android.annotation.SuppressLint({"MissingPermission", "NotificationPermission"}) // Media-session notifications are exempt from notification permission.
    private void updateNotification() {
        mediaSession.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, book == null ? "栖读听书" : book.chapterTitle(chapter)).build());
        int playback = "playing".equals(status) ? PlaybackState.STATE_PLAYING : "loading".equals(status) ? PlaybackState.STATE_BUFFERING : "completed".equals(status) || "idle".equals(status) ? PlaybackState.STATE_STOPPED : PlaybackState.STATE_PAUSED;
        mediaSession.setPlaybackState(new PlaybackState.Builder().setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS)
            .setState(playback, PlaybackState.PLAYBACK_POSITION_UNKNOWN, (float) settings.rate()).build());
        ((NotificationManager) getSystemService(NOTIFICATION_SERVICE)).notify(NOTIFICATION, notification());
    }
    @Override public void onDestroy() {
        cancelAudio(); releaseFocus();
        if (active()) { status = "paused"; message = ""; }
        destroyed = true; emit(); instance = null;
        main.removeCallbacksAndMessages(null); unregisterReceiver(unplugged);
        if (tts != null) { tts.shutdown(); tts = null; }
        mediaSession.release(); worker.shutdownNow(); stopForeground(STOP_FOREGROUND_REMOVE);
        super.onDestroy();
    }
    @Override public IBinder onBind(Intent intent) { return null; }
    private static final class SpeechFailure extends Exception { SpeechFailure(String message) { super(message); } }
}
