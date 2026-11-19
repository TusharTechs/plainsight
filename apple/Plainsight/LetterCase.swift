import Foundation
import CoreGraphics
import Observation

/// One letter being processed. Routing rule: raw text is only ever seen by on-device code and models.
@MainActor @Observable final class LetterCase {
    enum Stage { case reading, review, result }
    struct Step: Identifiable { let id = UUID(); let label: String; var state: String; var note: String = "" }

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

    private func step(_ label: String, _ state: String, _ note: String = "") {
        if let i = steps.firstIndex(where: { $0.label == label }) { steps[i].state = state; steps[i].note = note }
        else { steps.append(Step(label: label, state: state, note: note)) }
    }

    func start() async {
        step("Reading the letter on this device", "active")
        do {
            let r = try await TextReader.read(image)
            read = r
            step("Reading the letter on this device", "done", "\(r.lines.count) lines")
            baseRedacted = Redactor.rules(r.text, map: map)
            var onDeviceFacts: Facts?
            if LetterAI.onDeviceAvailable {
                step("Finding deadlines with private on-device AI", "active")
                let t = Date()
                do { onDeviceFacts = try await LetterAI.extractOnDevice(r.text) } catch { onDeviceError = "\(error)" }
                step("Finding deadlines with private on-device AI", onDeviceFacts == nil ? "failed" : "done",
                     onDeviceFacts == nil ? "switching to rules + your review" : String(format: "%.1f s", Date().timeIntervalSince(t)))
            }
            if let onDeviceFacts {
                facts = onDeviceFacts; factsEngine = .onDevice
                locateDeadline()
                step("Hiding names and numbers before anything can leave", "active")
                let entities = (try? await LetterAI.findEntitiesOnDevice(r.text)) ?? [:]
                redacted = Redactor.apply(entities, to: baseRedacted, map: map)
                redactionMode = entities.isEmpty ? "rules only" : "on-device AI + rules"
                step("Hiding names and numbers before anything can leave", "done", "\(map.entries.count) details protected")
                stage = .result
            } else {
                suggestions = Redactor.nameCandidates(baseRedacted); accepted = Set(suggestions)
                step("Hiding numbers and addresses on this device", "done", "\(map.entries.count) found")
                step("Check the names we should hide", "active")
                stage = .review
            }
        } catch { self.error = error.localizedDescription }
    }

    func finishReview() async {
        redacted = Redactor.apply(["NAMES": suggestions.filter { accepted.contains($0) }], to: baseRedacted, map: map)
        redactionMode = "rules + your review"
        step("Check the names we should hide", "done", "\(accepted.count) hidden")
        stage = .result
        step("Finding deadlines (redacted text only)", "active")
        do { facts = try await LetterAI.extractFromRedacted(redacted); factsEngine = .cloud; locateDeadline()
             step("Finding deadlines (redacted text only)", "done") }
        catch { self.error = error.localizedDescription; step("Finding deadlines (redacted text only)", "failed") }
    }

    private func locateDeadline() {
        guard let d = facts?.deadline, !d.isEmpty, let r = read else { return }
        deadlineCrop = TextReader.crop(image, to: Dates.lines(for: d, in: r.lines))
    }

    func explain(region: String, language: String, locale: Locale) async {
        guard let facts else { return }
        explaining = true; defer { explaining = false }
        do {
            explanation = try await LetterAI.explain(redacted: redacted, facts: facts,
                deadlineText: deadline.map { Dates.long($0, locale: locale) } ?? "",
                urgency: Dates.urgency(docType: facts.docType, daysLeft: daysLeft), region: region, language: language)
        } catch { self.error = error.localizedDescription }
    }

    func findHelp(region: String, place: String, language: String) async {
        guard let facts else { return }
        helpLoading = true; defer { helpLoading = false }
        do { help = try await LetterAI.findOfficialHelp(docType: facts.docType, region: region, place: place, language: language) }
        catch { self.error = error.localizedDescription }
    }

    func restore(_ s: String) -> String { map.restore(s) }
}
