import { initializeApp } from 'firebase/app';
import { initializeAppCheck, ReCaptchaEnterpriseProvider } from 'firebase/app-check';
import { getAI, GoogleAIBackend } from 'firebase/ai';

const env = import.meta.env;

export const app = initializeApp({
  apiKey: env.VITE_FB_APIKEY,
  authDomain: env.VITE_FB_AUTHDOMAIN,
  projectId: env.VITE_FB_PROJECTID,
  storageBucket: env.VITE_FB_STORAGEBUCKET,
  messagingSenderId: env.VITE_FB_MESSAGINGSENDERID,
  appId: env.VITE_FB_APPID,
});

// Local development uses a registered App Check debug token (never committed).
// Production builds use reCAPTCHA Enterprise via VITE_RECAPTCHA_ENTERPRISE_KEY.
if (env.DEV && env.VITE_APPCHECK_DEBUG_TOKEN) self.FIREBASE_APPCHECK_DEBUG_TOKEN = env.VITE_APPCHECK_DEBUG_TOKEN;
initializeAppCheck(app, {
  provider: new ReCaptchaEnterpriseProvider(env.VITE_RECAPTCHA_ENTERPRISE_KEY || 'debug-only-placeholder'),
  isTokenAutoRefreshEnabled: true,
});

export const ai = getAI(app, { backend: new GoogleAIBackend(), useLimitedUseAppCheckTokens: true });
