import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_');
  const recaptcha = (env.VITE_RECAPTCHA_ENTERPRISE_SITE_KEY ?? '').trim();
  const hasRealRecaptcha = recaptcha.length > 0 && !/^your_|placeholder/i.test(recaptcha);

  // Never ship an App Check debug token inside a public production bundle when a
  // real reCAPTCHA Enterprise key exists: anyone could extract it and bypass App
  // Check. (If no reCAPTCHA key is configured, the debug token is kept so the
  // hosted demo still works — revoke it in the console after judging.)
  const define: Record<string, string> = {};
  if (mode === 'production' && hasRealRecaptcha) {
    define['import.meta.env.VITE_APP_CHECK_DEBUG_TOKEN'] = JSON.stringify('');
  }

  return {
    plugins: [react(), tailwindcss()],
    define,
  };
});
