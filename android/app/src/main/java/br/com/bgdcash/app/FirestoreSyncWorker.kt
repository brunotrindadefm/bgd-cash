package br.com.bgdcash.app

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.work.BackoffPolicy
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import androidx.work.workDataOf
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import okhttp3.FormBody
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import org.json.JSONObject
import java.io.IOException
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.concurrent.TimeUnit

class FirestoreSyncWorker(
    appContext: Context,
    workerParams: WorkerParameters
) : CoroutineWorker(appContext, workerParams) {

    private sealed class TokenResult {
        data class Success(val idToken: String) : TokenResult()
        data class Unauthorized(val code: Int) : TokenResult()
        data class Retryable(val code: Int) : TokenResult()
        data class Failed(val message: String) : TokenResult()
    }

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        val prefs = BgdPreferences(applicationContext)
        val expectedEpoch = inputData.getLong(KEY_SESSION_EPOCH, -1L)
        val activeEpoch = prefs.getSessionEpoch()

        // Discard stale jobs enqueued before logout or account switch
        if ((expectedEpoch > 0L && expectedEpoch != activeEpoch) || prefs.isSessionCleared()) {
            return@withContext Result.success()
        }

        val session = prefs.getAuthSession() ?: return@withContext Result.success()

        val packageName = inputData.getString(KEY_PACKAGE_NAME)?.trim().orEmpty()
        val appLabel = inputData.getString(KEY_APP_LABEL)?.trim().orEmpty().ifEmpty {
            packageName.ifEmpty { "Android" }
        }
        val title = inputData.getString(KEY_TITLE)?.trim().orEmpty()
        val text = inputData.getString(KEY_TEXT)?.trim().orEmpty()
        val postedAt = inputData.getLong(KEY_POSTED_AT, System.currentTimeMillis())
        val notifId = inputData.getString(KEY_NOTIFICATION_ID)?.trim().orEmpty().ifEmpty {
            BgdPreferences.buildDeterministicNotificationId(packageName, title, text, postedAt)
        }

        if (packageName.isEmpty() || text.isEmpty()) {
            return@withContext Result.success()
        }

        val item = CapturedNotification(
            id = notifId,
            packageName = packageName,
            appLabel = appLabel,
            title = title,
            text = text,
            postedAt = postedAt
        )

        fun isSessionStillActive(): Boolean =
            prefs.getSessionEpoch() == activeEpoch && !prefs.isSessionCleared() && prefs.hasAuthSession()

        try {
            // Step 1: Exchange refresh_token for a fresh Firebase ID token
            val tokenResult = exchangeRefreshToken(session, prefs, activeEpoch)
            if (!isSessionStillActive()) {
                return@withContext Result.success()
            }

            val idToken = when (tokenResult) {
                is TokenResult.Success -> tokenResult.idToken
                is TokenResult.Unauthorized -> {
                    prefs.enqueueDeadLetter(item, expectedEpoch = activeEpoch)
                    prefs.recordSyncResult(
                        status = "unauthorized",
                        errorMessage = "Sessão Firebase expirada ou revogada (HTTP ${tokenResult.code}). Notificação preservada — faça login novamente.",
                        expectedEpoch = activeEpoch
                    )
                    broadcastStatusChanged()
                    return@withContext Result.success()
                }
                is TokenResult.Retryable -> {
                    if (runAttemptCount < MAX_RETRY_ATTEMPTS && isSessionStillActive()) {
                        prefs.recordSyncResult(
                            status = "queued",
                            errorMessage = "Autenticação Firebase temporariamente indisponível (HTTP ${tokenResult.code}). Tentando novamente...",
                            expectedEpoch = activeEpoch
                        )
                        broadcastStatusChanged()
                        return@withContext Result.retry()
                    } else {
                        prefs.enqueueDeadLetter(item, expectedEpoch = activeEpoch)
                        prefs.recordSyncResult(
                            status = "error",
                            errorMessage = "Falha na autenticação Firebase após múltiplas tentativas (HTTP ${tokenResult.code}).",
                            expectedEpoch = activeEpoch
                        )
                        broadcastStatusChanged()
                        return@withContext Result.failure()
                    }
                }
                is TokenResult.Failed -> {
                    prefs.enqueueDeadLetter(item, expectedEpoch = activeEpoch)
                    prefs.recordSyncResult(
                        status = "error",
                        errorMessage = tokenResult.message,
                        expectedEpoch = activeEpoch
                    )
                    broadcastStatusChanged()
                    return@withContext Result.failure()
                }
            }

            // Step 2: Create document in Firestore REST API with deterministic documentId (atomic idempotency)
            val firestoreUrl = buildFirestoreDocumentUrl(
                projectId = session.projectId,
                uid = session.uid,
                documentId = notifId
            )
            val createdAtIso = formatIso8601Utc(System.currentTimeMillis())
            val documentBody = buildFirestoreDocumentJson(item, createdAtIso)

            val request = Request.Builder()
                .url(firestoreUrl)
                .addHeader("Authorization", "Bearer $idToken")
                .addHeader("Content-Type", "application/json; charset=utf-8")
                .addHeader("X-BgdCash-Client", "android-native/${BuildConfig.VERSION_NAME}")
                .post(documentBody.toString().toRequestBody(JSON_MEDIA_TYPE))
                .build()

            httpClient.newCall(request).execute().use { response ->
                // Consume body to release connection cleanly
                response.body?.string()
                if (!isSessionStillActive()) {
                    return@withContext Result.success()
                }

                when {
                    response.code == 200 || response.code == 201 -> {
                        prefs.recordSyncResult(
                            status = "ok",
                            errorMessage = null,
                            incrementForwarded = true,
                            captureTimestampMs = postedAt,
                            expectedEpoch = activeEpoch
                        )
                        broadcastStatusChanged()
                        if (prefs.getDeadLetterCount() > 0 && isSessionStillActive()) {
                            replayDeadLetterQueue(applicationContext)
                        }
                        Result.success()
                    }
                    response.code == 409 -> {
                        // ALREADY_EXISTS — atomic server-side idempotency via deterministic documentId
                        prefs.recordSyncResult(
                            status = "deduplicated",
                            errorMessage = null,
                            incrementForwarded = false,
                            expectedEpoch = activeEpoch
                        )
                        broadcastStatusChanged()
                        Result.success()
                    }
                    response.code == 401 || response.code == 403 -> {
                        prefs.enqueueDeadLetter(item, expectedEpoch = activeEpoch)
                        prefs.recordSyncResult(
                            status = "unauthorized",
                            errorMessage = "Acesso negado no Firestore (HTTP ${response.code}). Notificação preservada na fila.",
                            expectedEpoch = activeEpoch
                        )
                        broadcastStatusChanged()
                        Result.success()
                    }
                    response.code == 429 || response.code >= 500 -> {
                        if (runAttemptCount < MAX_RETRY_ATTEMPTS && isSessionStillActive()) {
                            prefs.recordSyncResult(
                                status = "queued",
                                errorMessage = "Firestore temporariamente indisponível (HTTP ${response.code}). Tentando novamente...",
                                expectedEpoch = activeEpoch
                            )
                            broadcastStatusChanged()
                            Result.retry()
                        } else {
                            prefs.enqueueDeadLetter(item, expectedEpoch = activeEpoch)
                            prefs.recordSyncResult(
                                status = "error",
                                errorMessage = "Firestore indisponível após múltiplas tentativas (HTTP ${response.code}).",
                                expectedEpoch = activeEpoch
                            )
                            broadcastStatusChanged()
                            Result.failure()
                        }
                    }
                    else -> {
                        prefs.enqueueDeadLetter(item, expectedEpoch = activeEpoch)
                        prefs.recordSyncResult(
                            status = "error",
                            errorMessage = "Resposta inesperada do Firestore (HTTP ${response.code}).",
                            expectedEpoch = activeEpoch
                        )
                        broadcastStatusChanged()
                        Result.failure()
                    }
                }
            }
        } catch (e: CancellationException) {
            // Never enqueue dead-letter items when WorkManager cancels jobs on logout or account switch
            throw e
        } catch (_: IOException) {
            if (!isSessionStillActive()) {
                return@withContext Result.success()
            }
            if (runAttemptCount < MAX_RETRY_ATTEMPTS) {
                prefs.recordSyncResult(
                    status = "queued",
                    errorMessage = "Sem conexão — enfileirado para reenvio automático.",
                    expectedEpoch = activeEpoch
                )
                broadcastStatusChanged()
                Result.retry()
            } else {
                prefs.enqueueDeadLetter(item, expectedEpoch = activeEpoch)
                prefs.recordSyncResult(
                    status = "error",
                    errorMessage = "Sem conexão após múltiplas tentativas. Notificação guardada na dead-letter queue.",
                    expectedEpoch = activeEpoch
                )
                broadcastStatusChanged()
                Result.failure()
            }
        } catch (e: Exception) {
            if (!isSessionStillActive()) {
                return@withContext Result.success()
            }
            prefs.enqueueDeadLetter(item, expectedEpoch = activeEpoch)
            prefs.recordSyncResult(
                status = "error",
                errorMessage = e.message ?: "Falha inesperada ao sincronizar notificação.",
                expectedEpoch = activeEpoch
            )
            broadcastStatusChanged()
            Result.failure()
        }
    }

    private fun exchangeRefreshToken(
        session: FirebaseAuthSession,
        prefs: BgdPreferences,
        activeEpoch: Long
    ): TokenResult {
        val tokenUrl = "https://securetoken.googleapis.com/v1/token?key=${Uri.encode(session.apiKey)}"
        val formBody = FormBody.Builder()
            .add("grant_type", "refresh_token")
            .add("refresh_token", session.refreshToken)
            .build()

        val request = Request.Builder()
            .url(tokenUrl)
            .post(formBody)
            .build()

        httpClient.newCall(request).execute().use { response ->
            val bodyText = response.body?.string().orEmpty()
            return when {
                response.isSuccessful -> {
                    try {
                        val json = JSONObject(bodyText)
                        val idToken = json.optString("id_token").trim()
                        val rotatedRefresh = json.optString("refresh_token").trim()
                        if (rotatedRefresh.isNotEmpty() && rotatedRefresh != session.refreshToken) {
                            prefs.updateRotatedRefreshToken(rotatedRefresh, expectedEpoch = activeEpoch)
                        }
                        if (idToken.isNotEmpty()) {
                            TokenResult.Success(idToken)
                        } else {
                            TokenResult.Failed("Resposta de autenticação sem id_token.")
                        }
                    } catch (_: Exception) {
                        TokenResult.Failed("Resposta inválida do serviço de autenticação Firebase.")
                    }
                }
                response.code == 400 || response.code == 401 || response.code == 403 -> {
                    TokenResult.Unauthorized(response.code)
                }
                response.code == 429 || response.code >= 500 -> {
                    TokenResult.Retryable(response.code)
                }
                else -> {
                    TokenResult.Failed("Erro ao renovar sessão Firebase (HTTP ${response.code}).")
                }
            }
        }
    }

    private fun buildFirestoreDocumentUrl(
        projectId: String,
        uid: String,
        documentId: String
    ): String {
        val safeProject = Uri.encode(projectId)
        val safeUid = Uri.encode(uid)
        val safeDocId = Uri.encode(documentId)
        return "https://firestore.googleapis.com/v1/projects/$safeProject/databases/(default)/documents/users/$safeUid/raw_notifications?documentId=$safeDocId"
    }

    private fun buildFirestoreDocumentJson(
        item: CapturedNotification,
        createdAtIso: String
    ): JSONObject {
        val fields = JSONObject().apply {
            put("id", JSONObject().put("stringValue", item.id))
            put("packageName", JSONObject().put("stringValue", item.packageName))
            put("appLabel", JSONObject().put("stringValue", item.appLabel))
            put("title", JSONObject().put("stringValue", item.title))
            put("text", JSONObject().put("stringValue", item.text))
            put("postedAt", JSONObject().put("integerValue", item.postedAt.toString()))
            put("processed", JSONObject().put("booleanValue", false))
            put("createdAt", JSONObject().put("stringValue", createdAtIso))
        }
        return JSONObject().put("fields", fields)
    }

    private fun formatIso8601Utc(epochMs: Long): String {
        val formatter = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        formatter.timeZone = TimeZone.getTimeZone("UTC")
        return formatter.format(Date(epochMs))
    }

    private fun broadcastStatusChanged() {
        val intent = Intent(ACTION_STATUS_CHANGED).apply {
            setPackage(applicationContext.packageName)
        }
        applicationContext.sendBroadcast(intent)
    }

    companion object {
        const val WORK_TAG = "bgd_firestore_sync"
        const val ACTION_STATUS_CHANGED = "br.com.bgdcash.app.ACTION_STATUS_CHANGED"

        const val KEY_NOTIFICATION_ID = "notification_id"
        const val KEY_PACKAGE_NAME = "package_name"
        const val KEY_APP_LABEL = "app_label"
        const val KEY_TITLE = "title"
        const val KEY_TEXT = "text"
        const val KEY_POSTED_AT = "posted_at"
        const val KEY_SESSION_EPOCH = "session_epoch"

        private const val MAX_RETRY_ATTEMPTS = 12
        private val JSON_MEDIA_TYPE = "application/json; charset=utf-8".toMediaType()

        private val httpClient: OkHttpClient by lazy {
            OkHttpClient.Builder()
                .connectTimeout(15, TimeUnit.SECONDS)
                .readTimeout(15, TimeUnit.SECONDS)
                .writeTimeout(15, TimeUnit.SECONDS)
                .build()
        }

        fun enqueueSync(
            context: Context,
            item: CapturedNotification,
            sessionEpoch: Long
        ) {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()

            val inputData = workDataOf(
                KEY_NOTIFICATION_ID to item.id,
                KEY_PACKAGE_NAME to item.packageName,
                KEY_APP_LABEL to item.appLabel,
                KEY_TITLE to item.title.take(140),
                KEY_TEXT to item.text.take(1000),
                KEY_POSTED_AT to item.postedAt,
                KEY_SESSION_EPOCH to sessionEpoch
            )

            val workRequest = OneTimeWorkRequestBuilder<FirestoreSyncWorker>()
                .setConstraints(constraints)
                .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
                .setInputData(inputData)
                .addTag(WORK_TAG)
                .build()

            WorkManager.getInstance(context.applicationContext).enqueue(workRequest)
        }

        fun replayDeadLetterQueue(context: Context): Int {
            val appCtx = context.applicationContext
            val prefs = BgdPreferences(appCtx)
            if (!prefs.hasAuthSession() || prefs.isSessionCleared()) {
                return 0
            }
            val currentEpoch = prefs.getSessionEpoch()
            val pending = prefs.drainDeadLetterQueue()
            for (item in pending) {
                enqueueSync(
                    context = appCtx,
                    item = item,
                    sessionEpoch = currentEpoch
                )
            }
            if (pending.isNotEmpty()) {
                prefs.recordSyncResult(
                    status = "queued",
                    errorMessage = null,
                    expectedEpoch = currentEpoch
                )
            }
            return pending.size
        }
    }
}
