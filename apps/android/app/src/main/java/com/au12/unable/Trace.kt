package com.au12.unable

import java.io.File
import java.time.Instant
import java.util.concurrent.Executors

/** What the app itself writes down, one line an event: starts, restarts, trouble. The newest quarter megabyte is kept. */
class Trace(dir: File) {
    private val file = File(dir, "trace.log")
    private val crash = File(dir, "crash.txt")
    private val io = Executors.newSingleThreadExecutor()

    init {
        dir.mkdirs()
    }

    fun line(what: String) {
        val l = "${Instant.now().toString().take(23)}Z $what\n"
        io.execute {
            runCatching {
                if (file.length() > MOST) file.writeText(file.readText().takeLast(MOST / 2).substringAfter('\n'))
                file.appendText(l)
            }
        }
    }

    fun lines(): String = io.submit<String> { runCatching { file.readText() }.getOrDefault("") }.get()

    fun lastCrash(): String? = crash.takeIf { it.exists() }?.readText()

    /** The last thing that went wrong is written before the app goes down. */
    fun catchCrashes(version: String) {
        val was = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { t, e ->
            runCatching { crash.writeText("${Instant.now()} Unable $version, ${t.name}\n${e.stackTraceToString().take(12_000)}") }
            was?.uncaughtException(t, e)
        }
    }

    private companion object {
        const val MOST = 256 * 1024
    }
}
