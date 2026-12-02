/**
 * Heurística de memoria (SPEC §5): donde está disponible (Chromium con la
 * página aislada, o sea Modo A), `performance.measureUserAgentSpecificMemory`
 * mide la memoria de los Workers; el runtime reinicia el intérprete si crece
 * de forma anómala durante una ejecución. Es best-effort: el navegador puede
 * tardar en responder, y una asignación muy rápida puede ganarle.
 */

/** Resultado de `performance.measureUserAgentSpecificMemory()` (lo que se usa). */
export interface MemoryMeasurement {
  breakdown: { bytes: number; attribution: { scope?: string; url?: string }[] }[];
}

/** Bytes atribuidos a Workers dedicados (el de ejecución y el de reserva). */
export function workerBytes(m: MemoryMeasurement): number {
  return m.breakdown.filter((b) => b.attribution.some((a) => a.scope === 'DedicatedWorkerGlobalScope')).reduce((s, b) => s + b.bytes, 0);
}

/**
 * Medición de memoria de los Workers, donde existe (§5: Chromium con la
 * página aislada, o sea Modo A). Best-effort: el navegador puede tardar en
 * responder (espera a una recolección de basura).
 */
export function defaultMemoryMeter(): (() => Promise<number>) | undefined {
  const perf = performance as Performance & { measureUserAgentSpecificMemory?: () => Promise<MemoryMeasurement> };
  if (!globalThis.crossOriginIsolated || typeof perf.measureUserAgentSpecificMemory !== 'function') return undefined;
  return async () => workerBytes(await perf.measureUserAgentSpecificMemory!());
}

/** Crecimiento de memoria por encima del inicio de la ejecución que se considera anómalo. */
export const MEMORY_GROWTH_LIMIT = 1024 * 1024 * 1024;

