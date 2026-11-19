import Foundation
import Vision
import CoreGraphics

/// On-device OCR with Apple Vision. Keeps each line's position so the UI can show where a date came from.
struct ReadLetter: Sendable {
    struct Line: Sendable { let text: String; let box: CGRect } // normalized, origin bottom-left
    let text: String
    let lines: [Line]
}

enum TextReader {
    static func read(_ image: CGImage) async throws -> ReadLetter {
        try await withCheckedThrowingContinuation { cont in
            let request = VNRecognizeTextRequest { req, err in
                if let err { cont.resume(throwing: err); return }
                let obs = (req.results as? [VNRecognizedTextObservation] ?? [])
                    .sorted { $0.boundingBox.maxY > $1.boundingBox.maxY }
                let lines = obs.compactMap { o in o.topCandidates(1).first.map { ReadLetter.Line(text: cleanMoney($0.string), box: o.boundingBox) } }
                cont.resume(returning: ReadLetter(text: lines.map(\.text).joined(separator: "\n"), lines: lines))
            }
            request.recognitionLevel = .accurate
            request.usesLanguageCorrection = true
            do { try VNImageRequestHandler(cgImage: image).perform([request]) } catch { cont.resume(throwing: error) }
        }
    }

    /// Fixes common OCR damage to money amounts before any model sees them:
    /// "S2, 150.00" -> "$2,150.00" (S misread for $, stray space after a thousands comma).
    static func cleanMoney(_ s: String) -> String {
        var t = s.replacingOccurrences(of: "(?<![A-Za-z])S(?=\\d)", with: "$", options: .regularExpression)
        t = t.replacingOccurrences(of: "(\\d),\\s+(\\d{3}(?:\\.\\d{2})?)\\b", with: "$1,$2", options: .regularExpression)
        return t
    }

    /// Crops the photo to the given lines (normalized boxes) with a little padding.
    static func crop(_ image: CGImage, to lines: [ReadLetter.Line]) -> CGImage? {
        guard !lines.isEmpty else { return nil }
        let w = CGFloat(image.width), h = CGFloat(image.height)
        let u = lines.map(\.box).reduce(lines[0].box) { $0.union($1) }
        let pad: CGFloat = 0.012
        let rect = CGRect(x: max(0, u.minX - pad) * w, y: max(0, 1 - u.maxY - pad) * h,
                          width: min(1, u.width + 2 * pad) * w, height: min(1, u.height + 2 * pad) * h)
        return image.cropping(to: rect.integral)
    }
}
