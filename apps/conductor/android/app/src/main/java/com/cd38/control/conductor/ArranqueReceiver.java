package com.cd38.control.conductor;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/**
 * AL PRENDER EL CELULAR (o al instalar una versión nueva de la app): si el vehículo estaba compartiendo la ubicación,
 * el GPS se retoma solo, sin abrir la app. Android permite arrancar el seguimiento desde aquí (BOOT_COMPLETED), siempre
 * que la app tenga la ubicación en «Permitir todo el tiempo».
 */
public class ArranqueReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        String a = i == null ? null : i.getAction();
        if (a == null) return;
        boolean es = Intent.ACTION_BOOT_COMPLETED.equals(a) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(a)
            || "android.intent.action.QUICKBOOT_POWERON".equals(a) || "com.htc.intent.action.QUICKBOOT_POWERON".equals(a);
        if (!es) return;
        if (Seguimiento.url(c) == null || !Seguimiento.tieneUbicacion(c) || !Seguimiento.tieneTodoElTiempo(c)) return;
        Intent s = new Intent(c, RespaldoGps.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) c.startForegroundService(s); else c.startService(s);
        } catch (Exception e) {
            /* Si el sistema no lo deja (permiso quitado, ahorro extremo), se retoma la próxima vez que se abra la app. */
        }
    }
}
