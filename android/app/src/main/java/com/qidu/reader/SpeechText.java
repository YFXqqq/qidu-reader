package com.qidu.reader;

/** Offsets are UTF-16 indices, shared with the web reader and Android TTS. */
final class SpeechText {
    static int endOfChunk(String text, int start) {
        int limit = Math.min(text.length(), start + 180);
        for (int i = start; i < limit; i++) {
            char ch = text.charAt(i);
            if ("。！？!?；;\n".indexOf(ch) >= 0 || (ch == '.' && (i + 1 == text.length() || Character.isWhitespace(text.charAt(i + 1))))) return i + 1;
        }
        if (limit < text.length() && Character.isHighSurrogate(text.charAt(limit - 1))) limit--;
        return limit;
    }

    static int sentenceStart(String text, int offset) {
        int start = 0;
        int bounded = Math.max(0, Math.min(offset, Math.max(0, text.length() - 1)));
        while (start < text.length()) {
            int end = endOfChunk(text, start);
            if (end > bounded) return start;
            start = end;
        }
        return 0;
    }

    static String escapeXML(String text) {
        return text.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace("\"", "&quot;").replace("'", "&apos;");
    }

    static String ssml(String text, String voice, double rate) {
        int percent = (int) Math.round((rate - 1) * 100);
        return "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='zh-CN'><voice name='"
            + escapeXML(voice) + "'><prosody rate='" + (percent >= 0 ? "+" : "") + percent + "%'>"
            + escapeXML(text) + "</prosody></voice></speak>";
    }
}
