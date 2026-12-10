package com.qidu.reader;

import org.junit.Test;
import static org.junit.Assert.*;

public class SpeechTextTest {
    @Test public void chunksKeepEveryCharacterAndStopAtSentenceBoundaries() {
        String text = "第一章。晚风来了！灯还亮着？Good evening. 归家的人走过长街；故事在此继续。";
        StringBuilder joined = new StringBuilder(); int start = 0;
        while (start < text.length()) {
            int end = SpeechText.endOfChunk(text, start);
            assertTrue(end > start); assertTrue(end - start <= 180);
            joined.append(text, start, end); start = end;
        }
        assertEquals(text, joined.toString());
        assertEquals(4, SpeechText.endOfChunk(text, 0));
        assertEquals(4, SpeechText.sentenceStart(text, 6));
    }
    @Test public void longTextNeverSplitsASurrogatePairAndCanResume() {
        StringBuilder builder = new StringBuilder();
        for (int i = 0; i < 179; i++) builder.append('山');
        builder.append("🌙"); for (int i = 0; i < 200; i++) builder.append('海');
        String text = builder.toString();
        int first = SpeechText.endOfChunk(text, 0);
        assertEquals(179, first);
        assertEquals(179, SpeechText.sentenceStart(text, 180));
        assertFalse(Character.isLowSurrogate(text.charAt(first)));
        assertTrue(SpeechText.endOfChunk(text, first) > first);
    }
    @Test public void ssmlTreatsNovelTextAsTextAndPreservesRate() {
        String result = SpeechText.ssml("她说：<风 & 月>，\"停下\"。", "zh-CN-XiaoxiaoNeural", 1.25);
        assertTrue(result.contains("&lt;风 &amp; 月&gt;"));
        assertTrue(result.contains("&quot;停下&quot;"));
        assertTrue(result.contains("rate='+25%'"));
        assertFalse(result.contains("<风"));
    }
}
