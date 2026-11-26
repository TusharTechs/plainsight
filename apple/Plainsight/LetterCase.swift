import Foundation
import CoreGraphics
import Observation

/// One letter being processed. Routing rule: raw text is only ever seen by on-device code and models.
@MainActor @Observable final class LetterCase {
    enum Stage { case reading, review, result }
    struct Step: Identifiable { let id = UUID(); let label: String; var state: String; var note: String = ""; var engine: String = ""; var ms: Double? = nil }

    let image: CGImage
    var stage: Stage = .reading
    var steps: [Step] = []
    var read: ReadLetter?
    let map = TokenMap()
    var baseRedacted = ""
    var redacted = ""
    var redactionMode = ""           // "on-device AI + rules" | "rules + your review"
    var suggestions: [String] = []
    var accepted: Set<String> = []
    var facts: Facts?
    var factsEngine: Engine?
    var deadlineCrop: CGImage?
    var confirmed: Bool?
    var confirmedDeadline: String?
    var explanation: Explanation?
    var explaining = false
    var help: OfficialHelp?
    var helpLoading = false
    var error: String?
    var onDeviceError: String?
    var factsMs: Double?
    var rule: (n: Int, kind: DeadlineRecount.Kind, start: String?, afterService: Bool)?
    var sentFacts: Facts?            // facts as they may leave the device (tokenized once, not during drawing)
    var servedOn: String?
    var region = "California"

    init(image: CGImage) { self.image = image }

    /// Court papers with a counting rule but no printed date (a real summons never prints one). A date the
    /// model "found" that isn't printed in the letter is ignored.
    var needsServed: Bool {
        guard let rule, rule.start == nil, rule.afterService, let f = facts, let r = read else { return false }
        return f.deadline.isEmpty || Dates.lines(for: f.deadline, in: r.lines).isEmpty
    }
    static let recountTypes: Set<String> = ["eviction_notice", "court_summons", "termination_notice", "lease_violation"]

    /// Deadline counted from the day the papers were served (when the letter prints only a rule).
    var served: DeadlineRecount? { guard needsServed, let s = servedOn, let r = read else { return nil }; return DeadlineCheck.fromService(text: r.text, served: s, region: region) }
    /// The date the letter states (or the one counted from service).
    var stated: String? {
        if needsServed { return served?.computed }
        let d = confirmedDeadline ?? facts?.deadline; return (d?.isEmpty ?? true) ? nil : d
    }
    var check: DeadlineRecount? {
        guard !needsServed, let r = read, let d = stated, Self.recountTypes.contains(facts?.docType ?? "") else { return nil }
        return DeadlineCheck.recount(text: r.text, stated: d, region: region)
    }
    /// Headline and reminder use the EARLIER of the stated and recounted dates, to be safe.
    var deadline: String? { if let c = check, c.status == .letterLater { return c.computed }; return stated }
    var daysLeft: Int? { deadline.flatMap { Dates.daysUntil($0) } }
    var docType: String? { facts?.docType }

    /// engine: "device" | "rules" | "cloud" — shown as "what ran where" next to each step.
    private func step(_ label: String, _ state: String, _ note: String = "", engine: String? = nil, ms: Double? = nil) {
        if let i = steps.firstIndex(where: { $0.label == label }) {
            steps[i].state = state; steps[i].note = note
            if let engine { steps[i].engine = engine }; if let ms { steps[i].ms = ms }
        } else { steps.append(Step(label: label, state: state, note: note, engine: engine ?? "", ms: ms)) }
    }

    func start() async {
        step("Reading the letter on this device", "active", engine: "device")
        let t0 = Date()
        do {
            let r = try await TextReader.read(image)
            read = r
            step("Reading the letter on this device", "done", "\(r.lines.count) lines", ms: Date().timeIntervalSince(t0))
            guard r.text.filter({ !$0.isWhitespace }).count >= 40 else {
                step("Reading the letter on this device", "failed")
                error = "We couldn't read this photo. Try again in good light, with the whole page flat and in focus."; return
            }
            baseRedacted = Redactor.rules(r.text, map: map)
            rule = DeadlineCheck.rule(in: r.text)
            var onDeviceFacts: Facts?
            if LetterAI.onDeviceAvailable {
                step("Finding deadlines with private on-device AI", "active", engine: "device")
                let t = Date()
                do { onDeviceFacts = try await LetterAI.extractOnDevice(r.text) } catch { onDeviceError = "\(error)" }
                factsMs = onDeviceFacts == nil ? nil : Date().timeIntervalSince(t)
                step("Finding deadlines with private on-device AI", onDeviceFacts == nil ? "failed" : "done",
                     onDeviceFacts == nil ? "switching to rules + your review" : LetterAI.modelName(.onDevice), ms: factsMs)
            }
            if let onDeviceFacts {
                facts = onDeviceFacts; factsEngine = .onDevice
                locateDeadline()
                step("Hiding names and numbers before anything can leave", "active", engine: "device")
                let te = Date()
                guard let entities = try? await LetterAI.findEntitiesOnDevice(r.text) else {
                    // The model couldn't list names: let the person check the rule-based suggestions instead.
                    step("Hiding names and numbers before anything can leave", "failed", "check the names below")
                    suggestions = Redactor.nameCandidates(baseRedacted); accepted = Set(suggestions)
                    step("Check the names we should hide", "active", engine: "rules")
                    stage = .review; return
                }
                // Union with rule-based name suggestions: a model can miss a name; over-hiding costs less than a leak.
                var merged = entities; merged["NAMES"] = Redactor.nameCandidates(baseRedacted)
                // Then hide any leftover piece of a hidden name ("Mr. Whitcomb" after "Daniel Whitcomb").
                redacted = Redactor.tokenizeKnown(Redactor.apply(merged, to: baseRedacted, map: map), map: map)
                sentFacts = facts.map { Redactor.redactFacts($0, map: map) }
                redactionMode = "on-device AI + rules"
                step("Hiding names and numbers before anything can leave", "done", "\(map.entries.count) details protected", ms: Date().timeIntervalSince(te))
                stage = .result
            } else {
                suggestions = Redactor.nameCandidates(baseRedacted); accepted = Set(suggestions)
                step("Hiding numbers and addresses on this device", "done", "\(map.entries.count) found", engine: "rules")
                step("Check the names we should hide", "active", engine: "rules")
                stage = .review
            }
        } catch { self.error = error.localizedDescription }
    }

    func finishReview() async {
        redacted = Redactor.tokenizeKnown(Redactor.apply(["NAMES": suggestions.filter { accepted.contains($0) }], to: baseRedacted, map: map), map: map)
        defer { sentFacts = facts.map { Redactor.redactFacts($0, map: map) } }
        redactionMode = "rules + your review"
        step("Check the names we should hide", "done", "\(accepted.count) hidden")
        stage = .result
        if facts != nil { return } // on-device facts already found; only the name check was needed
        step("Finding deadlines (redacted text only)", "active", engine: "cloud")
        let tf = Date()
        do { facts = try await LetterAI.extractFromRedacted(redacted); factsEngine = .cloud; factsMs = Date().timeIntervalSince(tf); locateDeadline()
             step("Finding deadlines (redacted text only)", "done", LetterAI.modelName(.cloud), ms: factsMs) }
        catch { self.error = error.localizedDescription; step("Finding deadlines (redacted text only)", "failed") }
    }

    private func locateDeadline() {
        guard !needsServed, let d = facts?.deadline, !d.isEmpty, let r = read else { return }
        deadlineCrop = TextReader.crop(image, to: Dates.lines(for: d, in: r.lines))
    }

    func recount() -> DeadlineRecount? { check ?? served }

    func explain(region: String, language: String, locale: Locale) async {
        if sentFacts == nil { sentFacts = facts.map { Redactor.redactFacts($0, map: map) } }
        guard var sendFacts = sentFacts else { return }
        self.region = region
        explaining = true; defer { explaining = false }
        step("Explaining your options (redacted text only)", "active", engine: "cloud")
        let t = Date()
        var note = "", basis = ""
        if let rc = check, rc.status != .match {
            note = "By the letter's own counting rule the deadline would be \(Dates.long(rc.computed, locale: locale))."
        }
        if let sv = served { basis = "rule: \(sv.n) \(sv.kind.rawValue) days after service; served_on: \(Dates.long(sv.start, locale: locale)); counted_on_device: true" }
        sendFacts.deadline = deadline ?? ""
        do {
            explanation = try await LetterAI.explain(redacted: redacted, facts: sendFacts,
                deadlineText: deadline.map { Dates.long($0, locale: locale) } ?? "",
                urgency: Dates.urgency(docType: sendFacts.docType, daysLeft: daysLeft), region: region, language: language, recountNote: note, basis: basis)
            step("Explaining your options (redacted text only)", "done", LetterAI.modelName(.cloud), ms: Date().timeIntervalSince(t))
        } catch { self.error = error.localizedDescription; step("Explaining your options (redacted text only)", "failed") }
    }

    func findHelp(region: String, place: String, language: String) async {
        guard let docType else { return }
        helpLoading = true; defer { helpLoading = false }
        step("Searching for official help (letter type + place only)", "active", engine: "cloud")
        let t = Date()
        do { help = try await LetterAI.findOfficialHelp(docType: docType, region: region, place: place, language: language)
             step("Searching for official help (letter type + place only)", "done", ms: Date().timeIntervalSince(t)) }
        catch { self.error = error.localizedDescription; step("Searching for official help (letter type + place only)", "failed") }
    }

    func restore(_ s: String) -> String { map.restore(s) }
}
