package com.au12.unable

import android.accessibilityservice.AccessibilityService
import android.app.Instrumentation
import android.app.UiAutomation
import android.graphics.Bitmap
import android.graphics.PointF
import android.os.Bundle
import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.Surface
import android.view.accessibility.AccessibilityNodeInfo
import android.webkit.WebView
import android.widget.FrameLayout
import androidx.lifecycle.Lifecycle
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONTokener
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.FixMethodOrder
import org.junit.Test
import org.junit.runner.RunWith
import org.junit.runners.MethodSorters
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit

/**
 * The whole app on an emulator or a phone, used the way it is used: a tap to start, levers dragged, the motion
 * sensor heard, the back gesture, a report shared, the page's process gone. A picture of each is kept.
 */
@RunWith(AndroidJUnit4::class)
@FixMethodOrder(MethodSorters.NAME_ASCENDING)
class RunsTest {
    private val at = InstrumentationRegistry.getInstrumentation()
    private val ui: UiAutomation = at.uiAutomation
    private val app = at.targetContext

    // ---- hands and eyes

    private fun say(s: String) = at.sendStatus(0, Bundle().apply { putString(Instrumentation.REPORT_KEY_STREAMRESULT, "\n    $s") })

    private fun until(what: String, wait: Long = 40, f: () -> Boolean) {
        val end = SystemClock.uptimeMillis() + wait * 1000
        while (SystemClock.uptimeMillis() < end) {
            if (runCatching(f).getOrDefault(false)) return
            SystemClock.sleep(200)
        }
        picture("wrong")
        throw AssertionError(what)
    }

    /** The phone's own "… isn't responding" lies over everything and catches the touches. Told to wait, it goes. */
    private fun clear() {
        val r = ui.rootInActiveWindow ?: return
        if (r.packageName != "android" || r.findAccessibilityNodeInfosByText("responding").isEmpty()) return
        var n: AccessibilityNodeInfo? = r.findAccessibilityNodeInfosByText("Wait").firstOrNull()
        while (n != null && !n.isClickable) n = n.parent
        n?.performAction(AccessibilityNodeInfo.ACTION_CLICK)
        SystemClock.sleep(800)
    }

    private fun picture(name: String) {
        clear()
        SystemClock.sleep(2500) // an emulator has the words a moment before it has drawn them
        val f = File(app.getExternalFilesDir(null), "$name.png")
        ui.takeScreenshot()?.let { b -> f.outputStream().use { b.compress(Bitmap.CompressFormat.PNG, 100, it) } }
    }

    private fun page(s: ActivityScenario<MainActivity>): WebView {
        var w: WebView? = null
        until("no page") {
            s.onActivity { w = (it.findViewById<FrameLayout>(android.R.id.content).getChildAt(0) as FrameLayout).getChildAt(0) as? WebView }
            w != null
        }
        return w!!
    }

    private fun js(w: WebView, code: String, wait: Long = 60): String {
        val l = CountDownLatch(1)
        var r = "null"
        w.post { w.evaluateJavascript("(() => { try { return String((() => { $code })()) } catch (e) { return 'E ' + e } })()") { r = it; l.countDown() } }
        assertTrue("the page doesn't answer", l.await(wait, TimeUnit.SECONDS))
        return JSONTokener(r).nextValue().toString()
    }

    private fun yes(w: WebView, code: String) = js(w, "return !!($code)") == "true"

    private fun up(w: WebView) = until("the game never came up", 180) { yes(w, "window.unable && unable.state === 'ready'") }

    /** Each finger along its own path, as a hand would. */
    private fun fingers(vararg paths: Pair<PointF, PointF>, steps: Int = 12) {
        clear()
        val down = SystemClock.uptimeMillis()
        val n = paths.size
        val props = Array(n) { i -> MotionEvent.PointerProperties().apply { id = i; toolType = MotionEvent.TOOL_TYPE_FINGER } }
        fun send(action: Int, k: Int, count: Int) {
            val c = Array(count) { i ->
                MotionEvent.PointerCoords().apply {
                    val (a, b) = paths[i]
                    x = a.x + (b.x - a.x) * k / steps
                    y = a.y + (b.y - a.y) * k / steps
                    pressure = 1f
                    size = 1f
                }
            }
            val e = MotionEvent.obtain(down, SystemClock.uptimeMillis(), action, count, props, c, 0, 0, 1f, 1f, 0, 0, InputDevice.SOURCE_TOUCHSCREEN, 0)
            ui.injectInputEvent(e, true)
            e.recycle()
        }
        send(MotionEvent.ACTION_DOWN, 0, 1)
        for (i in 1 until n) send(MotionEvent.ACTION_POINTER_DOWN or (i shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), 0, i + 1)
        if (paths.any { (a, b) -> a != b }) for (k in 1..steps) {
            send(MotionEvent.ACTION_MOVE, k, n)
            SystemClock.sleep(16)
        } else SystemClock.sleep(60)
        for (i in n - 1 downTo 1) send(MotionEvent.ACTION_POINTER_UP or (i shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), steps, i + 1)
        send(MotionEvent.ACTION_UP, steps, 1)
    }

    /** A place on the page, in its own pixels, as a place on the glass. */
    private fun glass(w: WebView, x: Float, y: Float): PointF {
        val p = IntArray(2)
        at.runOnMainSync { w.getLocationOnScreen(p) }
        val k = w.width / js(w, "return innerWidth").toFloat()
        return PointF(p[0] + x * k, p[1] + y * k)
    }

    private fun box(w: WebView, find: String): List<Float> {
        var r = ""
        until("nothing on the page: $find") {
            r = js(w, "const e = $find; if (!e || !e.getClientRects().length) return ''; const q = e.getBoundingClientRect(); return [q.x, q.y, q.width, q.height].join()")
            r.isNotEmpty() && !r.startsWith("E ")
        }
        return r.split(',').map { it.toFloat() }
    }

    private fun tap(w: WebView, find: String) {
        val (x, y, dx, dy) = box(w, find)
        val p = glass(w, x + dx / 2, y + dy / 2)
        fingers(p to p)
        SystemClock.sleep(300)
    }

    private fun labeled(name: String) = "[...document.querySelectorAll('button, [role=slider], [role=switch]')].find((e) => (e.getAttribute('aria-label') || e.textContent).trim().startsWith('$name') && e.getClientRects().length)"

    /** From the runway, with one tap on Fly. A machine that has just started may miss the first. */
    private fun start(w: WebView) {
        until("the runway wasn't picked", 90) {
            if (!yes(w, "unable.flight.start === 'runway'")) tap(w, labeled("Takeoff"))
            yes(w, "unable.flight.start === 'runway'")
        }
        until("a tap didn't start the flight", 90) {
            if (yes(w, "unable.state === 'ready'")) tap(w, labeled("Fly"))
            SystemClock.sleep(1500)
            yes(w, "unable.state === 'flying'")
        }
    }

    private fun back() {
        ui.performGlobalAction(AccessibilityService.GLOBAL_ACTION_BACK)
        SystemClock.sleep(900)
    }

    // ---- the tests

    @Test fun a_comesUpWhole() {
        val t0 = SystemClock.uptimeMillis()
        ActivityScenario.launch(MainActivity::class.java).use { s ->
            val w = page(s)
            up(w)
            say("ready after ${SystemClock.uptimeMillis() - t0} ms")
            assertEquals("android", js(w, "return window.__UNABLE_HOST__.platform"))
            assertEquals("196", js(w, "return unable.world.tiles.length"))
            say(js(w, "const x = unable.gl.getExtension('WEBGL_debug_renderer_info'); return unable.gl.getParameter(x.UNMASKED_RENDERER_WEBGL) + ', ' + unable.scene.kind + ', ' + innerWidth + ' by ' + innerHeight"))
            assertTrue("it isn't on its side", yes(w, "innerWidth > innerHeight"))
            assertTrue("the flight isn't drawn on the three cards", yes(w, "((l) => l.length === 3 && l.every((e) => e.getBoundingClientRect().width > 60))([...document.querySelectorAll('.partline')])"))
            until("the motion sensor is never heard", 20) { yes(w, "unable.input.tilting") }
            SystemClock.sleep(1500)
            picture("01-ready")
        }
    }

    @Test fun b_oneTapAndTheLevers() = ActivityScenario.launch(MainActivity::class.java).use { s ->
        val w = page(s)
        up(w)
        start(w)
        until("there is no sound", 20) { yes(w, "unable.sound.ctx && unable.sound.ctx.state === 'running'") }
        val (x, y, dx, dy) = box(w, labeled("Thrust"))
        fingers(glass(w, x + dx / 2, y + dy * 0.9f) to glass(w, x + dx / 2, y + dy * 0.02f), steps = 24)
        until("the thrust lever didn't follow the finger") { js(w, "return unable.flight.c.throttle").toFloat() > 0.9f }
        val f = box(w, labeled("Flaps"))
        fingers(glass(w, f[0] + f[2] / 2, f[1] + f[3] * 0.5f) to glass(w, f[0] + f[2] / 2, f[1] + f[3] * 0.75f), steps = 24)
        until("the flaps didn't follow the finger") { js(w, "return unable.flight.c.flaps").toFloat() >= 3f }
        until("it doesn't roll", 60) { js(w, "return unable.flight.a.gs").toFloat() > 5f }
        picture("02-rolling")
        say("frames a second: ${js(w, "return unable.quality.fps.toFixed(1) + ' at ' + unable.canvas.width + ' by ' + unable.canvas.height")}")
    }

    @Test fun c_backClosesWhatIsOpenThenLeaves() {
        val s = ActivityScenario.launch(MainActivity::class.java)
        val w = page(s)
        up(w)
        start(w)
        back()
        until("back didn't pause the flight") { yes(w, "unable.state === 'paused'") }
        picture("03-paused")
        back()
        until("back didn't go to the first screen") { yes(w, "unable.state === 'ready'") }
        back()
        until("back didn't put the app away") { s.state != Lifecycle.State.RESUMED }
        s.close()
    }

    @Test fun d_theOtherWayRound() = ActivityScenario.launch(MainActivity::class.java).use { s ->
        val w = page(s)
        up(w)
        js(w, "window.__same = 1; return 1")
        try {
            for (r in intArrayOf(UiAutomation.ROTATION_FREEZE_270, UiAutomation.ROTATION_FREEZE_90)) {
                ui.setRotation(r)
                SystemClock.sleep(2500)
                assertTrue("it started over when it was turned", yes(w, "window.__same === 1 && innerWidth > innerHeight"))
                var now = -1
                s.onActivity { now = it.display?.rotation ?: -1 }
                say("turned to ${mapOf(Surface.ROTATION_90 to "90", Surface.ROTATION_270 to "270")[now] ?: now}, up is ${js(w, "return [unable.input.up.x, unable.input.up.y, unable.input.up.z].map((v) => v.toFixed(2)).join(' ')")}")
            }
        } finally {
            ui.setRotation(UiAutomation.ROTATION_UNFREEZE)
        }
    }

    @Test fun e_theReportGoesOut() = ActivityScenario.launch(MainActivity::class.java).use { s ->
        val w = page(s)
        up(w)
        // The test before this one turned the phone, and a tap while the system turns it back goes nowhere.
        until("Settings didn't open", 90) {
            if (!yes(w, "document.querySelector('.settings')")) tap(w, "document.querySelector('[aria-label^=\"Settings\"]')")
            SystemClock.sleep(1500)
            yes(w, "document.querySelector('.settings')")
        }
        SystemClock.sleep(600)
        picture("04-settings")
        js(w, "[...document.querySelectorAll('.settings button')].find((e) => e.getAttribute('aria-label') === 'Help').click(); return 1")
        until("no self-check") { yes(w, "/All 196 pieces/.test(document.querySelector('.settings').textContent)") }
        picture("05-check")
        js(w, "[...document.querySelectorAll('.settings button')].find((e) => /report/i.test(e.textContent)).click(); return 1")
        until("the share sheet didn't open", 40) { ui.rootInActiveWindow?.packageName?.toString().let { it != null && it != app.packageName } }
        SystemClock.sleep(1200)
        picture("06-share")
        val f = File(app.cacheDir, "out").walk().firstOrNull { it.name.endsWith(".md") }
        assertTrue("no report", f != null && f.readText().let { "The app around the page" in it && "gravity" in it || "accelerometer" in it })
        back()
    }

    @Test fun f_aLostPageComesBack() = ActivityScenario.launch(MainActivity::class.java).use { s ->
        val w = page(s)
        up(w)
        w.post { w.loadUrl("chrome://crash") }
        until("the page didn't start again", 60) { page(s) !== w }
        up(page(s))
        picture("07-back-again")
    }
}
