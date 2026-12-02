declare module '*?url' {
  const url: string;
  export default url;
}

interface ImportMeta {
  /** Vite reemplaza `import.meta.env.DEV` en tiempo de build (sin `?.`). */
  readonly env: { readonly DEV: boolean };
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
