declare module '*?url' {
  const url: string;
  export default url;
}

interface ImportMeta {
  /** Vite reemplaza `import.meta.env.DEV` en tiempo de build (sin `?.`). */
  /** `BASE_URL`: la ruta donde se publica (`/`, o `/hijitus/` en GitHub Pages; `HIJITUS_BASE` en vite.config.ts). */
  readonly env: { readonly DEV: boolean; readonly BASE_URL: string; readonly VITE_BANCO_URL?: string };
}

declare module '*?raw' {
  const text: string;
  export default text;
}

declare module '*?worker&url' {
  const url: string;
  export default url;
}

/** Definido por vite.config.ts: incluye el gancho de pruebas en un build (benchmark). */
declare const __HIJITUS_HOOK__: boolean;

/** Definido por vite.config.ts: la versión SemVer, con `+<commit>` si no es la del tag. */
declare const __HIJITUS_VERSION__: string;
declare const __HIJITUS_CHANGELOG__: readonly { version: string; heading: string; body: string }[];

/** Definido por vite.config.ts: dirección fija del apunte del curso (SPEC §5). */
declare const __HIJITUS_APUNTE__: string;
