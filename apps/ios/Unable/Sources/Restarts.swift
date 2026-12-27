import Foundation

/// When the page's own process goes, because the phone took its memory back or ran out of it, the page starts again,
/// however often that is. Only one that keeps going down within a minute of starting, on screen all the while, is not
/// started a sixth time by itself: then the person is asked.
struct Restarts {
    private(set) var all = 0, inARow = 0
    private var began = Date.distantPast, wasAway = false
    mutating func started(_ now: Date = Date()) { began = now; wasAway = false }
    mutating func away() { wasAway = true }
    /// It went down. Is it to start again by itself?
    mutating func down(_ now: Date = Date()) -> Bool {
        all += 1
        inARow = wasAway || now.timeIntervalSince(began) > 60 ? 0 : inARow + 1
        return inARow <= 5
    }
    mutating func asked() { inARow = 0 }
}
