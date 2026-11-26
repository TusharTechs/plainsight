import Foundation

/// "Double-check the deadline": a deterministic on-device recount of the deadline using the letter's OWN
/// counting rule. Same logic and holidays as the web app (web/src/core/deadlineCheck.js). No model involved.
struct DeadlineRecount: Sendable {
    enum Kind: String, Sendable { case court, business, calendar }
    enum Status: Sendable { case match, letterEarlier, letterLater }
    struct Day: Sendable, Identifiable { let date: String; var skipped: String?; let holidayName: String?; let count: Int?; var id: String { date } }
    let n: Int
    let kind: Kind
    let start: String
    let computed: String
    let stated: String
    let status: Status
    let days: [Day]
    var fromService = false
}

enum DeadlineCheck {
    private static let federal: [String: String] = [
        "2026-01-01": "New Year's Day", "2026-01-19": "Martin Luther King Jr. Day", "2026-02-16": "Presidents' Day", "2026-05-25": "Memorial Day",
        "2026-06-19": "Juneteenth", "2026-07-03": "Independence Day (observed)", "2026-09-07": "Labor Day", "2026-10-12": "Columbus Day",
        "2026-11-11": "Veterans Day", "2026-11-26": "Thanksgiving", "2026-12-25": "Christmas",
        "2027-01-01": "New Year's Day", "2027-01-18": "Martin Luther King Jr. Day", "2027-02-15": "Presidents' Day", "2027-05-31": "Memorial Day",
        "2027-06-18": "Juneteenth (observed)", "2027-07-05": "Independence Day (observed)", "2027-09-06": "Labor Day", "2027-10-11": "Columbus Day",
        "2027-11-11": "Veterans Day", "2027-11-25": "Thanksgiving", "2027-12-24": "Christmas (observed)", "2027-12-31": "New Year's Day (observed)",
    ]
    private static let california: [String: String] = [
        "2026-02-12": "Lincoln's Birthday", "2026-03-31": "Cesar Chavez Day", "2026-09-25": "Native American Day", "2026-11-27": "Day after Thanksgiving",
        "2027-02-12": "Lincoln's Birthday", "2027-03-31": "Cesar Chavez Day", "2027-09-24": "Native American Day", "2027-11-26": "Day after Thanksgiving",
    ]
    static func holidays(_ region: String) -> [String: String] { region == "California" ? federal.merging(california) { a, _ in a } : federal }

    private static let words: [String: Int] = ["one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
                                                "eleven": 11, "twelve": 12, "fourteen": 14, "fifteen": 15, "twenty": 20, "thirty": 30, "sixty": 60]
    private static let isoFormatter: DateFormatter = { let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"; return f }()
    static func iso(_ d: Date) -> String { isoFormatter.string(from: d) }

    private static func written(_ s: String) -> Date? {
        for fmt in ["MMMM d, yyyy", "MMMM d yyyy", "MMM d, yyyy", "M/d/yyyy"] {
            let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = fmt
            if let d = f.date(from: s) { return d }
        }
        return nil
    }
    private static func firstMatch(_ pattern: String, _ text: String) -> [String]? {
        guard let re = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]),
              let m = re.firstMatch(in: text, range: NSRange(text.startIndex..., in: text)) else { return nil }
        return (0..<m.numberOfRanges).map { Range(m.range(at: $0), in: text).map { String(text[$0]) } ?? "" }
    }

    /// Reads the counting rule and start date from the letter's own text.
    /// `start` is nil when the letter prints no start date (a real summons never says when it was served).
    static func rule(in text: String) -> (n: Int, kind: DeadlineRecount.Kind, start: String?, afterService: Bool)? {
        let flat = text.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        // The rule must count from the notice or from service; other "you have N days" sentences are ignored.
        let service = "\\bafter (service|being served|you (are|were) served)|\\bare served\\b|\\bserved (on|upon) you\\b|\\bof (service of )?this notice\\b|\\bafter (the )?(date of )?(this )?notice\\b"
        guard let re = try? NSRegularExpression(pattern: "\\b(?:within|you have|have)\\s+(?:([a-z]+)\\s*)?\\(?(\\d{1,3})?\\)?\\s*(court|business|calendar)?\\s*days?\\b", options: [.caseInsensitive]) else { return nil }
        let ns = flat as NSString
        var found: (m: [String], tail: String)?
        for r in re.matches(in: flat, range: NSRange(location: 0, length: ns.length)) {
            let g = (0..<r.numberOfRanges).map { r.range(at: $0).location == NSNotFound ? "" : ns.substring(with: r.range(at: $0)) }
            guard Int(g[2]) ?? words[g[1].lowercased()] != nil else { continue }
            let rest = ns.substring(from: r.range.location)
            let sentence = String(rest.prefix(300).split(separator: ".", maxSplits: 1).first ?? "").lowercased()
            if sentence.range(of: service, options: .regularExpression) != nil { found = (g, sentence); break }
        }
        guard let (m, tail) = found, let n = Int(m[2]) ?? words[m[1].lowercased()] else { return nil }
        let kind: DeadlineRecount.Kind = m[3].lowercased() == "court" || tail.contains("judicial holidays") || tail.contains("court holidays") ? .court
            : m[3].lowercased() == "business" || tail.contains("excluding saturdays") || tail.contains("excluding weekends") ? .business : .calendar
        let date = "([a-z]+\\.? \\d{1,2},? 20\\d\\d|\\d{1,2}/\\d{1,2}/20\\d\\d)"
        let startMatch = firstMatch("\\b(date served|served on|date of service)\\s*:?\\s*\(date)", flat)
            ?? firstMatch("\\b(date of notice|notice date|dated)\\s*:?\\s*\(date)", flat)
        let start = startMatch.flatMap { written($0[2].replacingOccurrences(of: ".", with: "")) }.map(iso)
        return (n, kind, start, tail.contains("serv"))
    }

    static func count(n: Int, kind: DeadlineRecount.Kind, start: String, region: String) -> (deadline: String, days: [DeadlineRecount.Day])? {
        guard var d = isoFormatter.date(from: start) else { return nil }
        let hol = holidays(region), cal = Calendar(identifier: .gregorian)
        var days: [DeadlineRecount.Day] = [], counted = 0
        while counted < n && days.count < 120 {
            d = cal.date(byAdding: .day, value: 1, to: d)!
            let key = iso(d), weekday = cal.component(.weekday, from: d)
            let weekend = weekday == 1 || weekday == 7, holiday = hol[key]
            let skip = kind != .calendar && (weekend || holiday != nil)
            if !skip { counted += 1 }
            days.append(.init(date: key, skipped: skip ? (holiday != nil ? "holiday" : "weekend") : nil, holidayName: holiday, count: skip ? nil : counted))
        }
        // Calendar-day periods ending on a weekend or court holiday move to the next court day (e.g. Cal. CCP 12a).
        func closed(_ x: Date) -> Bool { let w = cal.component(.weekday, from: x); return w == 1 || w == 7 || hol[iso(x)] != nil }
        while kind == .calendar, !days.isEmpty, closed(d), days.count < 130 {
            days[days.count - 1].skipped = hol[days[days.count - 1].date] != nil ? "holiday" : "weekend"
            d = cal.date(byAdding: .day, value: 1, to: d)!
            let key = iso(d)
            days.append(.init(date: key, skipped: closed(d) ? (hol[key] != nil ? "holiday" : "weekend") : nil, holidayName: hol[key], count: closed(d) ? nil : counted))
        }
        return days.last.map { ($0.date, days) }
    }

    static func recount(text: String, stated: String, region: String) -> DeadlineRecount? {
        guard !stated.isEmpty, let r = rule(in: text), let start = r.start, let c = count(n: r.n, kind: r.kind, start: start, region: region) else { return nil }
        let status: DeadlineRecount.Status = c.deadline == stated ? .match : c.deadline > stated ? .letterEarlier : .letterLater
        return DeadlineRecount(n: r.n, kind: r.kind, start: start, computed: c.deadline, stated: stated, status: status, days: c.days)
    }

    /// Papers with a counting rule but no start date: count from the day the person says they got them.
    static func fromService(text: String, served: String, region: String) -> DeadlineRecount? {
        guard let r = rule(in: text), let c = count(n: r.n, kind: r.kind, start: served, region: region) else { return nil }
        return DeadlineRecount(n: r.n, kind: r.kind, start: served, computed: c.deadline, stated: c.deadline, status: .match, days: c.days, fromService: true)
    }
}
