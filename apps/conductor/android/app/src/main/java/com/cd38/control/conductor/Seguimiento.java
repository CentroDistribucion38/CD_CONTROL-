package com.cd38.control.conductor;

import android.Manifest;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.os.Build;

/**
 * LO QUE EL CELULAR RECUERDA DEL SEGUIMIENTO, para retomarlo solo al prenderse.
 * La pantalla de CONTROL lo guarda al empezar a compartir (la dirección de envío con su clave y la placa) y lo borra
 * cuando el conductor lo para a propósito. Si el celular se apaga con el seguimiento activo, al prender se retoma.
 */
final class Seguimiento {
    private static final String PREFS = "control_arranque";
    private Seguimiento() {}

    private static SharedPreferences prefs(Context c) { return c.getSharedPreferences(PREFS, Context.MODE_PRIVATE); }

    static void recordar(Context c, String url, String placa) {
        prefs(c).edit().putString("url", url).putString("placa", placa == null ? "" : placa).apply();
    }
    static void olvidar(Context c) { prefs(c).edit().clear().apply(); }
    static String url(Context c) { return prefs(c).getString("url", null); }
    static String placa(Context c) { return prefs(c).getString("placa", ""); }

    static boolean tieneUbicacion(Context c) {
        return c.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
            || c.checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
    /** «Permitir todo el tiempo»: sin esto Android no deja arrancar el GPS al prender (Android 10 en adelante). */
    static boolean tieneTodoElTiempo(Context c) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) return tieneUbicacion(c);
        return c.checkSelfPermission(Manifest.permission.ACCESS_BACKGROUND_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }
}
