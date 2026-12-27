package com.au12.unable

import android.content.Context
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.view.Surface

/** An up arrow as the phone feels it, turned into the glass's own axes: x to the right, y up the screen, z out of it. */
object Up {
    /** The sensor speaks in the device's natural axes, whichever way the screen is turned now. */
    fun onGlass(x: Float, y: Float, z: Float, rotation: Int, out: FloatArray): FloatArray {
        when (rotation) {
            Surface.ROTATION_90 -> { out[0] = -y; out[1] = x }
            Surface.ROTATION_180 -> { out[0] = -x; out[1] = -y }
            Surface.ROTATION_270 -> { out[0] = y; out[1] = -x }
            else -> { out[0] = x; out[1] = y }
        }
        out[2] = z
        return out
    }
}

/** Which way is up, from the phone's fused gravity sensor, or from the plain accelerometer where there is no other. */
class Motion(context: Context, private val rotation: () -> Int, private val onUp: (FloatArray) -> Unit) : SensorEventListener {
    private val sensors = context.getSystemService(SensorManager::class.java)
    private val fused: Sensor? = sensors.getDefaultSensor(Sensor.TYPE_GRAVITY)
    private val sensor: Sensor? = fused ?: sensors.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)
    private val up = FloatArray(3)
    private val calm = FloatArray(3)
    private var count = 0L
    private var on = false

    val says: String get() = if (sensor == null) "no motion sensor" else "${if (fused != null) "gravity" else "accelerometer"} ${if (on) "on" else "off"}, $count readings"

    fun start() {
        if (on || sensor == null) return
        // A hundred times a second, so that no frame repeats an old reading.
        on = sensors.registerListener(this, sensor, 10_000)
    }

    fun stop() {
        if (on) sensors.unregisterListener(this)
        on = false
    }

    override fun onSensorChanged(e: SensorEvent) {
        count++
        // A bare accelerometer also feels the hands shake; a tenth of a second of smoothing takes that out.
        val k = if (fused != null || count == 1L) 1f else 0.2f
        for (i in 0..2) calm[i] += (e.values[i] / 9.80665f - calm[i]) * k
        onUp(Up.onGlass(calm[0], calm[1], calm[2], rotation(), up))
    }

    override fun onAccuracyChanged(s: Sensor?, a: Int) = Unit
}
