# Plainsight

Understand official letters (eviction notices, benefits renewals, medical bills, school notices) without handing your identity to the cloud.

Plainsight reads a photographed letter **on-device**: OCR, then Gemini Nano through Firebase AI Logic pulls out the deadline, amount and required action, and replaces every name, address, phone and account number with a placeholder. Only the redacted text is sent to a cloud Gemini model for a plain-language explanation and next steps. The real details are restored on the device.

Built for #BuildHybridAI 2026 with Firebase AI Logic hybrid inference.

**Try it:** https://plainsight-hybrid-2026.web.app (use a sample letter; on desktop Chrome with Gemini Nano the reading happens on your device)

## Repository layout
- `web/` — the Plainsight web app (React + Vite): capture, on-device OCR and extraction, deadline card with source-line confirmation, Privacy Ledger, cloud explanation on redacted text, local restore, offline queue.
- `apple/` — the Plainsight app for iPhone and Mac (SwiftUI, one codebase): Apple Vision OCR and Apple Foundation Models on-device, Firebase AI Logic for cloud steps on redacted text. On iOS 27 / macOS 27 the cloud fallback runs the same `@Generable` request through Firebase's Gemini adapter for Apple's `LanguageModelSession`.
- `poc/` — proof-of-concept harness: on-device extraction, OCR, redaction, injection and phone-photo tests on 18 fictional notices. Results in [`poc/DAY1-RESULTS.md`](poc/DAY1-RESULTS.md).

## How work is routed
| Step | Data | Where it runs |
|---|---|---|
| OCR | photo | on device (Tesseract, self-hosted, works offline) |
| Extract deadline, amount, action | raw text | on device only (`ONLY_ON_DEVICE`, Gemini Nano) |
| Find names, companies, addresses, IDs | raw text | on device only; without Nano: rules + user-reviewed suggestions |
| Extract facts when Nano is unavailable | redacted text | `PREFER_ON_DEVICE`; the cloud fallback only ever sees redacted text |
| Explain options | redacted text | cloud (`ONLY_IN_CLOUD`), queued while offline |
| Restore names in the answer | token map | on device |

## Run the app (web)
```bash
cd web
cp .env.example .env.local   # Firebase web config + App Check debug token
npm install
npm run dev                  # http://localhost:5178
```

## Run the PoC (web)
Requirements: desktop Chrome with Gemini Nano available (see Chrome's Prompt API hardware requirements) and the `prompt-api-for-gemini-nano-multimodal-input` flag enabled.

```bash
cd poc
cp .env.example .env.local   # fill in your Firebase web config and an App Check debug token
npm install
npm run dev                  # http://localhost:5177
```

All test notices in `poc/fixtures/` are fictional; names, addresses, phone numbers and case numbers are invented.

## Run the app (iPhone / Mac)
Requires Xcode 27 and [XcodeGen](https://github.com/yonaskolb/XcodeGen). Apple's on-device model needs an Apple Intelligence device (iPhone 15 Pro or later, Apple silicon Mac); elsewhere the app uses rules plus a user name review, then the cloud on redacted text only.
```bash
cd apple
# add Config/GoogleService-Info.plist from your Firebase project (not committed)
xcodegen generate && open Plainsight.xcodeproj
```
For local runs, register an App Check debug token and pass it as the `AppCheckDebugToken` environment variable.
