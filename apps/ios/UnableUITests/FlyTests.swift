import XCTest

/// The app in the simulator, used the way it is used: it comes up, a flight starts, the levers move, the radio plays.
/// The simulator has no motion sensor, so this one steers by thumb. A picture of each step is kept with the run.
final class FlyTests: XCTestCase {
    private let app = XCUIApplication()
    private var web: XCUIElement { app.webViews.firstMatch }

    override func setUpWithError() throws {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .landscapeLeft
        app.launch()
        XCTAssertTrue(start("Takeoff").waitForExistence(timeout: 180), "the game never came up")
    }
    private func picture(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }
    private func says(_ words: String, _ wait: TimeInterval) -> Bool {
        web.staticTexts.matching(NSPredicate(format: "label CONTAINS[c] %@", words)).firstMatch.waitForExistence(timeout: wait)
    }

    /// One of the three places to start. They are switches to iOS: one of them is always on.
    private func start(_ name: String) -> XCUIElement {
        web.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH %@", "\(name), ")).firstMatch
    }

    /// Tap until it does something. GitHub's machines are at times too busy with the first frames to notice one.
    private func tap(_ button: String, _ worked: (TimeInterval) -> Bool) -> Bool {
        for _ in 0..<5 {
            let b = web.buttons[button].firstMatch
            if b.exists { b.tap() }
            if worked(15) { return true }
        }
        return false
    }

    /// One long walk, so that the app starts only once. On GitHub's machines that alone can take half a minute.
    func testTheWholeWayThrough() {
        picture("01-home")
        // The settings first: nothing is drawn behind them, and the machine can breathe.
        XCTAssertTrue(tap("Settings and help") { web.buttons["Help"].firstMatch.waitForExistence(timeout: $0) }, "the settings don't open")
        picture("02-settings")
        XCTAssertTrue(tap("Help") { says("All 196 pieces", $0) }, "the world did not load whole")
        picture("03-check")
        XCTAssertTrue(tap("Done") { web.buttons["Fly"].waitForExistence(timeout: $0) }, "the settings don't close")
        XCTAssertTrue(tap("Challenges") { web.buttons.matching(NSPredicate(format: "label BEGINSWITH %@", "Skim. ")).firstMatch.waitForExistence(timeout: $0) }, "the challenges don't open")
        picture("04-challenges")
        XCTAssertTrue(tap("Home") { start("Takeoff").waitForExistence(timeout: $0) }, "the challenges don't close")
        start("Takeoff").tap()
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 3))

        XCTAssertTrue(tap("Fly") { says("cleared for takeoff", $0) }, "Fly didn't start the flight, or there is no clearance on the radio")
        picture("05-cleared")
        // Thrust up, by the lever's own length.
        let thrust = web.sliders["Thrust"].exists ? web.sliders["Thrust"] : web.otherElements["Thrust"]
        if thrust.exists {
            thrust.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.88)).press(forDuration: 0.05, thenDragTo: thrust.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)))
        }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 6))
        picture("06-rolling")
        XCTAssertTrue(tap("Pause") { web.buttons["Go on"].waitForExistence(timeout: $0) }, "it doesn't pause")
        picture("07-paused")
    }
}
