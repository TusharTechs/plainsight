# Plainsight

Understand official letters (eviction notices, benefits renewals, medical bills, school notices) without handing your identity to the cloud.

Plainsight reads a photographed letter **on-device**: OCR, then Gemini Nano through Firebase AI Logic pulls out the deadline, amount and required action, and replaces every name, address, phone and account number with a placeholder. Only the redacted text is sent to a cloud Gemini model for a plain-language explanation and next steps. The real details are restored on the device.

Built for #BuildHybridAI 2026 with Firebase AI Logic hybrid inference.

## Repository layout
- `web/` — the Plainsight web app (React + Vite): capture, on-device OCR and extraction, deadline card with source-line confirmation, Privacy Ledger, cloud explanation on redacted text, local restore, offline queue.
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
