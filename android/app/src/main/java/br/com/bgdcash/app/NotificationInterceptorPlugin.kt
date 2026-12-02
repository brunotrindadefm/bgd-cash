package br.com.bgdcash.app

import android.annotation.SuppressLint
import android.content.BroadcastReceiver
import android.content.ClipData
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.PowerManager
import android.provider.Settings
import androidx.core.app.NotificationManagerCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import androidx.work.WorkManager
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.CapacitorPlugin
import org.json.JSONObject
import java.io.File

@CapacitorPlugin(name = "NotificationInterceptor")
class NotificationInterceptorPlugin : Plugin() {

    private data class AppEntry(
        val packageName: String,
        val label: String,
        val isPreset: Boolean
    )

    private var prefs: BgdPreferences? = null
    private var receiverRegistered = false

    private fun preferences(): BgdPreferences {
        val existing = prefs
        if (existing != null) return existing
        val created = BgdPreferences(context.applicationContext)
        prefs = created
        return created
    }

    private val internalReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            when (intent?.action) {
                BgdNotificationListenerService.ACTION_NOTIFICATION_CAPTURED -> {
                    val id = intent.getStringExtra(BgdNotificationListenerService.EXTRA_ID) ?: return
                    val packageName = intent.getStringExtra(BgdNotificationListenerService.EXTRA_PACKAGE_NAME) ?: return
                    val appLabel = intent.getStringExtra(BgdNotificationListenerService.EXTRA_APP_LABEL) ?: packageName
                    val title = intent.getStringExtra(BgdNotificationListenerService.EXTRA_TITLE) ?: ""
                    val text = intent.getStringExtra(BgdNotificationListenerService.EXTRA_TEXT) ?: ""
                    val postedAt = intent.getLongExtra(
                        BgdNotificationListenerService.EXTRA_POSTED_AT,
                        System.currentTimeMillis()
                    )

                    val payload = JSObject().apply {
                        put("id", id)
                        put("packageName", packageName)
                        put("appLabel", appLabel)
                        put("title", title)
                        put("text", text)
                        put("postedAt", postedAt)
                    }
                    notifyListeners(EVENT_NOTIFICATION_CAPTURED, payload)
                }
                FirestoreSyncWorker.ACTION_STATUS_CHANGED -> {
                    notifyListeners(EVENT_STATUS_CHANGED, JSObject())
                }
            }
        }
    }

    override fun load() {
        super.load()
        val appContext = context.applicationContext
        prefs = BgdPreferences(appContext)

        if (!receiverRegistered) {
            val filter = IntentFilter().apply {
                addAction(BgdNotificationListenerService.ACTION_NOTIFICATION_CAPTURED)
                addAction(FirestoreSyncWorker.ACTION_STATUS_CHANGED)
            }
            ContextCompat.registerReceiver(
                appContext,
                internalReceiver,
                filter,
                ContextCompat.RECEIVER_NOT_EXPORTED
            )
            receiverRegistered = true
        }
    }

    override fun handleOnResume() {
        super.handleOnResume()
        notifyListeners(EVENT_STATUS_CHANGED, JSObject())
    }

    override fun handleOnDestroy() {
        if (receiverRegistered) {
            try {
                context.applicationContext.unregisterReceiver(internalReceiver)
            } catch (_: IllegalArgumentException) {
                // Receiver was already unregistered
            }
            receiverRegistered = false
        }
        super.handleOnDestroy()
    }

    @PluginMethod
    fun getStatus(call: PluginCall) {
        val appContext = context.applicationContext
        val notificationGranted = NotificationManagerCompat
            .getEnabledListenerPackages(appContext)
            .contains(appContext.packageName)

        val powerManager = appContext.getSystemService(Context.POWER_SERVICE) as? PowerManager
        val batteryIgnored =
            powerManager?.isIgnoringBatteryOptimizations(appContext.packageName) == true

        val captureEnabled = preferences().isCaptureEnabled()
        val hasAuthSession = preferences().hasAuthSession()
        val monitored = preferences().getMonitoredPackages().sorted()
        val lastCaptureAt = preferences().getLastCaptureAt()
        val lastSyncStatus = preferences().getLastSyncStatus()
        val lastSyncError = preferences().getLastSyncError()

        val result = JSObject().apply {
            put("isNativeAndroid", true)
            put("captureEnabled", captureEnabled)
            put("notificationAccessGranted", notificationGranted)
            put("batteryOptimizationIgnored", batteryIgnored)
            put("hasAuthSession", hasAuthSession)
            put("syncConfigured", hasAuthSession && captureEnabled)
            put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}".trim())
            put("appVersion", resolveAppVersion(appContext))
            put("monitoredPackages", JSArray(monitored))
            put("forwardedCount", preferences().getForwardedCount())
            put("pendingLocalCount", preferences().getPendingLocalCount())
            put("deadLetterCount", preferences().getDeadLetterCount())
            if (lastCaptureAt != null) {
                put("lastCaptureAt", lastCaptureAt)
            } else {
                put("lastCaptureAt", JSONObject.NULL)
            }
            put("lastSyncStatus", lastSyncStatus ?: JSONObject.NULL)
            put("lastSyncError", lastSyncError ?: JSONObject.NULL)
        }
        call.resolve(result)
    }

    @PluginMethod
    fun getInstalledApps(call: PluginCall) {
        val appContext = context.applicationContext
        val pm = appContext.packageManager
        val launcherIntent = Intent(Intent.ACTION_MAIN).apply {
            addCategory(Intent.CATEGORY_LAUNCHER)
        }

        val resolved = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(launcherIntent, PackageManager.ResolveInfoFlags.of(0))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(launcherIntent, 0)
        }

        val unique = LinkedHashMap<String, AppEntry>()
        for (info in resolved) {
            val pkg = info.activityInfo?.packageName ?: continue
            if (pkg == appContext.packageName || unique.containsKey(pkg)) continue
            val label = info.loadLabel(pm)?.toString()?.trim().orEmpty().ifEmpty { pkg }
            unique[pkg] = AppEntry(
                packageName = pkg,
                label = label,
                isPreset = BgdPreferences.KNOWN_BANK_PACKAGES.contains(pkg)
            )
        }

        val sorted = unique.values.sortedWith(
            compareByDescending<AppEntry> { it.isPreset }
                .thenBy { it.label.lowercase() }
        )

        val appsArray = JSArray()
        for (entry in sorted) {
            appsArray.put(
                JSObject().apply {
                    put("packageName", entry.packageName)
                    put("label", entry.label)
                    put("isPreset", entry.isPreset)
                }
            )
        }

        call.resolve(JSObject().put("apps", appsArray))
    }

    @PluginMethod
    fun setMonitoredPackages(call: PluginCall) {
        val packagesArray = call.getArray("packages")
        val next = mutableSetOf<String>()
        if (packagesArray != null) {
            for (i in 0 until packagesArray.length()) {
                val pkg = packagesArray.optString(i).trim()
                if (pkg.isNotEmpty()) {
                    next.add(pkg)
                }
            }
        }
        preferences().setMonitoredPackages(next)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun setCaptureEnabled(call: PluginCall) {
        val enabled = call.getBoolean("enabled")
        if (enabled == null) {
            call.reject("Missing required parameter: enabled")
            return
        }
        preferences().setCaptureEnabled(enabled)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun saveAuthSession(call: PluginCall) {
        val apiKey = call.getString("apiKey")?.trim().orEmpty()
        val projectId = call.getString("projectId")?.trim().orEmpty()
        val uid = call.getString("uid")?.trim().orEmpty()
        val refreshToken = call.getString("refreshToken")?.trim().orEmpty()

        val store = preferences()
        val saveResult = store.saveAuthSession(
            apiKey = apiKey,
            projectId = projectId,
            uid = uid,
            refreshToken = refreshToken
        )

        val appContext = context.applicationContext
        if (saveResult.accountSwitched) {
            WorkManager.getInstance(appContext).cancelAllWorkByTag(FirestoreSyncWorker.WORK_TAG)
            NotificationDeduplicator.clear()
        } else if (saveResult.saved && store.getDeadLetterCount() > 0) {
            FirestoreSyncWorker.replayDeadLetterQueue(appContext)
        }

        call.resolve(JSObject().put("ok", saveResult.saved))
    }

    @PluginMethod
    fun clearAuthSession(call: PluginCall) {
        val appContext = context.applicationContext
        preferences().clearAuthSession()
        NotificationDeduplicator.clear()
        WorkManager.getInstance(appContext).cancelAllWorkByTag(FirestoreSyncWorker.WORK_TAG)
        call.resolve(JSObject().put("ok", true))
    }

    @PluginMethod
    fun drainLocalQueue(call: PluginCall) {
        val items = preferences().drainLocalQueue()
        val array = JSArray()
        for (item in items) {
            array.put(
                JSObject().apply {
                    put("id", item.id)
                    put("packageName", item.packageName)
                    put("appLabel", item.appLabel)
                    put("title", item.title)
                    put("text", item.text)
                    put("postedAt", item.postedAt)
                }
            )
        }
        call.resolve(JSObject().put("items", array))
    }

    @PluginMethod
    fun replayDeadLetter(call: PluginCall) {
        val replayed = FirestoreSyncWorker.replayDeadLetterQueue(context.applicationContext)
        call.resolve(JSObject().put("replayed", replayed))
    }

    @PluginMethod
    fun openNotificationSettings(call: PluginCall) {
        val currentActivity = activity
        val appContext = context.applicationContext
        if (currentActivity == null) {
            call.reject("Activity unavailable")
            return
        }

        currentActivity.runOnUiThread {
            try {
                val intent = Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS).apply {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                        val component = ComponentName(
                            appContext,
                            BgdNotificationListenerService::class.java
                        ).flattenToString()
                        val args = Bundle().apply {
                            putString(":settings:fragment_args_key", component)
                        }
                        putExtra(":settings:fragment_args_key", component)
                        putExtra(":settings:show_fragment_args", args)
                    }
                }
                currentActivity.startActivity(intent)
            } catch (_: Exception) {
                try {
                    currentActivity.startActivity(Intent(Settings.ACTION_SETTINGS))
                } catch (_: Exception) {
                    // Ignore when system settings cannot be opened
                }
            }
        }
        call.resolve()
    }

    @SuppressLint("BatteryLife")
    @PluginMethod
    fun openBatterySettings(call: PluginCall) {
        val currentActivity = activity
        val appContext = context.applicationContext
        if (currentActivity == null) {
            call.reject("Activity unavailable")
            return
        }

        currentActivity.runOnUiThread {
            try {
                val directIntent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                    data = Uri.parse("package:${appContext.packageName}")
                }
                currentActivity.startActivity(directIntent)
            } catch (_: Exception) {
                try {
                    currentActivity.startActivity(
                        Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)
                    )
                } catch (_: Exception) {
                    try {
                        val appDetails = Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS).apply {
                            data = Uri.parse("package:${appContext.packageName}")
                        }
                        currentActivity.startActivity(appDetails)
                    } catch (_: Exception) {
                        // Ignore when settings activity cannot be opened
                    }
                }
            }
        }
        call.resolve()
    }

    @PluginMethod
    fun exportCsv(call: PluginCall) {
        val currentActivity = activity
        val appContext = context.applicationContext
        if (currentActivity == null) {
            call.resolve(JSObject().put("ok", false))
            return
        }

        val rawFilename = call.getString("filename") ?: "bgd-cash-extrato.csv"
        val csvContent = call.getString("content") ?: ""

        try {
            val safeName = rawFilename
                .replace(Regex("[^a-zA-Z0-9._-]"), "_")
                .trimStart('.')
                .ifBlank { "bgd-cash-extrato.csv" }
                .let { if (it.endsWith(".csv", ignoreCase = true)) it else "$it.csv" }

            val exportDir = File(appContext.cacheDir, "exports").apply { mkdirs() }
            val file = File(exportDir, safeName)
            file.writeText(csvContent, Charsets.UTF_8)

            val uri = FileProvider.getUriForFile(
                appContext,
                "${appContext.packageName}.fileprovider",
                file
            )

            currentActivity.runOnUiThread {
                try {
                    val shareIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/csv"
                        putExtra(Intent.EXTRA_STREAM, uri)
                        putExtra(Intent.EXTRA_SUBJECT, safeName)
                        clipData = ClipData.newRawUri(safeName, uri)
                        addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
                    }
                    currentActivity.startActivity(
                        Intent.createChooser(
                            shareIntent,
                            appContext.getString(R.string.share_csv_chooser)
                        )
                    )
                } catch (_: Exception) {
                    // Ignore chooser errors on devices with no share handlers
                }
            }

            call.resolve(JSObject().put("ok", true))
        } catch (_: Exception) {
            call.resolve(JSObject().put("ok", false))
        }
    }

    private fun resolveAppVersion(appContext: Context): String {
        val buildVersion = BuildConfig.VERSION_NAME
        if (buildVersion.isNotBlank()) return buildVersion
        return try {
            val packageInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                appContext.packageManager.getPackageInfo(
                    appContext.packageName,
                    PackageManager.PackageInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                appContext.packageManager.getPackageInfo(appContext.packageName, 0)
            }
            packageInfo.versionName ?: "1.0.0"
        } catch (_: Exception) {
            "1.0.0"
        }
    }

    companion object {
        private const val EVENT_NOTIFICATION_CAPTURED = "notificationCaptured"
        private const val EVENT_STATUS_CHANGED = "statusChanged"
    }
}
