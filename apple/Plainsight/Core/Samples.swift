import SwiftUI

/// Fictional sample letters generated on the device with dates relative to today (same templates as the web
/// app), rendered as a photographed page and read by the same Vision OCR as a real photo.
enum Samples {
    struct Sample: Identifiable, Sendable { let id: String; let title: String; let text: @Sendable () -> String }

    private static func day(_ offset: Int) -> String {
        DeadlineCheck.iso(Calendar.current.date(byAdding: .day, value: offset, to: .now)!)
    }
    private static func long(_ iso: String) -> String {
        let f = DateFormatter(); f.locale = Locale(identifier: "en_US_POSIX"); f.dateFormat = "yyyy-MM-dd"
        let o = DateFormatter(); o.locale = Locale(identifier: "en_US"); o.dateFormat = "MMMM d, yyyy"
        return f.date(from: iso).map { o.string(from: $0) } ?? iso
    }

    static let all: [Sample] = [
        Sample(id: "three-day-notice", title: "3-day notice to pay rent") {
            // Deliberately states a calendar-day deadline; the double-check recounts it by the letter's own rule.
            """
            THREE-DAY NOTICE TO PAY RENT OR QUIT
            (California Code of Civil Procedure Section 1161(2))

            To: Maria Delgado-Reyes, and all other tenants in possession
            Premises: 4821 Alder Creek Rd, Apt 3B, Fresno, CA 93726

            Date of notice: \(long(day(0)))

            PLEASE TAKE NOTICE that the rent on the above premises is now due and unpaid in the amount of $2,150.00 for the current month.

            WITHIN THREE (3) DAYS after service of this notice, excluding Saturdays, Sundays and judicial holidays, you are required to pay the amount due in full or deliver up possession of the premises. Payment must be received no later than \(long(day(3))).

            If you fail to do so, legal proceedings will be instituted against you to recover possession of the premises.

            Payment may be made to Harborview Property Group LLC, attention Daniel Whitcomb, by calling (559) 555-0142. Reference: Unit Ledger #HV-20931.
            """
        },
        // Like a real summons: a counting rule but no due date. The app asks when the papers were served.
        Sample(id: "court-summons", title: "Eviction court summons") {
            """
            SUMMONS (CITACION JUDICIAL)
            UNLAWFUL DETAINER - EVICTION

            NOTICE TO DEFENDANT: JORDAN ELLIS
            YOU ARE BEING SUED BY PLAINTIFF: SUNBELT RENTALS HOLDINGS INC.

            Superior Court of California, County of Los Angeles
            Case Number: 26UDBK04417

            You have 10 COURT DAYS after this summons and legal papers are served on you to file a written response at this court and have a copy served on the plaintiff. A letter or phone call will not protect you. Your written response must be in proper legal form if you want the court to hear your case.

            If you do not file your response on time, you may lose the case by default, and your wages, money and property may be taken without further warning from the court. If you cannot pay the filing fee, ask the court clerk for a fee waiver form.

            Premises: 902 W. Olive Ave, Unit 12, Burbank, CA 91506
            Plaintiff's attorney phone: (818) 555-0177
            """
        },
        Sample(id: "benefits-renewal", title: "Benefits renewal letter") {
            """
            CALFRESH RENEWAL NOTICE

            Date: \(long(day(-3)))
            Rosa Martinez
            88 Oak Hill Ave, Fresno, CA 93704
            Case No. 004417-CF-2291

            Your CalFresh food benefits must be renewed. Return the enclosed renewal packet and proof of income by \(long(day(18))), or your benefits may stop.

            You will also need to complete a phone interview. Call (559) 555-0187 to schedule it.
            """
        },
    ]

    /// Renders the letter as a slightly rotated page on a desk, like a phone photo.
    @MainActor static func image(_ sample: Sample) -> CGImage? {
        let page = VStack(alignment: .leading, spacing: 10) {
            ForEach(Array(sample.text().components(separatedBy: "\n").enumerated()), id: \.offset) { _, line in
                Text(line.isEmpty ? " " : line).font(.custom("Times New Roman", size: 25)).foregroundStyle(Color(white: 0.08))
                    .fixedSize(horizontal: false, vertical: true)
            }
        }
        .padding(.horizontal, 70).padding(.vertical, 90)
        .frame(width: 1060, alignment: .topLeading)
        .background(Color(red: 0.984, green: 0.98, blue: 0.965))
        .shadow(color: .black.opacity(0.35), radius: 16, y: 8)
        .rotationEffect(.degrees(-0.6))
        .padding(90)
        .background(Color(red: 0.545, green: 0.49, blue: 0.42))
        let r = ImageRenderer(content: page)
        r.scale = 1
        return r.cgImage
    }
}
