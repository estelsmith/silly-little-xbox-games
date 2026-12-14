/// <reference types="vite/client" />

declare const __BUILD_HASH__: string | undefined;
declare const __BUILD_TIME_UTC__: string | undefined;
declare const __BUILD_TIME_USE_UTC__: boolean | undefined;

interface ImportMetaEnv {
  readonly VITE_ENABLE_DEBUG?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}

declare module "*.glb" {
  const src: string;
  export default src;
}
