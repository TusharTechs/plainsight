import SwiftUI
import WebKit
import UniformTypeIdentifiers
import ImageIO

let accent = Color(red: 0.18, green: 0.36, blue: 0.31)
let languages: [(String, String)] = [("English", "en_US"), ("Español", "es_US"), ("हिन्दी", "hi_IN"), ("中文", "zh_CN"), ("Tiếng Việt", "vi_VN")]
let regions = ["California", "New York", "Texas", "Illinois", "Other US state"]
let samples = [("3-day notice to pay rent", "three-day-notice"), ("Eviction court summons", "court-summons"), ("Benefits renewal letter", "benefits-renewal")]

func loadCGImage(_ url: URL) -> CGImage? {
    guard let src = CGImageSourceCreateWithURL(url as CFURL, nil) else { return nil }
    return CGImageSourceCreateImageAtIndex(src, 0, nil)
}

struct RootView: View {
    @State private var current: LetterCase?
    @State private var importing = false
    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    StatusBar()
                    if let c = current { CaseView(c: c, close: { current = nil }) } else { home }
                }
                .padding(20).frame(maxWidth: 760, alignment: .leading).frame(maxWidth: .infinity)
            }
            .navigationTitle("Plainsight")
        }
        .fileImporter(isPresented: $importing, allowedContentTypes: [.image]) { result in
            guard case .success(let url) = result else { return }
            let ok = url.startAccessingSecurityScopedResource(); defer { if ok { url.stopAccessingSecurityScopedResource() } }
            if let img = loadCGImage(url) { open(img) }
        }
        .tint(accent)
        #if DEBUG
        .task { await Autotest.runIfRequested { current = $0 } }
        #endif
    }

    var home: some View {
        VStack(alignment: .leading, spacing: 16) {
            Text("What does this letter mean, and when do I have to act?").font(.largeTitle.bold())
            Text("Take a photo of an eviction notice, court paper, benefits letter or bill. Plainsight reads it **on your device**, hides your name and numbers, and only then asks for help explaining it.")
                .font(.title3).foregroundStyle(.secondary)
            Button { importing = true } label: { Label("Choose a photo of a letter", systemImage: "doc.viewfinder").frame(maxWidth: .infinity).padding(.vertical, 8) }
                .buttonStyle(.borderedProminent).controlSize(.large)
            Text("No letter handy? Try a fictional sample (dated today):").foregroundStyle(.secondary)
            HStack { ForEach(Samples.all) { s in Button(s.title) { if let img = Samples.image(s) { open(img) } }.buttonStyle(.bordered) } }
            VStack(alignment: .leading, spacing: 6) {
                Label("Your letter is read on this device.", systemImage: "lock.fill")
                Label("You see exactly what would be sent, before it is sent.", systemImage: "eye")
                Label("Deadlines don't need the internet.", systemImage: "airplane")
            }.foregroundStyle(.secondary)
        }
    }

    func open(_ img: CGImage) { let c = LetterCase(image: img); current = c; Task { await c.start() } }
}

struct StatusBar: View {
    var body: some View {
        HStack {
            Spacer()
            Text(LetterAI.onDeviceAvailable ? "Private AI ready" : "Private AI not on this device")
                .font(.caption).padding(.horizontal, 10).padding(.vertical, 4)
                .background(Capsule().strokeBorder(.secondary.opacity(0.4)))
                .foregroundStyle(LetterAI.onDeviceAvailable ? accent : .secondary)
        }
    }
}

struct Badge: View {
    let engine: Engine?
    var body: some View {
        if let engine {
            Text(engine == .onDevice ? "🔒 On this device" : "☁️ Cloud · redacted text only")
                .font(.caption).padding(.horizontal, 10).padding(.vertical, 3)
                .background(Capsule().fill(engine == .onDevice ? accent.opacity(0.14) : Color.blue.opacity(0.12)))
                .foregroundStyle(engine == .onDevice ? accent : .blue)
        }
    }
}

struct Card<Content: View>: View {
    var tint: Color? = nil
    @ViewBuilder let content: Content
    var body: some View {
        VStack(alignment: .leading, spacing: 10) { content }
            .padding(18).frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 14).fill(.background).shadow(color: .black.opacity(0.06), radius: 8, y: 2))
            .overlay(RoundedRectangle(cornerRadius: 14).strokeBorder(tint ?? Color.secondary.opacity(0.2)))
    }
}

struct CaseView: View {
    @Bindable var c: LetterCase
    let close: () -> Void
    @State private var language = "English"
    @State private var region = "California"
    @State private var place = ""
    @State private var showText = false

    var locale: Locale { Locale(identifier: languages.first { $0.0 == language }?.1 ?? "en_US") }

    var body: some View {
        VStack(alignment: .leading, spacing: 16) {
            Button("← New letter", action: close).buttonStyle(.borderless)
            VStack(alignment: .leading, spacing: 4) {
                ForEach(c.steps) { s in HStack(spacing: 8) {
                    Circle().fill(s.state == "failed" ? .red : s.state == "done" ? accent : .secondary.opacity(0.4)).frame(width: 9, height: 9)
                    Text(s.label).foregroundStyle(s.state == "active" ? .primary : .secondary)
                    if !s.engine.isEmpty { WhereChip(engine: s.engine) }
                    Text(s.note).foregroundStyle(.secondary)
                    Spacer(minLength: 0)
                    if let ms = s.ms { Text(String(format: "%.1f s", ms)).monospacedDigit().foregroundStyle(.secondary) }
                }.font(.callout).transition(.move(edge: .top).combined(with: .opacity)) }
            }
            if let e = c.error { Text(e).foregroundStyle(.red).font(.callout) }
            if c.stage == .review { review }
            if c.facts != nil { deadlineCard }
            if let rc = c.recount(region: region) { DeadlineCheckCard(rc: rc) }
            if !c.redacted.isEmpty { ledger }
            if !c.redacted.isEmpty, c.facts != nil { explainCard }
            Text("Plainsight gives general information, not legal advice.").font(.footnote).foregroundStyle(.secondary)
        }
    }

    var review: some View {
        Card {
            Text("Which of these should stay private?").font(.title3.bold())
            Text("Private AI isn't available here, so we found these by pattern. Tap to keep or release. Numbers, addresses and phones are already hidden.")
                .foregroundStyle(.secondary)
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 180), alignment: .leading)], alignment: .leading) {
                ForEach(c.suggestions, id: \.self) { s in
                    Toggle(isOn: Binding(get: { c.accepted.contains(s) }, set: { on in if on { c.accepted.insert(s) } else { c.accepted.remove(s) } })) { Text(s) }
                        .toggleStyle(.button)
                }
            }
            Button("Continue") { Task { await c.finishReview() } }.buttonStyle(.borderedProminent)
        }
    }

    var deadlineCard: some View {
        let f = c.facts!, left = c.daysLeft, urgent = (left ?? 99) <= 3
        return Card(tint: urgent ? .red : nil) {
            HStack { Text(f.docType.replacingOccurrences(of: "_", with: " ").uppercased()).font(.caption.weight(.semibold)).foregroundStyle(.secondary); Spacer(); Badge(engine: c.factsEngine) }
            if let d = c.deadline, let left {
                Text(left < 0 ? "Deadline passed \(-left) day\(left == -1 ? "" : "s") ago" : left == 0 ? "Due today" : "\(left) day\(left == 1 ? "" : "s") left")
                    .font(.system(size: 40, weight: .bold)).foregroundStyle(urgent ? .red : .primary)
                let reason = f.deadlineReason.trimmingCharacters(in: CharacterSet(charactersIn: ". "))
                Text("\(reason.prefix(1).uppercased() + reason.dropFirst()) by **\(Dates.long(d))**").font(.title3)
            } else { Text("No deadline found").font(.title2.bold()) }
            if let amount = Double(f.amountDue) { Text("Amount: **\(amount.formatted(.currency(code: "USD")))**") }
            Text(f.action)
            if c.deadline != nil, c.confirmed == nil {
                Divider()
                Text("We read the date from this part of your letter. Is it right?").foregroundStyle(.secondary)
                if let crop = c.deadlineCrop { Image(decorative: crop, scale: 1).resizable().scaledToFit().frame(maxWidth: 560)
                    .clipShape(RoundedRectangle(cornerRadius: 8)).overlay(RoundedRectangle(cornerRadius: 8).strokeBorder(.secondary.opacity(0.3))) }
                HStack { Button("Yes, that's right") { c.confirmed = true }.buttonStyle(.borderedProminent); Button("No, fix it") { c.confirmed = false } }
            }
            if c.confirmed == false {
                DatePicker("Correct date", selection: Binding(get: { Dates.parse(c.deadline ?? "") ?? .now }, set: {
                    let df = DateFormatter(); df.dateFormat = "yyyy-MM-dd"; c.confirmedDeadline = df.string(from: $0) }), displayedComponents: .date)
                Button("Save") { c.confirmed = true }.buttonStyle(.borderedProminent)
            }
        }
    }

    var ledger: some View {
        Card {
            HStack { Text("Privacy Ledger").font(.title3.bold()); Spacer(); Text(c.redactionMode).font(.caption).foregroundStyle(.secondary) }
            Text("Your letter, as Plainsight sees it. Highlighted details never leave this device:")
            AnimatedLetter(raw: c.read?.text ?? "", entries: c.map.entries, label: category)
            ForEach(c.map.entries) { e in HStack(alignment: .top) {
                Text(category(e.token)).foregroundStyle(.secondary); Spacer()
                Text(e.value.split(whereSeparator: \.isWhitespace).joined(separator: " ")).font(.callout.monospaced()).multilineTextAlignment(.trailing)
            }.font(.callout) }
            DisclosureGroup("The exact text that would be sent", isExpanded: $showText) {
                Text(c.redacted).font(.caption.monospaced()).textSelection(.enabled).frame(maxWidth: .infinity, alignment: .leading)
                    .padding(10).background(RoundedRectangle(cornerRadius: 8).fill(.secondary.opacity(0.08)))
            }
            Text("Dates, amounts and the court or agency type are kept so the explanation can be accurate.").font(.footnote).foregroundStyle(.secondary)
        }
    }

    var explainCard: some View {
        Card {
            Text("Explain my options").font(.title3.bold())
            HStack {
                Picker("Language", selection: $language) { ForEach(languages, id: \.0) { Text($0.0).tag($0.0) } }
                Picker("Where you live", selection: $region) { ForEach(regions, id: \.self) { Text($0).tag($0) } }
            }
            if c.explanation == nil {
                Button(c.explaining ? "Explaining…" : "Send redacted text and explain") {
                    Task { await c.explain(region: region, language: language, locale: locale) }
                }.buttonStyle(.borderedProminent).disabled(c.explaining).frame(maxWidth: .infinity)
            }
            if let e = c.explanation {
                Badge(engine: .cloud)
                Text(c.restore(e.headline)).font(.title3.bold())
                Text(c.restore(e.what_it_means))
                Text(c.restore(e.deadline_explained)).bold()
                ForEach(Array(e.options.enumerated()), id: \.offset) { _, o in Text("• **\(c.restore(o.title))** — \(c.restore(o.detail))") }
                ForEach(Array(e.next_steps.enumerated()), id: \.offset) { i, s in Text("\(i + 1). \(c.restore(s))") }
                ForEach(Array(e.get_help.enumerated()), id: \.offset) { _, s in Text("• \(c.restore(s))") }
                Text(c.restore(e.caution) + " Names and numbers were put back on this device.").font(.footnote).foregroundStyle(.secondary)
                if c.help == nil {
                    TextField("City or county (optional — the only extra detail sent to search)", text: $place).textFieldStyle(.roundedBorder)
                    Button(c.helpLoading ? "Searching…" : "🔎 Find official help in \(region)") {
                        Task { await c.findHelp(region: region, place: place.trimmingCharacters(in: .whitespaces), language: language) }
                    }.disabled(c.helpLoading)
                }
                if let h = c.help {
                    Divider()
                    Text("Official help").font(.headline)
                    Text(h.text)
                    ForEach(h.sources, id: \.self) { s in if let u = URL(string: s.uri) { Link(s.title, destination: u).font(.callout) } }
                    if !h.searchEntryPointHTML.isEmpty { SearchSuggestions(html: h.searchEntryPointHTML).frame(height: 76) }
                    Text("Found with Google Search. Check phone numbers and hours on each organization's own site.").font(.footnote).foregroundStyle(.secondary)
                }
            }
        }
    }

    func category(_ token: String) -> String {
        let k = token.trimmingCharacters(in: CharacterSet(charactersIn: "{}")).split(separator: "_").dropLast().joined(separator: "_")
        return ["PEOPLE": "Name", "NAMES": "Name", "ORGANIZATIONS": "Organization", "ADDRESSES": "Address", "ADDRESS": "Address", "ZIP": "City / ZIP",
                "IDENTIFIERS": "Reference number", "ID": "Reference number", "CASE": "Case number", "PHONE": "Phone", "EMAIL": "Email", "DOB": "Date of birth"][k] ?? "Detail"
    }
}

/// Google Search suggestions must be shown with grounded answers; rendered in an isolated web view.
#if os(macOS)
struct SearchSuggestions: NSViewRepresentable {
    let html: String
    func makeNSView(context: Context) -> WKWebView { let v = WKWebView(); v.loadHTMLString(html, baseURL: nil); return v }
    func updateNSView(_ v: WKWebView, context: Context) {}
}
#else
struct SearchSuggestions: UIViewRepresentable {
    let html: String
    func makeUIView(context: Context) -> WKWebView { let v = WKWebView(); v.loadHTMLString(html, baseURL: nil); return v }
    func updateUIView(_ v: WKWebView, context: Context) {}
}
#endif

struct WhereChip: View {
    let engine: String
    var body: some View {
        let (icon, label, tint): (String, String, Color) = engine == "cloud" ? ("☁️", "cloud, redacted", .blue)
            : engine == "rules" ? ("⚙️", "rules, on device", .orange) : ("🔒", "on this device", accent)
        Text("\(icon) \(label)").font(.caption).padding(.horizontal, 8).padding(.vertical, 1)
            .background(Capsule().fill(tint.opacity(0.13))).foregroundStyle(tint)
    }
}

/// The redaction moment: each private detail is sealed into a labelled chip, one by one.
struct AnimatedLetter: View {
    let raw: String
    let entries: [TokenMap.Entry]
    let label: (String) -> String
    @State private var sealed = 0
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    struct Segment { let text: String; let token: String?; let order: Int }
    var segments: [Segment] {
        let vals = entries.filter { $0.value.trimmingCharacters(in: .whitespaces).count > 1 }.sorted { $0.value.count > $1.value.count }
        guard !vals.isEmpty else { return [Segment(text: raw, token: nil, order: 0)] }
        let pattern = vals.map { NSRegularExpression.escapedPattern(for: $0.value).replacingOccurrences(of: " ", with: "\\s+") }.joined(separator: "|")
        guard let re = try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) else { return [Segment(text: raw, token: nil, order: 0)] }
        let ns = raw as NSString; var out: [Segment] = []; var last = 0; var order = 0
        for m in re.matches(in: raw, range: NSRange(location: 0, length: ns.length)) {
            if m.range.location > last { out.append(Segment(text: ns.substring(with: NSRange(location: last, length: m.range.location - last)), token: nil, order: 0)) }
            let hit = ns.substring(with: m.range)
            let token = vals.first { $0.value.split(whereSeparator: \.isWhitespace).joined(separator: " ").lowercased() == hit.split(whereSeparator: \.isWhitespace).joined(separator: " ").lowercased() }?.token
            out.append(Segment(text: hit, token: token ?? vals[0].token, order: order)); order += 1
            last = m.range.location + m.range.length
        }
        if last < ns.length { out.append(Segment(text: ns.substring(from: last), token: nil, order: 0)) }
        return out
    }

    var body: some View {
        let segs = segments, total = segs.filter { $0.token != nil }.count
        VStack(alignment: .leading, spacing: 8) {
            Text("🔒 \(min(sealed, total)) of \(total) details sealed on this device").font(.callout.weight(.semibold)).foregroundStyle(accent)
                .contentTransition(.numericText())
            segs.reduce(Text("")) { acc, s in
                guard let token = s.token else { return acc + Text(s.text) }
                return s.order < sealed
                    ? acc + Text(" 🔒 \(label(token)) ").bold().foregroundColor(accent)
                    : acc + Text(s.text).foregroundColor(.orange).underline()
            }
            .font(.callout.monospaced())
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(10).background(RoundedRectangle(cornerRadius: 8).fill(.secondary.opacity(0.08)))
        }
        .task(id: raw) {
            if reduceMotion { sealed = total; return }
            sealed = 0
            for i in 1...max(total, 1) { try? await Task.sleep(for: .milliseconds(260)); withAnimation(.spring(duration: 0.35)) { sealed = i } }
        }
    }
}

/// Day-by-day recount of the deadline by the letter's own rule (deterministic, on device).
struct DeadlineCheckCard: View {
    let rc: DeadlineRecount
    func short(_ iso: String) -> String { Dates.parse(iso)?.formatted(.dateTime.weekday(.abbreviated).month(.abbreviated).day()) ?? iso }
    var unit: String { rc.kind == .court ? "court days (no weekends or court holidays)" : rc.kind == .business ? "days, excluding weekends and holidays" : "calendar days" }
    var body: some View {
        Card(tint: rc.status == .match ? nil : .orange) {
            HStack { Text("Double-check the deadline").font(.title3.bold()); Spacer()
                Text("🔒 On this device · rule-based").font(.caption).padding(.horizontal, 10).padding(.vertical, 3).background(Capsule().fill(accent.opacity(0.14))).foregroundStyle(accent) }
            Text("The letter says \(rc.n) \(unit) from \(Dates.long(rc.start)). Counting on this device:")
            LazyVGrid(columns: [GridItem(.adaptive(minimum: 92), spacing: 6)], spacing: 6) {
                ForEach(rc.days) { d in
                    VStack(spacing: 2) {
                        Text(short(d.date)).font(.caption.weight(.semibold)).strikethrough(d.skipped != nil)
                        Text(d.skipped == nil ? "#\(d.count ?? 0)" : (d.holidayName ?? "weekend")).font(.caption2).lineLimit(1).minimumScaleFactor(0.7)
                    }
                    .padding(6).frame(maxWidth: .infinity)
                    .background(RoundedRectangle(cornerRadius: 8).fill(d.skipped == nil ? accent.opacity(0.14) : d.skipped == "holiday" ? Color.orange.opacity(0.14) : Color.secondary.opacity(0.06)))
                    .foregroundStyle(d.skipped == nil ? accent : .secondary)
                }
            }
            Text(rc.status == .match ? "✓ The date in the letter matches its own counting rule."
                 : rc.status == .letterEarlier ? "⚠️ By its own rule, this letter's deadline would be \(Dates.long(rc.computed)) — later than the date it states. Act by the earlier date to be safe, and show this to legal aid: notices with miscounted deadlines can matter."
                 : "⚠️ By its own rule, the deadline would be \(Dates.long(rc.computed)) — earlier than the date it states. Act by that date to be safe.")
                .padding(10).frame(maxWidth: .infinity, alignment: .leading)
                .background(RoundedRectangle(cornerRadius: 10).fill(rc.status == .match ? accent.opacity(0.12) : Color.orange.opacity(0.14)))
            Text("Counting can also depend on how the notice was delivered. This is a check, not legal advice.").font(.footnote).foregroundStyle(.secondary)
        }
    }
}
