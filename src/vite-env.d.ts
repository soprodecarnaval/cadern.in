/// <reference types="vite/client" />

declare namespace JSX {
  interface IntrinsicElements {
    "midi-player": React.DetailedHTMLProps<
      React.HTMLAttributes<HTMLElement>,
      HTMLElement
    > & {
      src?: string;
      "sound-font"?: string;
    };
  }
}

interface ImportMetaEnv {
  readonly VITE_FIREBASE_API_KEY: string;
  readonly VITE_FIREBASE_AUTH_DOMAIN: string;
  readonly VITE_FIREBASE_PROJECT_ID: string;
  readonly VITE_FIREBASE_STORAGE_BUCKET: string;
  readonly VITE_FIREBASE_MESSAGING_SENDER_ID: string;
  readonly VITE_FIREBASE_APP_ID: string;
  readonly VITE_FIREBASE_MEASUREMENT_ID: string | undefined;
  readonly VITE_FIRESTORE_DATABASE_ID: string;
  readonly VITE_FEATURE_FLAG_COLLAB_FLOW: string | undefined;
  readonly VITE_FEATURE_FLAG_BROWSER_UPLOAD: string | undefined;
  readonly VITE_FEATURE_FLAG_SMART_FORMATTING: string | undefined;
  readonly VITE_FEATURE_FLAG_LOW_BRASS_ADAPTATION: string | undefined;
  readonly VITE_FEATURE_FLAG_CUSTOM_AUTH_EMAIL: string | undefined;
  readonly VITE_ANALYTICS: string | undefined;
  readonly VITE_USE_EMULATORS: string | undefined;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
