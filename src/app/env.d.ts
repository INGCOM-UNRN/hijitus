declare module '*?url' {
  const url: string;
  export default url;
}

interface ImportMeta {
  readonly env?: { readonly DEV?: boolean };
}

declare module '*?raw' {
  const text: string;
  export default text;
}
