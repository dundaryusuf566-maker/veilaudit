package dev.veilaudit.android

import com.google.firebase.ai.FirebaseAI
import com.google.firebase.ai.ondevice.FirebaseAIOnDevice
import com.google.firebase.ai.ondevice.OnDeviceModelStatus
import com.google.firebase.ai.type.GenerationConfig
import com.google.firebase.ai.InferenceMode
import com.google.firebase.ai.OnDeviceConfig
import com.google.firebase.ai.type.PublicPreviewAPI

/** Isolates the experimental Firebase AI Logic on-device (Gemini Nano via ML Kit Prompt API) surface. */
@OptIn(PublicPreviewAPI::class)
object OnDeviceBridge {
    suspend fun isAvailable(): Boolean = runCatching {
        FirebaseAIOnDevice.checkStatus() == OnDeviceModelStatus.AVAILABLE
    }.getOrDefault(false)

    /** ONLY_ON_DEVICE: throws on phones without Gemini Nano (caller falls back to the local vault). */
    suspend fun generateOnDevice(ai: FirebaseAI, prompt: String): String {
        val model = ai.generativeModel(
            modelName = "gemini-3.5-flash-lite",
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.ONLY_ON_DEVICE),
        )
        return model.generateContent(prompt).text.orEmpty()
    }

    /** PREFER_ON_DEVICE: Gemini Nano when available, otherwise Firebase AI Logic falls back to [cloudModel]. */
    suspend fun generatePreferOnDevice(
        ai: FirebaseAI,
        cloudModel: String,
        config: GenerationConfig,
        prompt: String,
    ): Pair<String, Boolean> {
        val onDevice = isAvailable()
        val model = ai.generativeModel(
            modelName = cloudModel,
            generationConfig = config,
            onDeviceConfig = OnDeviceConfig(mode = InferenceMode.PREFER_ON_DEVICE),
        )
        return model.generateContent(prompt).text.orEmpty() to onDevice
    }
}
