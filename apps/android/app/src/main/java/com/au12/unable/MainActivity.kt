package com.au12.unable

import android.annotation.SuppressLint
import android.app.AlertDialog
import android.content.ClipData
import android.content.Intent
import android.content.pm.ActivityInfo
import android.graphics.Color
import android.media.AudioAttributes
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import android.os.VibrationEffect
import android.os.Vibrator
import android.os.VibratorManager
import android.util.Base64
import android.view.Surface
import android.view.View
import android.view.ViewGroup.LayoutParams
import android.view.WindowManager
import android.webkit.ConsoleMessage
import android.webkit.RenderProcessGoneDetail
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import androidx.core.content.FileProvider
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.Lifecycle
import androidx.webkit.WebViewCompat
import androidx.webkit.WebViewFeature
import org.json.JSONObject
import java.io.ByteArrayInputStream
import java.io.File
import java.io.IOException
import java.util.Locale

/** One screen: the game, from the app's own files. Tilt, haptics and the share sheet are the phone's own. */
class MainActivity : ComponentActivity() {
    private lateinit var root: FrameLayout
    private lateinit var trace: Trace
    private lateinit var motion: Motion
    private var web: WebView? = null
    private val restarts = Restarts()
    private var gone = false
    private var up = false

    override fun onCreate(saved: Bundle?) {
        super.onCreate(saved)
        trace = Trace(File(filesDir, "record"))
        trace.catchCrashes(BuildConfig.VERSION_NAME)
        trace.line("start ${BuildConfig.VERSION_NAME}")
        volumeControlStream = AudioManager.STREAM_MUSIC
        // An even 60 on every screen. Left alone, a 120 Hz one runs somewhere between 60 and 80, and hotter.
        window.attributes = window.attributes.apply { preferredRefreshRate = 60f }
        WindowCompat.setDecorFitsSystemWindows(window, false)
        root = FrameLayout(this)
        root.setBackgroundColor(SPLASH)
        setContentView(root)
        motion = Motion(this, { turned() }) { u ->
            if (up) web?.evaluateJavascript(String.format(Locale.US, "window.unableTilt&&unableTilt(%.4f,%.4f,%.4f)", u[0], u[1], u[2]), null)
        }
        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            // Back closes what is open, or pauses the flight. Only then is the app put away.
            override fun handleOnBackPressed() {
                val w = web ?: return finish()
                w.evaluateJavascript("!!(window.unableBack && unableBack())") { if (it != "true") moveTaskToBack(true) }
            }
        })
        start()
    }

    override fun onStart() {
        super.onStart()
        if (gone) start()
    }

    override fun onResume() {
        super.onResume()
        full()
        motion.start()
        web?.onResume()
        web?.evaluateJavascript("window.unableResume && unableResume()", null)
    }

    override fun onPause() {
        motion.stop()
        web?.evaluateJavascript("window.unablePause && unablePause()", null)
        // Not web.onPause(): the page stops its own sound and drawing, and a paused view would hold back the message above.
        super.onPause()
    }

    override fun onStop() {
        super.onStop()
        restarts.away()
        web?.onPause()
    }

    override fun onDestroy() {
        web?.destroy()
        web = null
        super.onDestroy()
    }

    override fun onWindowFocusChanged(has: Boolean) {
        super.onWindowFocusChanged(has)
        if (has) full()
    }

    /** The whole glass, with the bars away until somebody swipes for them. */
    private fun full() {
        val c = WindowCompat.getInsetsController(window, root)
        c.systemBarsBehavior = WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
        c.hide(WindowInsetsCompat.Type.systemBars())
    }

    @Suppress("DEPRECATION")
    private fun turned(): Int = (if (Build.VERSION.SDK_INT >= 30) display else windowManager.defaultDisplay)?.rotation ?: Surface.ROTATION_90

    // ---- the page

    @SuppressLint("SetJavaScriptEnabled")
    private fun start() {
        val pkg = WebViewCompat.getCurrentWebViewPackage(this)
        val able = WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)
        if ((pkg?.versionName?.substringBefore('.')?.toIntOrNull() ?: 999) < NEEDS || !able) return old(pkg?.versionName)
        val w = WebView(this)
        web = w
        gone = false
        up = false
        restarts.started(SystemClock.elapsedRealtime())
        awake(false)
        w.setBackgroundColor(SPLASH)
        w.overScrollMode = View.OVER_SCROLL_NEVER
        w.isVerticalScrollBarEnabled = false
        w.isHorizontalScrollBarEnabled = false
        w.isHapticFeedbackEnabled = false
        w.isLongClickable = false
        w.setOnLongClickListener { true }
        w.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
            textZoom = 100
            cacheMode = WebSettings.LOAD_NO_CACHE
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = false
            setGeolocationEnabled(false)
        }
        w.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false)
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG)
        val here = setOf(HOME.trimEnd('/'))
        WebViewCompat.addWebMessageListener(w, "UnableHost", here) { _, m, _, main, _ -> if (main) m.data?.let { on(JSONObject(it)) } }
        val info = JSONObject().put("platform", "android").put("version", BuildConfig.VERSION_NAME).put("device", phone())
            .put("system", "Android ${Build.VERSION.RELEASE}, WebView ${pkg?.versionName}")
        WebViewCompat.addDocumentStartJavaScript(w, "window.__UNABLE_HOST__ = $info;", here)
        w.webViewClient = Client()
        w.webChromeClient = object : WebChromeClient() {
            override fun onConsoleMessage(m: ConsoleMessage): Boolean {
                if (m.messageLevel() == ConsoleMessage.MessageLevel.ERROR) trace.line("console ${m.message().take(300)} (${m.sourceId().substringAfterLast('/')}:${m.lineNumber()})")
                return !BuildConfig.DEBUG
            }
        }
        root.addView(w, FrameLayout.LayoutParams(LayoutParams.MATCH_PARENT, LayoutParams.MATCH_PARENT))
        w.requestFocus()
        w.loadUrl(HOME)
    }

    private fun old(version: String?) {
        trace.line("WebView $version is too old")
        root.addView(TextView(this).apply {
            text = getString(R.string.old_webview)
            textSize = 18f
            setTextColor(Color.WHITE)
            setPadding(96, 96, 96, 96)
        })
    }

    private inner class Client : WebViewClient() {
        override fun shouldInterceptRequest(view: WebView, r: WebResourceRequest): WebResourceResponse {
            val u = r.url
            if (u.scheme != "https" || u.host != HOST) return none(403)
            val path = u.path!!.trimStart('/').ifEmpty { "index.html" }
            return try {
                WebResourceResponse(TYPES[path.substringAfterLast('.')] ?: "application/octet-stream", null, 200, "OK", emptyMap(), assets.open("web/$path"))
            } catch (e: IOException) {
                none(404)
            }
        }

        private fun none(code: Int) = WebResourceResponse("text/plain", "utf-8", code, "No", emptyMap(), ByteArrayInputStream(ByteArray(0)))

        override fun shouldOverrideUrlLoading(view: WebView, r: WebResourceRequest): Boolean {
            val u = r.url
            if (u.host == HOST) return false
            if (r.hasGesture() && (u.scheme == "https" || u.scheme == "http" || u.scheme == "mailto")) runCatching { startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            return true
        }

        override fun onRenderProcessGone(view: WebView, d: RenderProcessGoneDetail): Boolean {
            val again = restarts.down(SystemClock.elapsedRealtime())
            trace.line("the page went down (${if (d.didCrash()) "crashed" else "out of memory"}; ${restarts.all}, ${restarts.inARow} in a row)")
            root.removeAllViews()
            web = null
            view.destroy()
            if (!again) ask() else if (lifecycle.currentState.isAtLeast(Lifecycle.State.STARTED)) start() else gone = true
            return true
        }

        private fun ask() {
            AlertDialog.Builder(this@MainActivity).setTitle(R.string.stopping).setMessage(R.string.stopping_why)
                .setPositiveButton(R.string.again) { _, _ -> restarts.asked(); start() }.setCancelable(false).show()
        }
    }

    // ---- what the page asks for

    private fun on(m: JSONObject) {
        when (val what = m.optString("do")) {
            "ready" -> {
                // A page that started itself again has no flight going.
                awake(false)
                up = true
                trace.line("the game is up")
            }
            "haptic" -> buzz(m.optString("k"))
            "awake" -> awake(m.optBoolean("on"))
            "note" -> trace.line("page: ${m.optString("text").take(400)}")
            "share" -> {
                val b = m.optString("b64")
                if (b.isEmpty()) share(m.optString("name", "unable.md"), m.optString("text"))
                else hand(m.optString("name", "unable.jpg"), Base64.decode(b, Base64.DEFAULT), "image/jpeg", m.optString("text"))
            }
            else -> trace.line("asked for $what")
        }
    }

    /** While somebody flies the screen stays on, stays the way up it is, and other sound gives way to the radio. */
    private fun awake(on: Boolean) {
        if (on) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON) else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
        requestedOrientation = if (on) ActivityInfo.SCREEN_ORIENTATION_LOCKED else ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
        val audio = getSystemService(AudioManager::class.java)
        if (on) audio.requestAudioFocus(focus) else audio.abandonAudioFocusRequest(focus)
    }

    private val focus by lazy {
        AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            // A phone call pauses the flight. A short chime does not.
            .setOnAudioFocusChangeListener { if (it == AudioManager.AUDIOFOCUS_LOSS || it == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) web?.evaluateJavascript("window.unablePause && unablePause()", null) }
            .build()
    }

    private val vibrator: Vibrator by lazy {
        @Suppress("DEPRECATION")
        if (Build.VERSION.SDK_INT >= 31) getSystemService(VibratorManager::class.java).defaultVibrator else getSystemService(Vibrator::class.java)
    }

    private fun buzz(k: String) = vibrator.vibrate(
        VibrationEffect.createPredefined(
            when (k) {
                "tick" -> VibrationEffect.EFFECT_TICK
                "light" -> VibrationEffect.EFFECT_CLICK
                else -> VibrationEffect.EFFECT_HEAVY_CLICK
            },
        ),
    )

    /** The page's report, with the app's own record added under it. */
    private fun share(name: String, text: String) {
        val own = buildString {
            append("\n## The app around the page\n\nrestarts ${restarts.all}, ${motion.says}\n\n${trace.lines().takeLast(24_000)}\n")
            trace.lastCrash()?.let { append("\n## Last crash\n\n$it\n") }
        }
        hand(name, (text + own).toByteArray(), "text/markdown", "")
    }

    /** A file, and a few words to go with it, to whatever the person picks. */
    private fun hand(name: String, data: ByteArray, type: String, words: String) {
        val f = File(File(cacheDir, "out").apply { mkdirs() }, name.replace('/', '-'))
        f.writeBytes(data)
        val u: Uri = FileProvider.getUriForFile(this, "$packageName.files", f)
        val i = Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, u).putExtra(Intent.EXTRA_TITLE, f.name).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
        if (words.isNotEmpty()) i.putExtra(Intent.EXTRA_TEXT, words)
        i.clipData = ClipData.newRawUri(f.name, u)
        startActivity(Intent.createChooser(i, null))
    }

    private fun phone(): String = if (Build.MODEL.startsWith(Build.MANUFACTURER, true)) Build.MODEL else "${Build.MANUFACTURER.replaceFirstChar { it.uppercase() }} ${Build.MODEL}"

    companion object {
        const val HOST = "appassets.androidplatform.net"
        const val HOME = "https://$HOST/"
        private const val NEEDS = 100
        private const val SPLASH = 0xFF0D1319.toInt()
        private val TYPES = mapOf("html" to "text/html", "js" to "text/javascript", "css" to "text/css", "json" to "application/json", "wasm" to "application/wasm", "png" to "image/png", "webp" to "image/webp", "svg" to "image/svg+xml", "mp3" to "audio/mpeg")
    }
}
