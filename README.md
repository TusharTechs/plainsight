# Plainsight

Understand official letters (eviction notices, benefits renewals, medical bills, school notices) without handing your identity to the cloud.

Plainsight reads a photographed letter **on-device**: OCR, then Gemini Nano through Firebase AI Logic pulls out the deadline, amount and required action, and replaces every name, address, phone and account number with a placeholder. Only the redacted text is sent to a cloud Gemini model for a plain-language explanation and next steps. The real details are restored on the device.

Built for #BuildHybridAI 2026 with Firebase AI Logic hybrid inference.

## Repository layout
- `poc/` — Day-1 proof-of-concept harness: on-device extraction, OCR, redaction and cloud baseline on 10 fictional notices. Results in [`poc/DAY1-RESULTS.md`](poc/DAY1-RESULTS.md).

## Run the PoC (web)
Requirements: desktop Chrome with Gemini Nano available (see Chrome's Prompt API hardware requirements) and the `prompt-api-for-gemini-nano-multimodal-input` flag enabled.

```bash
cd poc
cp .env.example .env.local   # fill in your Firebase web config and an App Check debug token
npm install
npm run dev                  # http://localhost:5177
```

All test notices in `poc/fixtures/` are fictional; names, addresses, phone numbers and case numbers are invented.
