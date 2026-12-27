package com.au12.unable

/**
 * When the page's own process goes, because the phone took its memory back or ran out of it, the page starts again,
 * however often that is. Only one that keeps going down within a minute of starting, on screen all the while, is not
 * started a sixth time by itself: then the person is asked. Times are in milliseconds.
 */
class Restarts {
    var all = 0
        private set
    var inARow = 0
        private set
    private var began = Long.MIN_VALUE / 2
    private var wasAway = false

    fun started(now: Long) {
        began = now
        wasAway = false
    }

    fun away() {
        wasAway = true
    }

    /** It went down. Is it to start again by itself? */
    fun down(now: Long): Boolean {
        all++
        inARow = if (wasAway || now - began > 60_000) 0 else inARow + 1
        return inARow <= 5
    }

    fun asked() {
        inARow = 0
    }
}
