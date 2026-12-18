package com.cd38.control.conductor;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        /* El puente del arranque solo (retomar el GPS al prender el celular). Se registra antes de abrir la pantalla. */
        registerPlugin(ArranquePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
