package br.com.bgdcash.app

import android.app.Notification
import android.content.ComponentName
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.text.Normalizer

class BgdNotificationListenerService : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        val statusBarNotification = sbn ?: return
        val pkg = statusBarNotification.packageName ?: return

        // Ignore own notifications, ongoing persistent notifications, group summaries, and Android promo categories
        if (pkg == applicationContext.packageName) return
        if (statusBarNotification.isOngoing) return
        val notification = statusBarNotification.notification ?: return
        if ((notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0) return
        if (
            notification.category == Notification.CATEGORY_PROMO ||
            notification.category == Notification.CATEGORY_RECOMMENDATION
        ) {
            return
        }

        val prefs = BgdPreferences(applicationContext)
        if (!prefs.isCaptureEnabled()) return
        if (prefs.isSessionCleared()) return
        if (!prefs.getMonitoredPackages().contains(pkg)) return
        val sessionEpoch = prefs.getSessionEpoch()

        val extras = notification.extras ?: return
        val title = extras.getCharSequence(Notification.EXTRA_TITLE)?.toString()?.trim().orEmpty()
        val bigText = extras.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()?.trim().orEmpty()
        val text = extras.getCharSequence(Notification.EXTRA_TEXT)?.toString()?.trim().orEmpty()
        val lines = extras.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString()?.trim() }
            ?.filter { it.isNotEmpty() }
            ?.joinToString(" ")
            .orEmpty()

        val body = when {
            bigText.isNotEmpty() -> bigText
            text.isNotEmpty() -> text
            lines.isNotEmpty() -> lines
            else -> ""
        }

        val combinedText = when {
            body.isEmpty() -> title
            !hasCurrencyToken(body) && hasCurrencyToken(title) -> "$title $body"
            else -> body
        }.trim()

        if (combinedText.isEmpty()) return

        // Pre-filter marketing pushes, discounts, ads, reminders, and non-transactions before enqueueing
        if (!looksLikeRealTransaction(pkg, title, combinedText)) return

        if (NotificationDeduplicator.isDuplicate(pkg, title, combinedText)) {
            return
        }

        val appLabel = resolveAppLabel(pkg)
        val postedAtMs = statusBarNotification.postTime.takeIf { it > 0L }
            ?: System.currentTimeMillis()
        val cleanTitle = title.take(140)
        val cleanText = combinedText.take(1000)
        val notifId = BgdPreferences.buildDeterministicNotificationId(
            packageName = pkg,
            title = cleanTitle,
            text = cleanText,
            postedAtMs = postedAtMs
        )

        val captured = CapturedNotification(
            id = notifId,
            packageName = pkg,
            appLabel = appLabel,
            title = cleanTitle,
            text = cleanText,
            postedAt = postedAtMs
        )

        if (!prefs.enqueueLocalNotification(captured, expectedEpoch = sessionEpoch)) {
            return
        }
        prefs.recordCaptureTimestamp(postedAtMs, expectedEpoch = sessionEpoch)
        broadcastCapturedNotification(captured)

        if (prefs.hasAuthSession()) {
            prefs.recordSyncResult(
                status = "queued",
                errorMessage = null,
                expectedEpoch = sessionEpoch
            )
            FirestoreSyncWorker.enqueueSync(
                context = applicationContext,
                item = captured,
                sessionEpoch = sessionEpoch
            )
        }
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        try {
            requestRebind(ComponentName(this, BgdNotificationListenerService::class.java))
        } catch (_: Exception) {
            // System will rebind automatically once permitted
        }
    }

    private fun broadcastCapturedNotification(item: CapturedNotification) {
        val intent = Intent(ACTION_NOTIFICATION_CAPTURED).apply {
            setPackage(applicationContext.packageName)
            putExtra(EXTRA_ID, item.id)
            putExtra(EXTRA_PACKAGE_NAME, item.packageName)
            putExtra(EXTRA_APP_LABEL, item.appLabel)
            putExtra(EXTRA_TITLE, item.title)
            putExtra(EXTRA_TEXT, item.text)
            putExtra(EXTRA_POSTED_AT, item.postedAt)
        }
        applicationContext.sendBroadcast(intent)
    }

    private fun hasCurrencyToken(value: String): Boolean {
        return CURRENCY_TOKEN_REGEX.containsMatchIn(value)
    }

    private fun normalize(value: String): String {
        val decomposed = Normalizer.normalize(value.lowercase(), Normalizer.Form.NFD)
        return COMBINING_MARKS_REGEX.replace(decomposed, "")
            .replace(WHITESPACE_REGEX, " ")
            .trim()
    }

    private fun looksLikeRealTransaction(packageName: String, title: String, body: String): Boolean {
        val hasCurrency = hasCurrencyToken(body) || hasCurrencyToken(title)
        if (!hasCurrency) return false

        val normalizedFull = normalize("$title $body")
        if (NON_TRANSACTION_HARD_PATTERNS.any { it.containsMatchIn(normalizedFull) }) {
            return false
        }

        // Digital wallet tap-to-pay receipts may only contain merchant + card last 4
        if (WALLET_PACKAGES.contains(packageName)) {
            return !SOFT_PROMO_REGEX.containsMatchIn(normalizedFull)
        }

        val hasTxSignal = TRANSACTION_SIGNAL_PATTERNS.any { it.containsMatchIn(normalizedFull) }
        if (!hasTxSignal) {
            return false
        }

        // Reject discount/coupon/offer messages unless backed by a confirmed transaction verb or credited cashback
        if (
            SOFT_PROMO_REGEX.containsMatchIn(normalizedFull) &&
            !STRONG_CONFIRMED_TX_REGEX.containsMatchIn(normalizedFull) &&
            !CREDITED_CASHBACK_REGEX.containsMatchIn(normalizedFull)
        ) {
            return false
        }

        return true
    }

    private fun resolveAppLabel(packageName: String): String {
        return try {
            val appInfo = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                packageManager.getApplicationInfo(
                    packageName,
                    PackageManager.ApplicationInfoFlags.of(0)
                )
            } else {
                @Suppress("DEPRECATION")
                packageManager.getApplicationInfo(packageName, 0)
            }
            packageManager.getApplicationLabel(appInfo).toString().trim().ifEmpty { packageName }
        } catch (_: Exception) {
            packageName
        }
    }

    companion object {
        const val ACTION_NOTIFICATION_CAPTURED = "br.com.bgdcash.app.ACTION_NOTIFICATION_CAPTURED"
        const val EXTRA_ID = "id"
        const val EXTRA_PACKAGE_NAME = "packageName"
        const val EXTRA_APP_LABEL = "appLabel"
        const val EXTRA_TITLE = "title"
        const val EXTRA_TEXT = "text"
        const val EXTRA_POSTED_AT = "postedAt"

        private val CURRENCY_TOKEN_REGEX = Regex("""(r\$|brl|us\$|usd|eur|€|£)""", RegexOption.IGNORE_CASE)
        private val COMBINING_MARKS_REGEX = Regex("""\p{InCombiningDiacriticalMarks}+""")
        private val WHITESPACE_REGEX = Regex("""\s+""")
        private val WALLET_PACKAGES = setOf(
            "com.google.android.apps.walletnfcrel",
            "com.samsung.android.spay"
        )
        private val NON_TRANSACTION_HARD_PATTERNS = listOf(
            Regex("""\b(compra negada|transacao negada|pagamento negado|compra recusada|transacao recusada|nao autorizad[ao]|nao aprovad[ao]|saldo insuficiente|limite insuficiente|cartao bloqueado|codigo de verificacao|codigo de seguranca|token de seguranca|otp)\b"""),
            Regex("""\b(anuncio|propaganda|promocao|promocional|imperdivel|frete gratis|sem juros|novo cartao|cartao adicional|cartao ultravioleta|shopping do nu|nu shopping|inter shop|itau shop|c6 store)\b"""),
            Regex("""\b(peca ja|peca seu|peca o seu|solicite ja|solicite seu|contrate ja|contrate agora|assine ja|assine agora|garanta ja|garanta seu|simule agora|simule seu emprestimo|indique um amigo|indique e ganhe|concorra a)\b"""),
            Regex("""\b(por apenas|por so|a partir de)\s+(r\$|brl)\s*\d"""),
            Regex("""(r\$|brl)\s*[\d.,]+\s*(/\s*mes|por mes|ao mes|mensais|/\s*ano|por ano)\b"""),
            Regex("""\b(em\s+)?ate\s+\d+x\s+de\s+(r\$|brl)\s*\d"""),
            Regex("""\b(cupom de desconto|cupom off|use o cupom|recebeu um cupom|ganhou um cupom|recebeu um desconto|ganhou desconto|desconto exclusivo|desconto especial|proxima compra|primeira compra|compras acima de|faca uma compra|compre e ganhe|recarregue e ganhe)\b"""),
            Regex("""\b(cupom de|desconto de|voce ganhou|ganhe|aproveite|economize)\s+(r\$|brl)\s*\d"""),
            Regex("""\b(pre-aprovad[ao]|pre aprovad[ao]|limite aumentou|aumento de limite|novo limite|limite disponivel|emprestimo disponivel|fatura fechou|fatura fechada|fatura vence|vence hoje|vence amanha|parcele sua fatura|pix agendado|transferencia agendada|pagamento agendado|saldo disponivel|saldo atual|caixinha rendeu|seu dinheiro rendeu)\b""")
        )
        private val SOFT_PROMO_REGEX = Regex("""\b(desconto|descontos|cupom|cupons|voucher|oferta|ofertas|bonus|off|cashback)\b""")
        private val STRONG_CONFIRMED_TX_REGEX = Regex("""\b(compra\b.{0,45}\b(aprovad[ao]|realizad[ao]|efetuad[ao]|confirmad[ao])|(aprovad[ao]|realizad[ao]|efetuad[ao]|confirmad[ao])\b.{0,25}\bcompra|voce\s+(comprou|gastou|pagou|passou|usou|enviou|transferiu|sacou)|pix\s+(enviado|realizado|efetuado|confirmado)|estorno|estornad[ao]|compra cancelada|reembolso)\b""")
        private val CREDITED_CASHBACK_REGEX = Regex("""\b(cashback\s+(recebido|creditado|depositado)|(voce recebeu|recebeu|creditado)\b.{0,35}\bcashback)\b""")
        private val TRANSACTION_SIGNAL_PATTERNS = listOf(
            Regex("""\b(compra|pix|transferencia|pagamento|debito|debitad[ao]|cobrad[ao]|cobranca|saque|recarga|transacao|estorno|estornad[ao]|reembolso|devolucao|devolvid[ao]|salario|deposito|fatura paga)\b"""),
            Regex("""\b(voce\s+(recebeu|gastou|pagou|comprou|passou|usou|enviou|transferiu|sacou)|recebeu\s+(r\$|brl)\s*\d|saldo adicionado|saldo creditado|beneficio depositado|credito recebido|valor creditado|valor pago)\b""")
        )
    }
}
