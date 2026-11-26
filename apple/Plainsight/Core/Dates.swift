import Foundation

enum Dates {
    static func parse(_ iso: String) -> Date? {
        let f = DateFormatter(); f.calendar = Calendar(identifier: .gregorian); f.dateFormat = "yyyy-MM-dd"; f.timeZone = .current
        return f.date(from: iso)
    }

    static func daysUntil(_ iso: String, now: Date = .now) -> Int? {
        guard let d = parse(iso) else { return nil }
        let cal = Calendar.current
        return cal.dateComponents([.day], from: cal.startOfDay(for: now), to: cal.startOfDay(for: d)).day
    }

    /// Weekday + date wording computed on the device, so a model never does date arithmetic.
    static func long(_ iso: String, locale: Locale = .current) -> String {
        guard let d = parse(iso) else { return "" }
        return d.formatted(Date.FormatStyle(date: .complete, time: .omitted).locale(locale))
    }

    /// OCR lines that state this date in the usual ways letters write it.
    static func lines(for iso: String, in lines: [ReadLetter.Line]) -> [ReadLetter.Line] {
        guard let d = parse(iso) else { return [] }
        let c = Calendar(identifier: .gregorian).dateComponents([.year, .month, .day], from: d)
        let en = DateFormatter(); en.locale = Locale(identifier: "en_US_POSIX") // letters are in English whatever the device language
        let month = en.monthSymbols[c.month! - 1].lowercased()
        let (y, m, day) = (c.year!, c.month!, c.day!)
        let pats = ["\(month) \(day) \(y)", "\(month.prefix(3)) \(day) \(y)", "\(day) \(month) \(y)",
                    "\(m)/\(day)/\(y)", String(format: "%02d/%02d/%d", m, day, y)]
        func norm(_ s: String) -> String {
            s.lowercased().replacingOccurrences(of: ",", with: " ").replacingOccurrences(of: ".", with: " ")
                .split(whereSeparator: \.isWhitespace).joined(separator: " ")
        }
        let hits = lines.filter { l in pats.contains { norm(l.text).contains($0) } }
        return hits.isEmpty ? lines.filter { norm($0.text).contains("\(month) \(day)") } : hits
    }

    private static let highStakes: Set<String> = ["eviction_notice", "court_summons", "termination_notice", "lease_violation", "benefits_notice"]

    /// Urgency is computed in code, never by a model (prompt-injection lines can sway a model's urgency).
    static func urgency(docType: String, daysLeft: Int?) -> String {
        guard let left = daysLeft else { return highStakes.contains(docType) ? "soon" : "informational" }
        if left <= 3 || (highStakes.contains(docType) && left <= 7) { return "critical" }
        if left <= 14 || highStakes.contains(docType) { return "soon" }
        return "informational"
    }
}
