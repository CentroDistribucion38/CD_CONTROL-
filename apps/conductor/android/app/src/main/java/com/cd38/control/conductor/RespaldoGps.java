package com.cd38.control.conductor;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.Looper;

import org.json.JSONObject;

import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * EL GPS QUE SE RETOMA SOLO AL PRENDER EL CELULAR.
 * Corre como servicio en primer plano (aviso fijo «CONTROL está siguiendo el viaje») y manda la posición cada ~8 s a la
 * misma entrada del GPS de CONTROL que usa la app (la dirección con su clave), sin abrir la pantalla. Cuando el
 * conductor abre la app y la pantalla retoma su propio seguimiento, este se apaga para no mandar dos veces.
 */
public class RespaldoGps extends Service implements LocationListener {
    private static final String CANAL = "seguimiento_control";
    private static final int AVISO = 3801;
    private static final long CADA_MS = 8000;
    private static final float PRECISION_MAX_M = 50f;

    private LocationManager lm;
    private long ultimo = 0;
    private final ExecutorService red = Executors.newSingleThreadExecutor();

    @Override
    public void onCreate() {
        super.onCreate();
        Notification n = aviso();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) startForeground(AVISO, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION);
        else startForeground(AVISO, n);
        lm = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
        try {
            if (lm != null && lm.getAllProviders().contains(LocationManager.GPS_PROVIDER))
                lm.requestLocationUpdates(LocationManager.GPS_PROVIDER, CADA_MS, 0f, this, Looper.getMainLooper());
            if (lm != null && lm.getAllProviders().contains(LocationManager.NETWORK_PROVIDER))
                lm.requestLocationUpdates(LocationManager.NETWORK_PROVIDER, 15000, 0f, this, Looper.getMainLooper());
        } catch (SecurityException | IllegalArgumentException e) {
            stopSelf();
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (Seguimiento.url(this) == null) { stopSelf(); return START_NOT_STICKY; }
        return START_STICKY;
    }

    private Notification aviso() {
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && nm != null && nm.getNotificationChannel(CANAL) == null) {
            NotificationChannel ch = new NotificationChannel(CANAL, "Seguimiento del viaje", NotificationManager.IMPORTANCE_LOW);
            ch.setDescription("Aviso fijo mientras CONTROL manda la ubicación del vehículo");
            nm.createNotificationChannel(ch);
        }
        Intent abrir = new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(this, 0, abrir, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        String placa = Seguimiento.placa(this);
        Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O ? new Notification.Builder(this, CANAL) : new Notification.Builder(this);
        return b.setSmallIcon(android.R.drawable.ic_menu_mylocation)
            .setContentTitle("CONTROL está siguiendo el viaje")
            .setContentText((placa.isEmpty() ? "" : "Vehículo " + placa + " · ") + "se retomó solo al prender el celular")
            .setContentIntent(pi)
            .setOngoing(true)
            .build();
    }

    @Override
    public void onLocationChanged(Location l) {
        long ahora = System.currentTimeMillis();
        if (ahora - ultimo < CADA_MS - 1000) return;
        if (l.hasAccuracy() && l.getAccuracy() > PRECISION_MAX_M) return;   /* con más error no se sabe en qué zona está */
        ultimo = ahora;
        final String url = Seguimiento.url(this), placa = Seguimiento.placa(this);
        if (url == null) { stopSelf(); return; }
        red.execute(() -> enviar(url, placa, l));
    }

    /** El mismo formato que manda la app desde la pantalla: device_id + location (timestamp y coords). */
    private void enviar(String url, String placa, Location l) {
        HttpURLConnection cx = null;
        try {
            SimpleDateFormat iso = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            iso.setTimeZone(TimeZone.getTimeZone("UTC"));
            JSONObject coords = new JSONObject()
                .put("latitude", l.getLatitude()).put("longitude", l.getLongitude())
                .put("accuracy", l.hasAccuracy() ? l.getAccuracy() : -1)
                .put("speed", l.hasSpeed() ? l.getSpeed() : -1)
                .put("heading", l.hasBearing() ? l.getBearing() : -1);
            JSONObject cuerpo = new JSONObject().put("device_id", placa)
                .put("location", new JSONObject().put("timestamp", iso.format(new Date(l.getTime() > 0 ? l.getTime() : System.currentTimeMillis()))).put("coords", coords));
            byte[] datos = cuerpo.toString().getBytes(StandardCharsets.UTF_8);
            cx = (HttpURLConnection) new URL(url).openConnection();
            cx.setRequestMethod("POST");
            cx.setConnectTimeout(15000);
            cx.setReadTimeout(15000);
            cx.setDoOutput(true);
            cx.setRequestProperty("Content-Type", "application/json");
            try (OutputStream o = cx.getOutputStream()) { o.write(datos); }
            cx.getResponseCode();
        } catch (Exception e) {
            /* Sin internet: la siguiente lectura vuelve a intentar. */
        } finally {
            if (cx != null) cx.disconnect();
        }
    }

    /* En Android viejo (antes de 11) estos métodos son obligatorios. */
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onProviderDisabled(String provider) {}

    @Override
    public void onDestroy() {
        if (lm != null) { try { lm.removeUpdates(this); } catch (Exception e) { /* nada */ } }
        red.shutdownNow();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
