/**
 * "Formatear" (SPEC §2.2): `ruff format` compilado a WASM, solo a pedido.
 * El módulo (≈10 MB) se carga recién la primera vez que se usa; después lo
 * cachea el Service Worker.
 */
import type { Workspace } from '@astral-sh/ruff-wasm-web';

let workspace: Promise<Workspace> | null = null;

function load(): Promise<Workspace> {
  workspace ??= (async () => {
    const ruff = await import('@astral-sh/ruff-wasm-web');
    await ruff.default();
    return new ruff.Workspace(ruff.Workspace.defaultSettings(), ruff.PositionEncoding.Utf16);
  })();
  workspace.catch(() => {
    workspace = null; // reintentar la próxima vez
  });
  return workspace;
}

/** Devuelve el programa formateado; lanza si tiene errores de sintaxis. */
export async function formatPython(source: string): Promise<string> {
  return (await load()).format(source);
}
