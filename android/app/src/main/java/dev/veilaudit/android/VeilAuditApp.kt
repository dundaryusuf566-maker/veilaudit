package dev.veilaudit.android

import android.app.Application
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.appcheck.FirebaseAppCheck
import com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory

/**
 * Initializes the SAME Firebase project as the web app (veilaudit) and protects
 * Firebase AI Logic with App Check. Config comes from a git-ignored
 * firebase.properties file via BuildConfig, so no keys live in the repo.
 */
class VeilAuditApp : Application() {
    override fun onCreate() {
        super.onCreate()
        val options = FirebaseOptions.Builder()
            .setApplicationId(BuildConfig.FIREBASE_APP_ID)
            .setApiKey(BuildConfig.FIREBASE_API_KEY)
            .setProjectId(BuildConfig.FIREBASE_PROJECT_ID)
            .setGcmSenderId(BuildConfig.FIREBASE_SENDER_ID)
            .setStorageBucket("${BuildConfig.FIREBASE_PROJECT_ID}.firebasestorage.app")
            .build()
        FirebaseApp.initializeApp(this, options)
        // Debug builds attest with an App Check debug token (accepted by #BuildHybridAI);
        // a release build would install the Play Integrity provider instead.
        FirebaseAppCheck.getInstance().installAppCheckProviderFactory(
            DebugAppCheckProviderFactory.getInstance()
        )
    }
}
