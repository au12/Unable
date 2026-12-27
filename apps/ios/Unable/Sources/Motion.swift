import CoreMotion
import UIKit

/// Which way is up, from the phone's fused motion sensor. One reading a frame, the newest there is.
final class Motion {
    var onUp: (Double, Double, Double) -> Void = { _, _, _ in }
    private let m = CMMotionManager()
    private var link: CADisplayLink?
    private var count = 0

    var says: String { m.isDeviceMotionAvailable ? "motion \(m.isDeviceMotionActive ? "on" : "off"), \(count) readings" : "no motion sensor" }

    func start() {
        guard m.isDeviceMotionAvailable, link == nil else { return }
        m.deviceMotionUpdateInterval = 1.0 / 100
        m.startDeviceMotionUpdates()
        let l = CADisplayLink(target: self, selector: #selector(tick))
        l.add(to: .main, forMode: .common)
        link = l
    }
    func stop() {
        link?.invalidate()
        link = nil
        m.stopDeviceMotionUpdates()
    }
    @objc private func tick() {
        guard let g = m.deviceMotion?.gravity else { return }
        count += 1
        onUp(-g.x, -g.y, -g.z)
    }
}

/// Birds, water and the click of the flap lever.
final class Feel {
    private let tick = UISelectionFeedbackGenerator()
    private let light = UIImpactFeedbackGenerator(style: .medium)
    private let heavy = UIImpactFeedbackGenerator(style: .heavy)
    func play(_ k: String) {
        switch k {
        case "tick": tick.selectionChanged(); tick.prepare()
        case "light": light.impactOccurred(); light.prepare()
        default: heavy.impactOccurred(intensity: 1); heavy.prepare()
        }
    }
}
