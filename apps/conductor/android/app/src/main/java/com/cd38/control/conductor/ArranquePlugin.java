package com.cd38.control.conductor;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * EL PUENTE ENTRE LA PANTALLA DE CONTROL Y EL ARRANQUE SOLO.
 *   recordar({url, placa}) → al empezar a compartir: si el celular se apaga, al prender se retoma solo.
 *   olvidar()              → el conductor lo paró a propósito: ya no se retoma.
 *   pararRespaldo()        → la pantalla ya lleva su propio seguimiento: se apaga el que arrancó al prender.
 *   estado()               → {recordado, todoElTiempo}: sin «Permitir todo el tiempo» Android no deja retomarlo al prender.
 *   ajustes()              → abre los ajustes de la app para dar «Permitir todo el tiempo».
 */
@CapacitorPlugin(name = "Arranque")
public class ArranquePlugin extends Plugin {
    private JSObject estado() {
        JSObject o = new JSObject();
        o.put("recordado", Seguimiento.url(getContext()) != null);
        o.put("todoElTiempo", Seguimiento.tieneTodoElTiempo(getContext()));
        return o;
    }

    @PluginMethod
    public void recordar(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) { call.reject("Falta la dirección de envío."); return; }
        Seguimiento.recordar(getContext(), url, call.getString("placa", ""));
        call.resolve(estado());
    }

    @PluginMethod
    public void olvidar(PluginCall call) {
        Seguimiento.olvidar(getContext());
        getContext().stopService(new Intent(getContext(), RespaldoGps.class));
        call.resolve(estado());
    }

    @PluginMethod
    public void pararRespaldo(PluginCall call) {
        getContext().stopService(new Intent(getContext(), RespaldoGps.class));
        call.resolve(estado());
    }

    @PluginMethod
    public void estado(PluginCall call) { call.resolve(estado()); }

    @PluginMethod
    public void ajustes(PluginCall call) {
        Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }
}
