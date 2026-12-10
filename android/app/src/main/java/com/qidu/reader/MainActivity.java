package com.qidu.reader;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(ReaderScreenPlugin.class);
        registerPlugin(ReadAloudPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
