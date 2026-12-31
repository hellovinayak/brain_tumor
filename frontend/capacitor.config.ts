import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'io.github.hellovinayak.neuroseg',
  appName: 'NeuroSeg',
  webDir: 'dist-mobile',
  server: {
    androidScheme: 'http',
    // Lets the app talk to a server on your home network over plain http
    // (e.g. http://192.168.x.x:8100). Hosted servers use https anyway.
    cleartext: true,
  },
  android: {
    allowMixedContent: true,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1500,
      launchAutoHide: false,
      backgroundColor: '#1e7a74',
      showSpinner: false,
      androidScaleType: 'CENTER_CROP',
      splashFullScreen: false,
      splashImmersive: false,
    },
  },
};

export default config;
