package br.com.bgdcash.app

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(NotificationInterceptorPlugin::class.java)
        super.onCreate(savedInstanceState)
    }

    override fun onResume() {
        super.onResume()
        val prefs = BgdPreferences(applicationContext)
        if (prefs.hasAuthSession() && prefs.getDeadLetterCount() > 0) {
            FirestoreSyncWorker.replayDeadLetterQueue(applicationContext)
        }
    }
}
