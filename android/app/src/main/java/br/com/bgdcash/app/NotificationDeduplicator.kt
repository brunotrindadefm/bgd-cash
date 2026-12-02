package br.com.bgdcash.app

/**
 * Lightweight short-window burst deduplicator to avoid redundant local events and WorkManager jobs
 * when Android / One UI re-posts or updates the same notification within seconds.
 */
object NotificationDeduplicator {
    private const val BURST_WINDOW_MS = 10_000L
    private const val MAX_ENTRIES = 64
    private val WHITESPACE_REGEX = Regex("\\s+")

    private val recentFingerprints = LinkedHashMap<String, Long>()

    @Synchronized
    fun isDuplicate(
        packageName: String,
        title: String,
        text: String,
        nowMs: Long = System.currentTimeMillis()
    ): Boolean {
        val iterator = recentFingerprints.entries.iterator()
        while (iterator.hasNext()) {
            val entry = iterator.next()
            if (nowMs - entry.value > BURST_WINDOW_MS) {
                iterator.remove()
            }
        }

        val normalizedText = text.trim().lowercase().replace(WHITESPACE_REGEX, " ")
        val normalizedTitle = title.trim().lowercase().replace(WHITESPACE_REGEX, " ")
        val key = "$packageName|$normalizedTitle|$normalizedText"

        val previous = recentFingerprints[key]
        if (previous != null && nowMs - previous <= BURST_WINDOW_MS) {
            return true
        }

        recentFingerprints[key] = nowMs
        if (recentFingerprints.size > MAX_ENTRIES) {
            val oldestKey = recentFingerprints.entries.firstOrNull()?.key
            if (oldestKey != null) {
                recentFingerprints.remove(oldestKey)
            }
        }
        return false
    }

    @Synchronized
    fun clear() {
        recentFingerprints.clear()
    }
}
