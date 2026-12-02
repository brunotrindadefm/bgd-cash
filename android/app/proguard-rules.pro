# Preserve Capacitor plugins and annotations
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * extends com.getcapacitor.Plugin {
    @com.getcapacitor.PluginMethod <methods>;
    @com.getcapacitor.annotation.ActivityCallback <methods>;
    @com.getcapacitor.annotation.PermissionCallback <methods>;
}
-keep class com.getcapacitor.** { *; }

# Preserve BGD Cash Capacitor Plugin
-keep class br.com.bgdcash.app.NotificationInterceptorPlugin { *; }

# Preserve NotificationListenerService
-keep class br.com.bgdcash.app.BgdNotificationListenerService { *; }

# Preserve WorkManager CoroutineWorker constructor
-keep class br.com.bgdcash.app.FirestoreSyncWorker { *; }

# Preserve internal data models
-keep class br.com.bgdcash.app.CapturedNotification { *; }
-keep class br.com.bgdcash.app.FirebaseAuthSession { *; }
-keep class br.com.bgdcash.app.SaveSessionResult { *; }
