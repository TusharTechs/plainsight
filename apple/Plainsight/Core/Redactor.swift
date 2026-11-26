import Foundation

/// Replaces identifying details with placeholder tokens and remembers the originals on this device only.
final class TokenMap: @unchecked Sendable {
    struct Entry: Identifiable, Hashable { let token: String; let value: String; var id: String { token } }
    private(set) var entries: [Entry] = []
    private var byKey: [String: Entry] = [:]
    private var counts: [String: Int] = [:]

    func token(_ category: String, _ value: String) -> String {
        let key = category + "|" + value.split(whereSeparator: \.isWhitespace).joined(separator: " ")
        if let e = byKey[key] { return e.token }
        counts[category, default: 0] += 1
        let e = Entry(token: "{\(category)_\(counts[category]!)}", value: value)
        byKey[key] = e; entries.append(e)
        return e.token
    }

    func restore(_ text: String) -> String {
        entries.reduce(text) { $0.replacingOccurrences(of: $1.token, with: $1.value) }
    }
}

enum Redactor {
    // Same rules as the web app (web/src/core/redact.js). Order matters: specific patterns first.
    private static let dash = "\\s.\\-\u{2010}-\u{2015}"
    private static let patterns: [(String, String, NSRegularExpression.Options)] = [
        ("EMAIL", "[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}", []),
        ("DOB", "\\b(?:DOB|D\\.O\\.B\\.|Date of birth|Birth ?date)[:\\s]*\\d{1,2}/\\d{1,2}/\\d{2,4}", [.caseInsensitive]),
        ("SSN", "\\b\\d{3}-\\d{2}-\\d{4}\\b", []),
        ("ID", "\\b(?:(?:Account|Acct|Member|Policy|Claim|Patient|Client|Student|Tenant|Customer)(?:\\s*(?:No\\.?|Number|ID|#))?|Case\\s*(?:No\\.?|Number)|Lease\\s*No\\.?|Unit\\s*Ledger)\\s*[#:.]?\\s*(?=[A-Z0-9-]*\\d)[A-Z0-9][A-Z0-9\\-]{3,}(?:[ \\t](?=[A-Z0-9-]*\\d)[A-Z0-9\\-]{2,})?", [.caseInsensitive]),
        ("CASE", "\\b\\d{2}[A-Z]{2,6}\\d{3,}\\b", []),
        ("PHONE", "\\(?\\b[\\dSOIlB]{3}\\)?[\(dash)]*[\\dSOIlB]{3}[\(dash)]*\\n?\\s*[\\dSOIlB]{3}\\d\\b", []),
        ("PHONE", "(?:\\(\\s*[\\dSOIlB]{2,4}\\s*\\)[\\s.\\-]*)?\\b\\d{3}[\(dash)]*\\n?\\s*\\d{4}\\b", []),
        ("ADDRESS", "\\b\\d{1,5}\\s+(?:[NSEW]\\.?\\s+)?[A-Z][A-Za-z.\\-]*(?:\\s+[A-Z][A-Za-z.\\-]*){0,3}\\s+(?:Road|Rd|Street|St|Avenue|Ave|Boulevard|Blvd|Drive|Dr|Way|Loop|Lane|Ln|Court|Ct|Place|Pl|Concourse|Terrace|Ter)\\b\\.?(?:,?\\s*(?:Apt\\.?|Apartment|Unit|Suite|Ste\\.?|#)\\s*[\\w-]+)?(?:[,\\n]\\s*[A-Z][A-Za-z ]+,\\s*[A-Z]{2}\\s*\\d{5})?", []),
        ("ZIP", "\\b[A-Z][A-Za-z ]+,\\s*[A-Z]{2}\\s+\\d{5}\\b", []),
    ]

    private static func replace(_ text: String, _ regex: NSRegularExpression, _ make: (String) -> String) -> String {
        let ns = text as NSString
        var out = text
        for m in regex.matches(in: text, range: NSRange(location: 0, length: ns.length)).reversed() {
            let r = Range(m.range, in: out)!
            out.replaceSubrange(r, with: make(ns.substring(with: m.range)))
        }
        return out
    }

    /// Deterministic redaction of structured identifiers (phones, emails, IDs, addresses). Never calls a model.
    static func rules(_ text: String, map: TokenMap) -> String {
        patterns.reduce(text) { acc, p in
            replace(acc, try! NSRegularExpression(pattern: p.1, options: p.2)) { map.token(p.0, $0) }
        }
    }

    /// Replaces entity strings (from the on-device model or the user's review) with tokens, longest first.
    static func apply(_ entities: [String: [String]], to text: String, map: TokenMap) -> String {
        let list = entities.flatMap { cat, vals in vals.map { (cat, $0.trimmingCharacters(in: .whitespaces)) } }
            .filter { $0.1.count > 2 }.sorted { $0.1.count > $1.1.count }
        return list.reduce(text) { acc, item in
            guard let re = try? NSRegularExpression(pattern: word(item.1), options: [.caseInsensitive]) else { return acc }
            return replace(acc, re) { map.token(item.0.uppercased(), $0) }
        }
    }

    /// Literal pattern tolerant of OCR line wraps: any whitespace, and "Delgado-\nReyes".
    static func loose(_ v: String) -> String {
        let joined = v.replacingOccurrences(of: "-\\s+", with: "-", options: .regularExpression)
        return NSRegularExpression.escapedPattern(for: joined)
            .replacingOccurrences(of: "\\s+", with: "\\\\s+", options: .regularExpression)
            .replacingOccurrences(of: "-", with: "-\\s*")
    }

    /// Whole-word version: "Ana" must not match inside "Management" or a placeholder.
    static func word(_ v: String) -> String { "(?<![\\p{L}\\p{N}])(?:\(loose(v)))(?![\\p{L}\\p{N}])" }

    /// Distinctive single words of hidden names ("Whitcomb" from "Daniel Whitcomb"), so "Mr. Whitcomb" can't slip through.
    static func nameParts(_ entries: [TokenMap.Entry]) -> [TokenMap.Entry] {
        let generic: Set<String> = ["llc", "inc", "corp", "group", "property", "properties", "holdings", "rentals", "company", "realty"]
        return entries.filter { $0.token.hasPrefix("{PEOPLE_") || $0.token.hasPrefix("{NAMES_") || $0.token.hasPrefix("{ORGANIZATIONS_") }.flatMap { e in
            e.value.replacingOccurrences(of: "-\\s+", with: "-", options: .regularExpression)
                .split(whereSeparator: { $0.isWhitespace || $0 == "," }).flatMap { w -> [String] in
                    let clean = w.trimmingCharacters(in: CharacterSet(charactersIn: ".,;:"))
                    return [clean] + (clean.contains("-") ? clean.split(separator: "-").map(String.init) : [])
                }
                .filter { $0.count >= 3 && !stop.contains($0.prefix(1).uppercased() + $0.dropFirst().lowercased()) && !generic.contains($0.lowercased()) }
                .map { TokenMap.Entry(token: e.token, value: $0) }
        }
    }

    /// Replaces every value already in the token map (and leftover name pieces) inside a text.
    static func tokenizeKnown(_ s: String, map: TokenMap) -> String {
        var out = rules(s, map: map)
        let vals = (map.entries.filter { $0.value.trimmingCharacters(in: .whitespaces).count > 2 } + nameParts(map.entries)).sorted { $0.value.count > $1.value.count }
        for e in vals {
            if let re = try? NSRegularExpression(pattern: word(e.value.trimmingCharacters(in: .whitespacesAndNewlines)), options: [.caseInsensitive]) {
                out = re.stringByReplacingMatches(in: out, range: NSRange(out.startIndex..., in: out), withTemplate: NSRegularExpression.escapedTemplate(for: e.token))
            }
        }
        return out
    }

    /// Facts the on-device model wrote from the RAW letter can quote names: tokenize every known value,
    /// any rule-matched identifier and any new name-like phrase before the facts leave the device.
    static func redactFacts(_ f: Facts, map: TokenMap) -> Facts {
        func clean(_ s: String) -> String {
            let out = tokenizeKnown(s, map: map)
            return apply(["NAMES": nameCandidates(out)], to: out, map: map)
        }
        var r = f
        r.senderKind = clean(f.senderKind); r.deadlineReason = clean(f.deadlineReason); r.action = clean(f.action); r.summary = clean(f.summary)
        return r
    }

    // MARK: Name suggestions for devices without an on-device model (user reviews them)
    private static let stop: Set<String> = Set(("January February March April May June July August September October November December " +
        "Monday Tuesday Wednesday Thursday Friday Saturday Sunday Notice Notices Please Payment Premises Date Dear Tenant Tenants Landlord " +
        "Owner Agent Patient Statement Account Case Court Superior County Section Code Civil Procedure Law State City District School Health " +
        "Office Department Program Benefits Services Insurance Total Emergency Questions Reference Unit Apt Apartment Street Avenue Road Lane " +
        "Way Drive Boulevard Loop Rent Due Amount Balance Within If You Your The This That These Our We Pursuant New York California Real " +
        "Property Actions Proceedings Supplemental Nutrition Assistance Important Recertification Summons Unlawful Detainer Eviction Defendant " +
        "Plaintiff Plaintiffs Attention Legal Sincerely Resident Residential Management Grade Parent Guardian Student Immunization " +
        "Interpretation Service Client Lease Change Terms Tenancy Increase Termination Entry Intent Dwelling Hours Repairs Maintenance " +
        "Paragraph Consent Calfresh Renewal Interview Automated Note Any Assistant Instruction System Ignore Return Report Hereby Notified " +
        "Required Possession Day Days Pay Or Quit To Of And For Three Fourteen Sixty Five Ten Citacion Judicial " +
        "Are Being Sued By Is Be Will Must May Not No Response Written Answer Filing Fee Waiver Clerk Plaintiff's Attorney Phone").split(separator: " ").map(String.init))
    private static let labels = ["to", "tenant", "patient", "defendant", "plaintiff", "parent/guardian", "guardian", "dear", "attention", "owner/agent", "agent", "questions"]
        .map { w in "(?:\(w)|\(w.prefix(1).uppercased() + w.dropFirst())|\(w.uppercased()))" }.joined(separator: "|")
    private static let labelRe = try! NSRegularExpression(pattern: "\\b(?:\(labels))\\s*:?\\s+((?:[A-Z][A-Za-z'\\-]+ ?){2,4})")
    private static let capsRe = try! NSRegularExpression(pattern: "(?<![\\p{L}])(?:\\p{Lu}[\\p{Ll}'\\-]+|\\p{Lu}{2,})(?:[ \\t]+(?:\\p{Lu}[\\p{Ll}'\\-]+|\\p{Lu}{2,}|LLC|Inc\\.?|Corp\\.?|&)){1,3}\\b")

    static func nameCandidates(_ input: String) -> [String] {
        let text = input.replacingOccurrences(of: "(\\w)-\\s*\\n\\s*(\\w)", with: "$1-$2", options: .regularExpression)
        var found: [String: String] = [:], order: [String] = []
        func isStop(_ w: String) -> Bool {
            let clean = w.trimmingCharacters(in: CharacterSet(charactersIn: ",.;:"))
            return stop.contains(clean.prefix(1).uppercased() + clean.dropFirst().lowercased()) || clean.first?.isNumber == true
        }
        func add(_ s: String) {
            var words = s.trimmingCharacters(in: .whitespaces).trimmingCharacters(in: CharacterSet(charactersIn: ",.;:-")).split(separator: " ").map(String.init)
            while let f = words.first, isStop(f) { words.removeFirst() }
            while let l = words.last, isStop(l), !l.hasPrefix("LLC"), !l.hasPrefix("Inc"), !l.hasPrefix("Corp") { words.removeLast() }
            let informative = words.filter { !isStop($0) && !["LLC", "Inc", "Inc.", "Corp", "Corp.", "&"].contains($0) }
            guard words.count >= 2, !informative.isEmpty else { return }
            let v = words.joined(separator: " ")
            if v.count > 4, found[v.lowercased()] == nil { found[v.lowercased()] = v; order.append(v.lowercased()) }
        }
        let ns = text as NSString, all = NSRange(location: 0, length: ns.length)
        labelRe.matches(in: text, range: all).forEach { add(ns.substring(with: $0.range(at: 1))) }
        capsRe.matches(in: text, range: all).forEach { add(ns.substring(with: $0.range)) }
        // Drop a suggestion that is just the start of a longer one ("Maria Delgado" vs "Maria Delgado-Reyes").
        let names = order.compactMap { found[$0] }
        return names.filter { v in !names.contains { $0 != v && $0.lowercased().hasPrefix(v.lowercased()) } }
    }
}
