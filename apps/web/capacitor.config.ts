import type { CapacitorConfig } from '@capacitor/cli';

declare const process: { env: Record<string, string | undefined> };
const prod = (process.env.DERMA_MOBILE_PROFILE ?? '') === 'prod';

const config: CapacitorConfig = {
  appId: 'com.derma.teleconsult',
  appName: 'Derma Teleconsult',
  webDir: 'dist',
  server: {
    androidScheme: prod ? 'https' : 'http',
    cleartext: !prod,
    allowNavigation: ['*'],
  },
  android: {
    allowMixedContent: !prod,
    webContentsDebuggingEnabled: !prod,
  },
};

export default config;