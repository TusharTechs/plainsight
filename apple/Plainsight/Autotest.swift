#if DEBUG
import Foundation
import SwiftUI
import ImageIO
#if os(macOS)
import AppKit
import Darwin
#else
import UIKit
#endif

/// Debug-only end-to-end check: PLAINSIGHT_AUTOTEST=<sample name> runs a bundled fictional sample through
/// the full pipeline in the real app UI and prints the results, then quits.
@MainActor enum Autotest {
    #if os(iOS)
    private static func scrollView(in v: UIView?) -> UIScrollView? {
        guard let v else { return nil }
        if let s = v as? UIScrollView, s.contentSize.height > s.bounds.height + 20 { return s }
        for sub in v.subviews { if let s = scrollView(in: sub) { return s } }
        return nil
    }
    static func scroll(to fraction: CGFloat) async {
        let win = UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first
        guard let sv = scrollView(in: win) else { return }
        let maxY = max(0, sv.contentSize.height - sv.bounds.height + sv.adjustedContentInset.bottom)
        UIView.animate(withDuration: 1.0, delay: 0, options: .curveEaseInOut) { sv.contentOffset = CGPoint(x: 0, y: -sv.adjustedContentInset.top + maxY * fraction) }
        try? await Task.sleep(for: .seconds(1.05))
    }
    #endif
    #if os(macOS)
    /// PLAINSIGHT_RECORD: the app captures its own window ~12x a second into its temp folder (no screen-recording
    /// permission needed; it only ever draws itself). Used to film the demo video.
    static var frameIndex = 0
    private static func scrollView(in v: NSView?) -> NSScrollView? {
        guard let v else { return nil }
        if let s = v as? NSScrollView, (s.documentView?.frame.height ?? 0) > s.contentView.bounds.height { return s }
        for sub in v.subviews { if let s = scrollView(in: sub) { return s } }
        return nil
    }
    /// Smoothly scrolls the case view to a fraction of its height (0 = top, 1 = bottom).
    static func scroll(to fraction: CGFloat) async {
        guard let sv = scrollView(in: NSApp.windows.first?.contentView), let doc = sv.documentView else { return }
        let maxY = max(0, doc.frame.height - sv.contentView.bounds.height)
        let target = doc.isFlipped ? maxY * fraction : maxY * (1 - fraction)
        let from = sv.contentView.bounds.origin.y, steps = 30
        for i in 1...steps {
            let k = Double(i) / Double(steps), e = k < 0.5 ? 2 * k * k : 1 - pow(-2 * k + 2, 2) / 2
            sv.contentView.setBoundsOrigin(NSPoint(x: 0, y: from + (target - from) * e)); sv.reflectScrolledClipView(sv.contentView)
            try? await Task.sleep(for: .milliseconds(33))
        }
    }
    static func startRecording() {
        let dir = FileManager.default.temporaryDirectory.appendingPathComponent("plainsight-frames", isDirectory: true)
        try? FileManager.default.removeItem(at: dir); try? FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        print("AUTOTEST frames=\(dir.path)"); fflush(stdout)
        if let w = NSApp.windows.first { w.setFrame(NSRect(x: 0, y: 0, width: 860, height: 2300), display: true) }
        let start = Date()
        Timer.scheduledTimer(withTimeInterval: 1.0 / 12, repeats: true) { _ in
            MainActor.assumeIsolated {
                // An app may always capture its own windows; this Core Graphics call is looked up at run time
                // because the current SDK marks it obsolete.
                typealias Capture = @convention(c) (CGRect, UInt32, UInt32, UInt32) -> Unmanaged<CGImage>?
                guard let w = NSApp.windows.first, let sym = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "CGWindowListCreateImage") else { return }
                let capture = unsafeBitCast(sym, to: Capture.self)
                // kCGWindowListOptionIncludingWindow = 1 << 3, kCGWindowImageBoundsIgnoreFraming = 1 << 0, BestResolution = 1 << 3
                guard let cg = capture(.null, 1 << 3, UInt32(w.windowNumber), (1 << 0) | (1 << 3))?.takeRetainedValue() else { return }
                let rep = NSBitmapImageRep(cgImage: cg)
                guard let data = rep.representation(using: .jpeg, properties: [.compressionFactor: 0.88]) else { return }
                let t = Int(Date().timeIntervalSince(start) * 1000)
                try? data.write(to: dir.appendingPathComponent(String(format: "%05d-%07d.jpg", frameIndex, t))); frameIndex += 1
            }
        }
    }
    #endif

    static func runIfRequested(show: (LetterCase) -> Void) async {
        guard let name = ProcessInfo.processInfo.environment["PLAINSIGHT_AUTOTEST"],
              let img = Samples.all.first(where: { $0.id == name }).flatMap({ Samples.image($0) })
                ?? Bundle.main.url(forResource: name, withExtension: "jpg").flatMap(loadCGImage) else { return }
        let place = ProcessInfo.processInfo.environment["PLAINSIGHT_PLACE"] ?? ""
        let recording = ProcessInfo.processInfo.environment["PLAINSIGHT_RECORD"] != nil
        #if os(macOS)
        if recording { startRecording() }
        #endif
        func pause(_ s: Double) async { if recording { try? await Task.sleep(for: .seconds(s)) } }
        await pause(1.5)
        let c = LetterCase(image: img); show(c)
        let t = Date()
        await c.start()
        await pause(2.0)
        if c.stage == .review { await c.finishReview() }
        await pause(2.5)
        if c.needsServed { c.servedOn = DeadlineCheck.iso(Calendar.current.date(byAdding: .day, value: -1, to: .now)!) } // "Yesterday"
        await pause(2.5)
        if recording { await scroll(to: 0.3); await pause(3.0); await scroll(to: 0.62); await pause(3.0); await scroll(to: 1.0); await pause(2.0) }
        func out(_ s: String) { print("AUTOTEST " + s); fflush(stdout) }
        out("onDevice=\(LetterAI.onDeviceStatus) facts=\(c.facts.map { "\($0)" } ?? "nil") engine=\(c.factsEngine?.rawValue ?? "nil")")
        out("onDeviceError=\(c.onDeviceError?.prefix(300) ?? "none")")
        out("needsServed=\(c.needsServed) deadline=\(c.deadline ?? "nil") safeFacts=\(c.sentFacts.map { "\($0.deadlineReason) | \($0.action) | \($0.summary)" } ?? "nil")")
        out("crop=\(c.deadlineCrop != nil) mode=\(c.redactionMode) protected=\(c.map.entries.map(\.value).joined(separator: " | "))")
        out("sent=\(c.redacted.replacingOccurrences(of: "\n", with: " ⏎ "))")
        if let rc = c.recount() { out("recount stated=\(rc.stated) computed=\(rc.computed) status=\(rc.status) skipped=\(rc.days.filter { $0.skipped != nil }.map { $0.holidayName ?? $0.skipped! })") } else { out("recount none") }
        out("steps=\(c.steps.map { "\($0.label)[\($0.engine)]" }.joined(separator: " > "))")
        c.confirmed = true
        await pause(1.0)
        await c.explain(region: "California", language: recording ? "English" : "Español", locale: Locale(identifier: recording ? "en_US" : "es_US"))
        if recording { await pause(0.8); await scroll(to: 1.0); await pause(4.0) }
        out("explanation=\(c.explanation.map { c.restore($0.headline) + " || " + c.restore($0.deadline_explained) } ?? "nil") error=\(c.error ?? "none")")
        await c.findHelp(region: "California", place: place, language: "English")
        if recording { await pause(0.5); await scroll(to: 1.0) }
        out("help sources=\(c.help?.sources.count ?? -1) entryPoint=\(!(c.help?.searchEntryPointHTML.isEmpty ?? true)) first=\(c.help?.text.prefix(160) ?? "") error=\(c.error ?? "none")")
        out(String(format: "total=%.1fs", Date().timeIntervalSince(t)))
        await pause(3.0)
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
