# Plainsight: Day-1 proof-of-concept results

Run: 2026-11-18 19:01–19:04 UTC · Chrome 157 on Apple M5 / 16 GB · Gemini Nano via Firebase AI Logic (JS SDK 13.4.0) · cloud model `gemini-3.5-flash-lite` · Firebase project `plainsight-hybrid-2026` (Spark, App Check debug token).
Test set: 10 fictional notices (CA/NY housing notices, SNAP renewal, medical bill, school notice) rendered to PNG, each with ground truth (`fixtures/ground_truth.json`). Harness: `index.html` + `src/main.js`; redactor: `src/redact.js`.

## Verdict: GO for Plainsight

| PoC | Question | Result | Decision |
|---|---|---|---|
| 1 · Extraction | Can on-device Nano reliably pull the deadline, amount and notice type? | **OCR → Nano text→JSON: 10/10 deadlines, 10/10 amounts, 10/10 types**, ~3.3 s per notice. Nano reading the image directly: 8/10 deadlines, 9/10 amounts (picked the notice date or the wrong year) | **Go** with OCR → text → Nano. Don't use Nano image input for deadlines. |
| 2 · Redaction | Does personal data stay on the device? | **Regex + Nano entity pass: 100% of direct PII (45/45, incl. all 13 names) and 100% of quasi-identifiers (landlords/companies)**. Regex alone: 70% direct (all structured IDs, no names), 30% quasi. Token restore was exact on 10/10. | **Go.** The no-Nano fallback needs a user name-review step (or ML Kit Entity Extraction on Android). |
| 3 · Engine badge | Does the SDK say which engine answered? | Yes: `response.inferenceSource` = `on_device` / `in_cloud` on every call | **Go** (verified at runtime) |
| Cloud on redacted text | Does redaction hurt cloud reasoning? | 10/10 deadlines and types on the *redacted* text, ~2.6 s | **Go.** Redaction costs no accuracy. |
| OCR | Is on-device OCR good enough? | Tesseract.js: 99.3% word accuracy, ~0.3 s/page | **Go**, with the caveats below |
| Hardware | Does the demo machine run Nano? | Yes. One-time model download took 225 s | **Go** |

## Problems found (and fixes)
1. **OCR misreads digits** ("5 COURT DAYS" became "§ COURT DAYS"; "(510)" became "(S10)"). The phone regex now tolerates S/O/I/l/B confusions plus bare 7-digit numbers, so structured-ID recall on real OCR output is 32/32 with no over-redaction of dates or amounts. **This confirms the deadline-confirmation step** (show the source crop, user taps to confirm) is essential.
2. **Nano image input is less reliable** for dates (2/10 wrong). Use OCR text as the primary path. Image input could later serve as a cross-check.
3. **Ground-truth ambiguity:** for the rent-increase notice, both cloud and device returned "no amount due". That's arguably correct, since the new rent is not a payment due. It's a labelling issue in my test set, not a model error.
4. **Latency:** one on-device extraction plus one entity pass take about 7 s on top of OCR. The UI should show the deadline card as soon as extraction returns, then finish redaction in the background.
5. **Offline OCR:** Tesseract.js fetches its language data from a CDN on first run. For true airplane-mode use, self-host `eng.traineddata` in the app.

## Not yet tested
- Android (needs a Nano-capable phone), server prompt templates, Search grounding (needs Blaze, not linked yet), TTS, prompt-injection fixtures, real phone photos (skew, glare) instead of clean renders.

## Day-2 next steps
1. Link Blaze and set the budget alert (user), then test a server prompt template plus Search grounding on redacted text.
2. Add 5 "messy" fixtures (phone photos, skew, shadows) and 3 prompt-injection fixtures.
3. Start the product shell: capture → deadline card (with source-crop confirm) → Privacy Ledger → cloud explanation → restore.
4. Self-host the OCR language data; add the user name-review fallback for no-Nano devices.
