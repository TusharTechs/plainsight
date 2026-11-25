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

    init(image: CGImage) { self.image = image }

    var deadline: String? { let d = confirmedDeadline ?? facts?.deadline; return (d?.isEmpty ?? true) ? nil : d }
    var daysLeft: Int? { deadline.flatMap { Dates.daysUntil($0) } }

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
            baseRedacted = Redactor.rules(r.text, map: map)
            var onDeviceFacts: Facts?
            if LetterAI.onDeviceAvailable {
                step("Finding deadlines with private on-device AI", "active", engine: "device")
                let t = Date()
                do { onDeviceFacts = try await LetterAI.extractOnDevice(r.text) } catch { onDeviceError = "\(error)" }
                step("Finding deadlines with private on-device AI", onDeviceFacts == nil ? "failed" : "done",
                     onDeviceFacts == nil ? "switching to rules + your review" : "", ms: onDeviceFacts == nil ? nil : Date().timeIntervalSince(t))
            }
            if let onDeviceFacts {
                facts = onDeviceFacts; factsEngine = .onDevice
                locateDeadline()
                step("Hiding names and numbers before anything can leave", "active", engine: "device")
                let te = Date()
                let entities = (try? await LetterAI.findEntitiesOnDevice(r.text)) ?? [:]
                // Union with rule-based name suggestions: a model can miss a name; over-hiding costs less than a leak.
                var merged = entities; merged["NAMES"] = Redactor.nameCandidates(baseRedacted)
                redacted = Redactor.apply(merged, to: baseRedacted, map: map)
                redactionMode = entities.isEmpty ? "rules only" : "on-device AI + rules"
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
        redacted = Redactor.apply(["NAMES": suggestions.filter { accepted.contains($0) }], to: baseRedacted, map: map)
        redactionMode = "rules + your review"
        step("Check the names we should hide", "done", "\(accepted.count) hidden")
        stage = .result
        step("Finding deadlines (redacted text only)", "active", engine: "cloud")
        let tf = Date()
        do { facts = try await LetterAI.extractFromRedacted(redacted); factsEngine = .cloud; locateDeadline()
             step("Finding deadlines (redacted text only)", "done", ms: Date().timeIntervalSince(tf)) }
        catch { self.error = error.localizedDescription; step("Finding deadlines (redacted text only)", "failed") }
    }

    private func locateDeadline() {
        guard let d = facts?.deadline, !d.isEmpty, let r = read else { return }
        deadlineCrop = TextReader.crop(image, to: Dates.lines(for: d, in: r.lines))
    }

    func recount(region: String) -> DeadlineRecount? {
        guard let r = read, let d = facts?.deadline, !d.isEmpty else { return nil }
        return DeadlineCheck.recount(text: r.text, stated: d, region: region)
    }

    func explain(region: String, language: String, locale: Locale) async {
        guard let facts else { return }
        explaining = true; defer { explaining = false }
        step("Explaining your options (redacted text only)", "active", engine: "cloud")
        let t = Date()
        var note = ""
        if let rc = recount(region: region), rc.status != .match {
            note = "By the letter's own counting rule the deadline would be \(Dates.long(rc.computed, locale: locale)) (quote this date exactly); advise acting by the earlier date and showing this to legal aid."
        }
        do {
            explanation = try await LetterAI.explain(redacted: redacted, facts: facts,
                deadlineText: deadline.map { Dates.long($0, locale: locale) } ?? "",
                urgency: Dates.urgency(docType: facts.docType, daysLeft: daysLeft), region: region, language: language, recountNote: note)
            step("Explaining your options (redacted text only)", "done", ms: Date().timeIntervalSince(t))
        } catch { self.error = error.localizedDescription; step("Explaining your options (redacted text only)", "failed") }
    }

    func findHelp(region: String, place: String, language: String) async {
        guard let facts else { return }
        helpLoading = true; defer { helpLoading = false }
        step("Searching for official help (letter type + place only)", "active", engine: "cloud")
        let t = Date()
        do { help = try await LetterAI.findOfficialHelp(docType: facts.docType, region: region, place: place, language: language)
             step("Searching for official help (letter type + place only)", "done", ms: Date().timeIntervalSince(t)) }
        catch { self.error = error.localizedDescription; step("Searching for official help (letter type + place only)", "failed") }
    }

    func restore(_ s: String) -> String { map.restore(s) }
}
