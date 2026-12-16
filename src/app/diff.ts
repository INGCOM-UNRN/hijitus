/**
 * Diferencia por líneas (puro, sin DOM) para el historial de versiones (M35).
 */
export interface DiffLine {
  kind: 'eq' | 'del' | 'add';
  text: string;
}

/**
 * Diferencia por líneas entre `actual` y `target` usando LCS.
 */
export function diffLines(actual: string, target: string): DiffLine[] {
  const a = actual === '' ? [] : actual.split('\n');
  const b = target === '' ? [] : target.split('\n');
  const m = a.length;
  const n = b.length;

  if (m * n > 200_000) {
    return [
      ...a.map((text): DiffLine => ({ kind: 'del', text })),
      ...b.map((text): DiffLine => ({ kind: 'add', text })),
    ];
  }

  const dp = new Int32Array((m + 1) * (n + 1));
  const w = n + 1;
  for (let i = m - 1; i >= 0; i--) {
    for (let j = n - 1; j >= 0; j--) {
      dp[i * w + j] =
        a[i] === b[j]
          ? dp[(i + 1) * w + (j + 1)]! + 1
          : Math.max(dp[(i + 1) * w + j]!, dp[i * w + (j + 1)]!);
    }
  }

  const out: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < m && j < n) {
    if (a[i] === b[j]) {
      out.push({ kind: 'eq', text: a[i]! });
      i++;
      j++;
    } else if (dp[(i + 1) * w + j]! >= dp[i * w + (j + 1)]!) {
      out.push({ kind: 'del', text: a[i]! });
      i++;
    } else {
      out.push({ kind: 'add', text: b[j]! });
      j++;
    }
  }
  while (i < m) out.push({ kind: 'del', text: a[i++]! });
  while (j < n) out.push({ kind: 'add', text: b[j++]! });
  return out;
}
