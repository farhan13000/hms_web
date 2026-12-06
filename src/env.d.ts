/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Shown in the top bar until the hospital settings endpoint arrives (A04). */
  readonly VITE_HOSPITAL_NAME?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
