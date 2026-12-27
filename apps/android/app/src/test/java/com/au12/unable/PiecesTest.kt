package com.au12.unable

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class PiecesTest {
    private fun up(x: Float, y: Float, z: Float, rotation: Int) = Up.onGlass(x, y, z, rotation, FloatArray(3))

    /** Held upright in front of the face, up is up the screen, whichever long side is on top. */
    @Test fun upIsUpTheGlassEitherWayRound() {
        // Turned a quarter to the left: the phone's own right side points at the sky.
        assertArrayEquals(floatArrayOf(0f, 1f, 0f), up(1f, 0f, 0f, 1), 1e-6f)
        // Turned a quarter to the right: its left side does.
        assertArrayEquals(floatArrayOf(0f, 1f, 0f), up(-1f, 0f, 0f, 3), 1e-6f)
        // A tablet that is made to lie on its side.
        assertArrayEquals(floatArrayOf(0f, 1f, 0f), up(0f, 1f, 0f, 0), 1e-6f)
        assertArrayEquals(floatArrayOf(0f, 1f, 0f), up(0f, -1f, 0f, 2), 1e-6f)
    }

    /** Lying on a table, up comes out of the glass. */
    @Test fun outOfTheGlassStaysOut() {
        for (r in 0..3) assertArrayEquals(floatArrayOf(0f, 0f, 1f), up(0f, 0f, 1f, r), 1e-6f)
    }

    /** Turned like a steering wheel to the right, up leans to the left of the screen, the same both ways round. */
    @Test fun aRightTurnLeansTheSameWay() {
        val s = 0.5f
        val c = 0.8660254f
        assertArrayEquals(floatArrayOf(-s, c, 0f), up(c, s, 0f, 1), 1e-6f)
        assertArrayEquals(floatArrayOf(-s, c, 0f), up(-c, -s, 0f, 3), 1e-6f)
    }

    @Test fun startsAgainByItselfButNotForEver() {
        val r = Restarts()
        for (k in 1..5) {
            r.started(k * 1000L)
            assertTrue(r.down(k * 1000L + 500))
        }
        r.started(6000)
        assertFalse(r.down(6500))
        r.asked()
        r.started(7000)
        assertTrue(r.down(7500))
    }

    @Test fun goingDownWhileAwayIsNoFault() {
        val r = Restarts()
        repeat(20) {
            r.started(it * 1000L)
            r.away()
            assertTrue(r.down(it * 1000L + 200))
        }
    }
}
