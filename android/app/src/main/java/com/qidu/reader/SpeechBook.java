package com.qidu.reader;

import android.content.Context;
import android.text.Html;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import org.json.JSONArray;
import org.json.JSONObject;

final class SpeechBook {
    final String id;
    final String title;
    private final JSONArray chapters;
    private int cachedChapter = -1;
    private String cachedText = "";
    SpeechBook(Context context, String id) throws Exception {
        if (!id.matches("[a-zA-Z0-9-]+")) throw new IllegalArgumentException("无效的书籍。");
        File file = new File(context.getFilesDir(), "qidu/books/" + id + ".json");
        if (!file.isFile() || file.length() > 100L * 1024 * 1024) throw new IllegalArgumentException("这本书无法打开，请重新导入。");
        JSONObject book = new JSONObject(new String(Files.readAllBytes(file.toPath()), StandardCharsets.UTF_8));
        this.id = id; title = book.optString("title", "栖读听书"); chapters = book.getJSONArray("chapters");
        if (chapters.length() == 0) throw new IllegalArgumentException("这本书没有可朗读的章节。");
    }
    int size() { return chapters.length(); }
    String chapterTitle(int chapter) { return chapters.optJSONObject(chapter).optString("title", "正文"); }
    String text(int chapter) {
        if (cachedChapter != chapter) {
            String html = chapters.optJSONObject(chapter).optString("html", "");
            cachedText = Html.fromHtml(html, Html.FROM_HTML_MODE_LEGACY).toString().replace('\uFFFC', ' ')
                .replaceAll("[\\s\\p{Z}]+", " ").trim();
            cachedChapter = chapter;
        }
        return cachedText;
    }
}
