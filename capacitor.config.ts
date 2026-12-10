import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.qidu.reader',
  appName: '栖读',
  webDir: 'dist',
  backgroundColor: '#f7f5ef',
  server: { androidScheme: 'https', errorPath: 'webview-error.html' },
  android: {
    backgroundColor: '#f7f5ef',
    allowMixedContent: false,
    minWebViewVersion: 108,
    resolveServiceWorkerRequests: false,
    loggingBehavior: 'debug',
  },
  plugins: {
    SystemBars: { style: 'LIGHT', insetsHandling: 'native', initialViewportFitValueHint: 'contain' },
    SplashScreen: { launchAutoHide: true, backgroundColor: '#f7f5ef', showSpinner: false },
  },
};

export default config;
