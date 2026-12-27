import Foundation

/// What the app itself writes down, one line an event: starts, restarts, trouble. The newest quarter megabyte is kept.
final class Trace {
    private let file: URL, crash: URL, io = DispatchQueue(label: "trace")
    private static let most = 256 * 1024
    init(_ dir: URL) {
        try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        file = dir.appendingPathComponent("trace.log")
        crash = dir.appendingPathComponent("crash.txt")
    }
    static func now() -> String {
        let f = ISO8601DateFormatter()
        f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
        return f.string(from: Date())
    }
    func line(_ what: String) {
        let l = "\(Trace.now()) \(what)\n"
        io.async { [file] in
            guard let h = try? FileHandle(forWritingTo: file) else { try? Data(l.utf8).write(to: file, options: .atomic); return }
            let size = (try? h.seekToEnd()) ?? 0
            if size < Trace.most { try? h.write(contentsOf: Data(l.utf8)); try? h.close(); return }
            // Full: the older half goes.
            try? h.close()
            var s = String((try? String(contentsOf: file, encoding: .utf8))?.suffix(Trace.most / 2) ?? "")
            if let n = s.firstIndex(of: "\n") { s = String(s[s.index(after: n)...]) }
            try? Data((s + l).utf8).write(to: file, options: .atomic)
        }
    }
    func lines() -> String { io.sync { (try? String(contentsOf: file, encoding: .utf8)) ?? "" } }
    func lastCrash() -> String? { try? String(contentsOf: crash, encoding: .utf8) }
    func wentDown(_ what: String) { try? what.write(to: crash, atomically: true, encoding: .utf8) }
}
