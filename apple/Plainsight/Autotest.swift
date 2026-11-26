#if DEBUG
import Foundation
import SwiftUI
import ImageIO

/// Debug-only end-to-end check: PLAINSIGHT_AUTOTEST=<sample name> runs a bundled fictional sample through
/// the full pipeline in the real app UI and prints the results, then quits.
@MainActor enum Autotest {
    static func runIfRequested(show: (LetterCase) -> Void) async {
        guard let name = ProcessInfo.processInfo.environment["PLAINSIGHT_AUTOTEST"],
              let img = Samples.all.first(where: { $0.id == name }).flatMap({ Samples.image($0) })
                ?? Bundle.main.url(forResource: name, withExtension: "jpg").flatMap(loadCGImage) else { return }
        let place = ProcessInfo.processInfo.environment["PLAINSIGHT_PLACE"] ?? ""
        let c = LetterCase(image: img); show(c)
        let t = Date()
        await c.start()
        if c.stage == .review { await c.finishReview() }
        if c.needsServed { c.servedOn = DeadlineCheck.iso(Calendar.current.date(byAdding: .day, value: -1, to: .now)!) } // "Yesterday"
        func out(_ s: String) { print("AUTOTEST " + s); fflush(stdout) }
        out("onDevice=\(LetterAI.onDeviceStatus) facts=\(c.facts.map { "\($0)" } ?? "nil") engine=\(c.factsEngine?.rawValue ?? "nil")")
        out("onDeviceError=\(c.onDeviceError?.prefix(300) ?? "none")")
        out("needsServed=\(c.needsServed) deadline=\(c.deadline ?? "nil") safeFacts=\(c.safeFacts.map { "\($0.deadlineReason) | \($0.action) | \($0.summary)" } ?? "nil")")
        out("crop=\(c.deadlineCrop != nil) mode=\(c.redactionMode) protected=\(c.map.entries.map(\.value).joined(separator: " | "))")
        out("sent=\(c.redacted.replacingOccurrences(of: "\n", with: " ⏎ "))")
        if let rc = c.recount(region: "California") { out("recount stated=\(rc.stated) computed=\(rc.computed) status=\(rc.status) skipped=\(rc.days.filter { $0.skipped != nil }.map { $0.holidayName ?? $0.skipped! })") } else { out("recount none") }
        out("steps=\(c.steps.map { "\($0.label)[\($0.engine)]" }.joined(separator: " > "))")
        c.confirmed = true
        await c.explain(region: "California", language: "Español", locale: Locale(identifier: "es_US"))
        out("explanation=\(c.explanation.map { c.restore($0.headline) + " || " + c.restore($0.deadline_explained) } ?? "nil") error=\(c.error ?? "none")")
        await c.findHelp(region: "California", place: place, language: "English")
        out("help sources=\(c.help?.sources.count ?? -1) entryPoint=\(!(c.help?.searchEntryPointHTML.isEmpty ?? true)) first=\(c.help?.text.prefix(160) ?? "") error=\(c.error ?? "none")")
        out(String(format: "total=%.1fs", Date().timeIntervalSince(t)))
        if ProcessInfo.processInfo.environment["PLAINSIGHT_SNAPSHOT"] != nil {
            let path = FileManager.default.temporaryDirectory.appendingPathComponent("plainsight-case.png").path // sandbox-writable
            let r = ImageRenderer(content: CaseView(c: c, close: {}).padding(20).frame(width: 760).background(Color.white))
            r.scale = 1
            if let img = r.cgImage, let dest = CGImageDestinationCreateWithURL(URL(fileURLWithPath: path) as CFURL, "public.png" as CFString, 1, nil) {
                CGImageDestinationAddImage(dest, img, nil); CGImageDestinationFinalize(dest); out("snapshot=\(path)")
            }
        }
        if ProcessInfo.processInfo.environment["PLAINSIGHT_STAY"] == nil { exit(0) }
    }
}
#endif
