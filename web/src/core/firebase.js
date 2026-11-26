import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, GoogleAIBackend } from 'firebase/ai';
import { getRemoteConfig, fetchAndActivate, getValue } from 'firebase/remote-config';
import { getPerformance, trace } from 'firebase/performance';

const env = import.meta.env;

export const app = initializeApp({
  apiKey: env.VITE_FB_APIKEY,
  authDomain: env.VITE_FB_AUTHDOMAIN,
  projectId: env.VITE_FB_PROJECTID,
  storageBucket: env.VITE_FB_STORAGEBUCKET,
  messagingSenderId: env.VITE_FB_MESSAGINGSENDERID,
  appId: env.VITE_FB_APPID,
});

// App Check: reCAPTCHA Enterprise in production. Local development (vite dev server only) uses a
// registered debug token from .env.local, which is never committed and never included in production builds.
if (import.meta.env.DEV) self.FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN || true;
initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_ENTERPRISE_KEY),
  isTokenAutoRefreshEnabled: true,
});

export const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });

// Remote Config: model names and feature flags can change during judging without a redeploy.
// In-app defaults keep everything working offline or before the first fetch.
const DEFAULTS = {
  cloud_model: 'gemini-3.5-flash-lite',
  grounding_enabled: true,
  deadline_check_enabled: true,
  caseworker_share_enabled: true,
  tts_enabled: true,
  tts_model: 'gemini-2.5-flash-preview-tts',
};
const rc = getRemoteConfig(app);
rc.settings.minimumFetchIntervalMillis = import.meta.env.DEV ? 60_000 : 3_600_000;
rc.settings.fetchTimeoutMillis = 4_000;
rc.defaultConfig = DEFAULTS;
export const configReady = fetchAndActivate(rc).catch(() => false); // offline: defaults

export const config = {
  string: (k) => getValue(rc, k).asString() || DEFAULTS[k],
  flag: (k) => getValue(rc, k).asBoolean(),
};

// Performance Monitoring: one custom trace per pipeline step, tagged with where it ran.
let perf = null;
try { perf = getPerformance(app); } catch { /* unsupported browser */ }
export async function traced(name, fn, attrs = {}) {
  const t = perf ? trace(perf, name) : null;
  t?.start();
  try {
    const result = await fn();
    if (t && result?.source) t.putAttribute('engine', result.source);
    return result;
  } finally {
    if (t) { for (const [k, v] of Object.entries(attrs)) t.putAttribute(k, String(v)); t.stop(); }
  }
}
