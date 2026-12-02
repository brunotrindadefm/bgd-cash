package br.com.bgdcash.app

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import java.security.MessageDigest
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class CapturedNotification(
    val id: String,
    val packageName: String,
    val appLabel: String,
    val title: String,
    val text: String,
    val postedAt: Long
)

data class FirebaseAuthSession(
    val apiKey: String,
    val projectId: String,
    val uid: String,
    val refreshToken: String
)

data class SaveSessionResult(
    val saved: Boolean,
    val accountSwitched: Boolean
)

class BgdPreferences(context: Context) {

    private val appContext = context.applicationContext
    private val prefs = appContext.getSharedPreferences(
        PREFS_NAME,
        Context.MODE_PRIVATE
    )

    fun getSessionEpoch(): Long = prefs.getLong(KEY_SESSION_EPOCH, 1L)

    fun isSessionCleared(): Boolean = prefs.getBoolean(KEY_SESSION_CLEARED, false)

    fun getAuthSession(): FirebaseAuthSession? {
        synchronized(stateLock) {
            if (isSessionCleared()) {
                return null
            }

            val projectId = prefs.getString(KEY_FIREBASE_PROJECT_ID, null)?.trim().orEmpty()
            val uid = prefs.getString(KEY_FIREBASE_UID, null)?.trim().orEmpty()
            val apiKey = readSecretLocked(KEY_FIREBASE_API_KEY_ENC, KEY_FIREBASE_API_KEY_FALLBACK)
            val refreshToken = readSecretLocked(
                KEY_FIREBASE_REFRESH_TOKEN_ENC,
                KEY_FIREBASE_REFRESH_TOKEN_FALLBACK
            )

            if (apiKey.isEmpty() || projectId.isEmpty() || uid.isEmpty() || refreshToken.isEmpty()) {
                return null
            }

            return FirebaseAuthSession(
                apiKey = apiKey,
                projectId = projectId,
                uid = uid,
                refreshToken = refreshToken
            )
        }
    }

    fun hasAuthSession(): Boolean = getAuthSession() != null

    fun saveAuthSession(
        apiKey: String,
        projectId: String,
        uid: String,
        refreshToken: String
    ): SaveSessionResult {
        val cleanApiKey = apiKey.trim()
        val cleanProjectId = projectId.trim()
        val cleanUid = uid.trim()
        val cleanRefreshToken = refreshToken.trim()

        if (
            cleanApiKey.isEmpty() ||
            cleanProjectId.isEmpty() ||
            cleanUid.isEmpty() ||
            cleanRefreshToken.isEmpty()
        ) {
            return SaveSessionResult(saved = false, accountSwitched = false)
        }

        synchronized(stateLock) {
            val previousUid = prefs.getString(KEY_FIREBASE_UID, null)?.trim().orEmpty()
            val previousProjectId = prefs.getString(KEY_FIREBASE_PROJECT_ID, null)?.trim().orEmpty()
            val accountSwitched =
                (previousUid.isNotEmpty() && previousUid != cleanUid) ||
                    (previousProjectId.isNotEmpty() && previousProjectId != cleanProjectId)

            val encryptedRefresh = encryptWithKeystore(cleanRefreshToken)
            val encryptedApiKey = encryptWithKeystore(cleanApiKey)

            val editor = prefs.edit()
                .putString(KEY_FIREBASE_PROJECT_ID, cleanProjectId)
                .putString(KEY_FIREBASE_UID, cleanUid)
                .putBoolean(KEY_SESSION_CLEARED, false)

            if (encryptedRefresh != null) {
                editor
                    .putString(KEY_FIREBASE_REFRESH_TOKEN_ENC, encryptedRefresh)
                    .remove(KEY_FIREBASE_REFRESH_TOKEN_FALLBACK)
            } else {
                // Fallback only if Android Keystore is unavailable on a broken ROM
                editor
                    .putString(KEY_FIREBASE_REFRESH_TOKEN_FALLBACK, cleanRefreshToken)
                    .remove(KEY_FIREBASE_REFRESH_TOKEN_ENC)
            }

            if (encryptedApiKey != null) {
                editor
                    .putString(KEY_FIREBASE_API_KEY_ENC, encryptedApiKey)
                    .remove(KEY_FIREBASE_API_KEY_FALLBACK)
            } else {
                editor
                    .putString(KEY_FIREBASE_API_KEY_FALLBACK, cleanApiKey)
                    .remove(KEY_FIREBASE_API_KEY_ENC)
            }

            if (accountSwitched) {
                editor
                    .putLong(KEY_SESSION_EPOCH, getSessionEpoch() + 1L)
                    .remove(KEY_PENDING_LOCAL_QUEUE)
                    .remove(KEY_DEAD_LETTER_QUEUE)
                    .remove(KEY_FORWARDED_COUNT)
                    .remove(KEY_LAST_CAPTURE_AT)
                    .remove(KEY_LAST_SYNC_STATUS)
                    .remove(KEY_LAST_SYNC_ERROR)
            }

            editor.commit()

            if (accountSwitched) {
                clearCachedExports()
            }

            return SaveSessionResult(saved = true, accountSwitched = accountSwitched)
        }
    }

    fun updateRotatedRefreshToken(newRefreshToken: String, expectedEpoch: Long): Boolean {
        val cleanToken = newRefreshToken.trim()
        if (cleanToken.isEmpty()) return false

        synchronized(stateLock) {
            if (getSessionEpoch() != expectedEpoch || isSessionCleared() || !hasAuthSession()) {
                return false
            }

            val encrypted = encryptWithKeystore(cleanToken)
            val editor = prefs.edit()
            if (encrypted != null) {
                editor
                    .putString(KEY_FIREBASE_REFRESH_TOKEN_ENC, encrypted)
                    .remove(KEY_FIREBASE_REFRESH_TOKEN_FALLBACK)
            } else {
                editor
                    .putString(KEY_FIREBASE_REFRESH_TOKEN_FALLBACK, cleanToken)
                    .remove(KEY_FIREBASE_REFRESH_TOKEN_ENC)
            }
            return editor.commit()
        }
    }

    fun clearAuthSession() {
        synchronized(stateLock) {
            val nextEpoch = getSessionEpoch() + 1L
            prefs.edit()
                .putLong(KEY_SESSION_EPOCH, nextEpoch)
                .putBoolean(KEY_SESSION_CLEARED, true)
                .remove(KEY_FIREBASE_API_KEY_ENC)
                .remove(KEY_FIREBASE_API_KEY_FALLBACK)
                .remove(KEY_FIREBASE_REFRESH_TOKEN_ENC)
                .remove(KEY_FIREBASE_REFRESH_TOKEN_FALLBACK)
                .remove(KEY_FIREBASE_PROJECT_ID)
                .remove(KEY_FIREBASE_UID)
                .remove(KEY_PENDING_LOCAL_QUEUE)
                .remove(KEY_DEAD_LETTER_QUEUE)
                .remove(KEY_FORWARDED_COUNT)
                .remove(KEY_LAST_CAPTURE_AT)
                .remove(KEY_LAST_SYNC_STATUS)
                .remove(KEY_LAST_SYNC_ERROR)
                .commit()

            deleteKeystoreSecretKey()
            clearCachedExports()
        }
    }

    private fun clearCachedExports() {
        try {
            val exportDir = File(appContext.cacheDir, "exports")
            if (exportDir.exists() && exportDir.isDirectory) {
                exportDir.listFiles()?.forEach { it.delete() }
            }
        } catch (_: Exception) {
            // Ignore cache cleanup errors
        }
    }

    fun isCaptureEnabled(): Boolean = prefs.getBoolean(KEY_CAPTURE_ENABLED, true)

    fun setCaptureEnabled(enabled: Boolean) {
        prefs.edit().putBoolean(KEY_CAPTURE_ENABLED, enabled).apply()
    }

    fun getMonitoredPackages(): Set<String> {
        if (!prefs.getBoolean(KEY_PACKAGES_INITIALIZED, false)) {
            return DEFAULT_MONITORED_PACKAGES
        }
        return prefs.getStringSet(KEY_MONITORED_PACKAGES, emptySet())
            ?.map { it.trim() }
            ?.filter { it.isNotEmpty() }
            ?.toSet()
            ?: emptySet()
    }

    fun setMonitoredPackages(packages: Set<String>) {
        val cleaned = packages
            .map { it.trim() }
            .filter { it.isNotEmpty() && PACKAGE_REGEX.matches(it) }
            .toSet()
        prefs.edit()
            .putBoolean(KEY_PACKAGES_INITIALIZED, true)
            .putStringSet(KEY_MONITORED_PACKAGES, cleaned)
            .apply()
    }

    fun enqueueLocalNotification(
        item: CapturedNotification,
        expectedEpoch: Long? = null
    ): Boolean {
        synchronized(stateLock) {
            if (expectedEpoch != null && (getSessionEpoch() != expectedEpoch || isSessionCleared())) {
                return false
            }
            val list = readQueueLocked(KEY_PENDING_LOCAL_QUEUE).toMutableList()
            if (list.any { it.id == item.id }) return true
            list.add(item)
            val trimmed = if (list.size > MAX_QUEUE_ITEMS) {
                list.takeLast(MAX_QUEUE_ITEMS)
            } else {
                list
            }
            writeQueueLocked(KEY_PENDING_LOCAL_QUEUE, trimmed)
            return true
        }
    }

    fun drainLocalQueue(): List<CapturedNotification> {
        synchronized(stateLock) {
            val items = readQueueLocked(KEY_PENDING_LOCAL_QUEUE)
            if (items.isNotEmpty()) {
                prefs.edit().remove(KEY_PENDING_LOCAL_QUEUE).commit()
            }
            return items
        }
    }

    fun getPendingLocalCount(): Int {
        synchronized(stateLock) {
            return readQueueLocked(KEY_PENDING_LOCAL_QUEUE).size
        }
    }

    fun enqueueDeadLetter(
        item: CapturedNotification,
        expectedEpoch: Long? = null
    ): Boolean {
        synchronized(stateLock) {
            if (
                expectedEpoch != null &&
                (getSessionEpoch() != expectedEpoch || isSessionCleared() || !hasAuthSession())
            ) {
                return false
            }
            val list = readQueueLocked(KEY_DEAD_LETTER_QUEUE).toMutableList()
            if (list.any { it.id == item.id }) return true
            list.add(item)
            val trimmed = if (list.size > MAX_QUEUE_ITEMS) {
                list.takeLast(MAX_QUEUE_ITEMS)
            } else {
                list
            }
            writeQueueLocked(KEY_DEAD_LETTER_QUEUE, trimmed)
            return true
        }
    }

    fun drainDeadLetterQueue(): List<CapturedNotification> {
        synchronized(stateLock) {
            val items = readQueueLocked(KEY_DEAD_LETTER_QUEUE)
            if (items.isNotEmpty()) {
                prefs.edit().remove(KEY_DEAD_LETTER_QUEUE).commit()
            }
            return items
        }
    }

    fun getDeadLetterCount(): Int {
        synchronized(stateLock) {
            return readQueueLocked(KEY_DEAD_LETTER_QUEUE).size
        }
    }

    fun recordCaptureTimestamp(timestampMs: Long, expectedEpoch: Long? = null) {
        synchronized(stateLock) {
            if (expectedEpoch != null && (getSessionEpoch() != expectedEpoch || isSessionCleared())) {
                return
            }
            prefs.edit()
                .putLong(KEY_LAST_CAPTURE_AT, timestampMs)
                .apply()
        }
    }

    fun recordSyncResult(
        status: String,
        errorMessage: String? = null,
        incrementForwarded: Boolean = false,
        captureTimestampMs: Long? = null,
        expectedEpoch: Long? = null
    ) {
        synchronized(stateLock) {
            if (expectedEpoch != null && (getSessionEpoch() != expectedEpoch || isSessionCleared())) {
                return
            }
            val editor = prefs.edit()
                .putString(KEY_LAST_SYNC_STATUS, status)

            if (errorMessage.isNullOrBlank()) {
                editor.remove(KEY_LAST_SYNC_ERROR)
            } else {
                editor.putString(KEY_LAST_SYNC_ERROR, errorMessage.take(240))
            }

            if (captureTimestampMs != null && captureTimestampMs > 0L) {
                editor.putLong(KEY_LAST_CAPTURE_AT, captureTimestampMs)
            }

            if (incrementForwarded) {
                val current = prefs.getInt(KEY_FORWARDED_COUNT, 0)
                editor.putInt(KEY_FORWARDED_COUNT, current + 1)
            }

            editor.apply()
        }
    }

    fun getForwardedCount(): Int = prefs.getInt(KEY_FORWARDED_COUNT, 0)

    fun getLastCaptureAt(): Long? {
        if (!prefs.contains(KEY_LAST_CAPTURE_AT)) return null
        val value = prefs.getLong(KEY_LAST_CAPTURE_AT, -1L)
        return if (value > 0L) value else null
    }

    fun getLastSyncStatus(): String? = prefs.getString(KEY_LAST_SYNC_STATUS, null)

    fun getLastSyncError(): String? = prefs.getString(KEY_LAST_SYNC_ERROR, null)

    private fun readQueueLocked(key: String): List<CapturedNotification> {
        val raw = prefs.getString(key, null) ?: return emptyList()
        return try {
            val arr = JSONArray(raw)
            val result = mutableListOf<CapturedNotification>()
            for (i in 0 until arr.length()) {
                val obj = arr.optJSONObject(i) ?: continue
                val text = obj.optString("text").trim()
                val pkg = obj.optString("packageName").trim()
                if (text.isEmpty() || pkg.isEmpty()) continue
                val title = obj.optString("title")
                val postedAt = obj.optLong("postedAt", System.currentTimeMillis())
                val id = obj.optString("id").ifBlank {
                    buildDeterministicNotificationId(pkg, title, text, postedAt)
                }
                result.add(
                    CapturedNotification(
                        id = id,
                        packageName = pkg,
                        appLabel = obj.optString("appLabel").ifBlank { pkg },
                        title = title,
                        text = text,
                        postedAt = postedAt
                    )
                )
            }
            result
        } catch (_: Exception) {
            emptyList()
        }
    }

    private fun writeQueueLocked(key: String, items: List<CapturedNotification>) {
        val arr = JSONArray()
        for (item in items) {
            arr.put(
                JSONObject().apply {
                    put("id", item.id)
                    put("packageName", item.packageName)
                    put("appLabel", item.appLabel)
                    put("title", item.title)
                    put("text", item.text)
                    put("postedAt", item.postedAt)
                }
            )
        }
        prefs.edit().putString(key, arr.toString()).commit()
    }

    private fun readSecretLocked(encKey: String, fallbackKey: String): String {
        val encrypted = prefs.getString(encKey, null)?.trim().orEmpty()
        if (encrypted.isNotEmpty()) {
            val decrypted = decryptWithKeystore(encrypted)?.trim().orEmpty()
            if (decrypted.isNotEmpty()) return decrypted
        }

        val fallback = prefs.getString(fallbackKey, null)?.trim().orEmpty()
        if (fallback.isNotEmpty()) {
            val migrated = encryptWithKeystore(fallback)
            if (migrated != null) {
                prefs.edit()
                    .putString(encKey, migrated)
                    .remove(fallbackKey)
                    .commit()
            }
            return fallback
        }

        return ""
    }

    private fun getOrCreateKeystoreSecretKey(): SecretKey {
        val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
        val existing = keyStore.getKey(KEYSTORE_ALIAS, null) as? SecretKey
        if (existing != null) return existing

        val keyGenerator = KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES,
            ANDROID_KEYSTORE
        )
        val spec = KeyGenParameterSpec.Builder(
            KEYSTORE_ALIAS,
            KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT
        )
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        keyGenerator.init(spec)
        return keyGenerator.generateKey()
    }

    private fun deleteKeystoreSecretKey() {
        try {
            val keyStore = KeyStore.getInstance(ANDROID_KEYSTORE).apply { load(null) }
            if (keyStore.containsAlias(KEYSTORE_ALIAS)) {
                keyStore.deleteEntry(KEYSTORE_ALIAS)
            }
        } catch (_: Exception) {
            // Ignore keystore deletion errors on restricted devices
        }
    }

    private fun encryptWithKeystore(plainText: String): String? {
        return try {
            val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKeystoreSecretKey())
            val iv = cipher.iv
            val ciphertext = cipher.doFinal(plainText.toByteArray(Charsets.UTF_8))
            val ivB64 = Base64.encodeToString(iv, Base64.NO_WRAP)
            val dataB64 = Base64.encodeToString(ciphertext, Base64.NO_WRAP)
            "$ivB64:$dataB64"
        } catch (_: Exception) {
            null
        }
    }

    private fun decryptWithKeystore(encoded: String): String? {
        return try {
            val parts = encoded.split(":")
            if (parts.size != 2) return null
            val iv = Base64.decode(parts[0], Base64.NO_WRAP)
            val ciphertext = Base64.decode(parts[1], Base64.NO_WRAP)
            val cipher = Cipher.getInstance(AES_GCM_TRANSFORMATION)
            cipher.init(
                Cipher.DECRYPT_MODE,
                getOrCreateKeystoreSecretKey(),
                GCMParameterSpec(128, iv)
            )
            String(cipher.doFinal(ciphertext), Charsets.UTF_8)
        } catch (_: Exception) {
            null
        }
    }

    companion object {
        private const val PREFS_NAME = "bgd_cash_native_prefs"
        private const val ANDROID_KEYSTORE = "AndroidKeyStore"
        private const val KEYSTORE_ALIAS = "bgd_cash_auth_session_aes_v1"
        private const val AES_GCM_TRANSFORMATION = "AES/GCM/NoPadding"

        private const val KEY_FIREBASE_API_KEY_ENC = "firebase_api_key_enc"
        private const val KEY_FIREBASE_API_KEY_FALLBACK = "firebase_api_key_fallback"
        private const val KEY_FIREBASE_REFRESH_TOKEN_ENC = "firebase_refresh_token_enc"
        private const val KEY_FIREBASE_REFRESH_TOKEN_FALLBACK = "firebase_refresh_token_fallback"
        private const val KEY_FIREBASE_PROJECT_ID = "firebase_project_id"
        private const val KEY_FIREBASE_UID = "firebase_uid"

        private const val KEY_SESSION_CLEARED = "session_cleared"
        private const val KEY_SESSION_EPOCH = "session_epoch"
        private const val KEY_CAPTURE_ENABLED = "capture_enabled"
        private const val KEY_PACKAGES_INITIALIZED = "monitored_packages_initialized"
        private const val KEY_MONITORED_PACKAGES = "monitored_packages"
        private const val KEY_PENDING_LOCAL_QUEUE = "pending_local_queue_v1"
        private const val KEY_DEAD_LETTER_QUEUE = "dead_letter_queue_v1"
        private const val KEY_FORWARDED_COUNT = "forwarded_count"
        private const val KEY_LAST_CAPTURE_AT = "last_capture_at"
        private const val KEY_LAST_SYNC_STATUS = "last_sync_status"
        private const val KEY_LAST_SYNC_ERROR = "last_sync_error"

        private const val MAX_QUEUE_ITEMS = 200
        private val stateLock = Any()

        private val PACKAGE_REGEX = Regex("^[a-zA-Z0-9_]+(\\.[a-zA-Z0-9_]+)+$")
        private val WHITESPACE_REGEX = Regex("\\s+")

        val DEFAULT_MONITORED_PACKAGES: Set<String> = setOf(
            "com.nu.production",
            "br.com.ifood.benefits",
            "com.ifood.benefits"
        )

        val KNOWN_BANK_PACKAGES: Set<String> = setOf(
            "com.nu.production",
            "br.com.ifood.benefits",
            "com.ifood.benefits",
            "com.itau",
            "br.com.intermedium",
            "com.bradesco",
            "com.santander.app",
            "com.c6bank.app",
            "br.com.bb.android",
            "br.com.gabba.caixa",
            "com.mercadopago.wallet",
            "com.picpay",
            "com.btg.pactual.digital.mobile",
            "com.google.android.apps.walletnfcrel",
            "com.samsung.android.spay"
        )

        fun buildDeterministicNotificationId(
            packageName: String,
            title: String,
            text: String,
            postedAtMs: Long
        ): String {
            val bucket60s = postedAtMs / 60_000L
            val normalizedPkg = packageName.trim().lowercase()
            val normalizedTitle = title.trim().lowercase().replace(WHITESPACE_REGEX, " ")
            val normalizedText = text.trim().lowercase().replace(WHITESPACE_REGEX, " ")
            val canonical = "$normalizedPkg|$normalizedTitle|$normalizedText|$bucket60s"
            val digest = MessageDigest.getInstance("SHA-256")
                .digest(canonical.toByteArray(Charsets.UTF_8))
            val hex12 = buildString(12) {
                for (i in 0 until 6) {
                    val byteVal = digest[i].toInt() and 0xFF
                    append(Character.forDigit(byteVal ushr 4, 16))
                    append(Character.forDigit(byteVal and 0x0F, 16))
                }
            }
            return "raw-$bucket60s-$hex12"
        }
    }
}
