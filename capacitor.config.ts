import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'br.com.bgdcash.app',
  appName: 'BGD Cash',
  webDir: 'www',
  android: {
    allowMixedContent: false,
  },
};

export default config;
