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
        XCTAssertTrue(web.buttons["Runway"].waitForExistence(timeout: 180), "the game never came up")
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

    func testAFlightStarts() {
        picture("01-ready")
        web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).tap()
        XCTAssertTrue(says("Both thumbs", 30) || says("cleared for takeoff", 5), "the first tap did nothing")
        web.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.62)).tap()
        XCTAssertTrue(says("cleared for takeoff", 60), "no clearance on the radio")
        picture("02-cleared")
        // Throttle up, by the lever's own length.
        let throttle = web.sliders["Throttle"].exists ? web.sliders["Throttle"] : web.otherElements["Throttle"]
        if throttle.exists {
            throttle.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.88)).press(forDuration: 0.05, thenDragTo: throttle.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.05)))
        }
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 4))
        picture("03-throttle")
    }

    func testSettingsAndTheCheck() {
        web.buttons["Settings and help"].firstMatch.tap()
        XCTAssertTrue(says("Flying", 20))
        picture("04-settings")
        web.buttons["Help and support"].firstMatch.tap()
        XCTAssertTrue(says("All 196 pieces", 20), "the world did not load whole")
        picture("05-check")
    }
}
