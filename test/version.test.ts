/**
 * Versiones (AGENTS.md, «Versiones y lanzamientos»): una sola versión SemVer
 * en package.json, pyproject.toml y el changelog, y la regla de la próxima.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.resolve(__dirname, '..');
const read = (f: string) => readFileSync(path.join(root, f), 'utf8');
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const version = (JSON.parse(read('package.json')) as { version: string }).version;

describe('versión', () => {
  it('package.json tiene una versión SemVer, y package-lock.json y pyproject.toml la misma', () => {
    expect(version).toMatch(SEMVER);
    const lock = JSON.parse(read('package-lock.json')) as { version: string; packages: Record<string, { version?: string }> };
    expect(lock.version).toBe(version);
    expect(lock.packages['']!.version).toBe(version);
    expect(read('pyproject.toml')).toMatch(new RegExp(`^version = "${version.replaceAll('.', '\\.')}"$`, 'm'));
  });

  it('el changelog tiene «Sin publicar» arriba y la última versión es la de package.json', () => {
    const secciones = [...read('CHANGELOG.md').matchAll(/^## \[([^\]]+)\](?: - (\d{4}-\d{2}-\d{2}))?$/gm)];
    expect(secciones[0]![1]).toBe('Sin publicar');
    expect(secciones[1]![1]).toBe(version);
    expect(secciones[1]![2]).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const s of secciones.slice(1)) expect(s[1]).toMatch(SEMVER);
  });
});

describe('tools/changelog.py', () => {
  /** La próxima versión desde `v` para commits con estos asuntos (y cuerpos). */
  const siguiente = (v: string, commits: [string, string?][]) =>
    execFileSync(
      'python3',
      [
        '-I',
        '-c',
        `import json, sys, importlib.util
spec = importlib.util.spec_from_file_location("cl", sys.argv[1]); cl = importlib.util.module_from_spec(spec); spec.loader.exec_module(cl)
lista = []
for c in json.loads(sys.argv[3]):
    asunto, cuerpo = (c + [""])[:2]
    m = cl.COMMIT.match(asunto)
    lista.append(("h", m["tipo"], m["alcance"], m["desc"], bool(m["rompe"]) or "BREAKING CHANGE" in (cuerpo or "")))
print(cl.siguiente(sys.argv[2], lista))`,
        path.join(root, 'tools/changelog.py'),
        v,
        JSON.stringify(commits),
      ],
      { encoding: 'utf8' },
    ).trim();

  it('feat sube la menor, fix la de parche, lo incompatible la mayor (la menor en 0.y.z)', () => {
    expect(siguiente('1.2.3', [['fix(ui): algo'], ['docs: algo']])).toBe('1.2.4');
    expect(siguiente('1.2.3', [['fix: a'], ['feat(pruebas): b']])).toBe('1.3.0');
    expect(siguiente('1.2.3', [['feat(share)!: otro formato de enlace']])).toBe('2.0.0');
    expect(siguiente('1.2.3', [['fix: a', 'BREAKING CHANGE: el zip cambia']])).toBe('2.0.0');
    expect(siguiente('0.1.0', [['feat(share)!: otro formato de enlace']])).toBe('0.2.0');
    expect(siguiente('0.1.0', [['fix: a']])).toBe('0.1.1');
  });
});

describe('SPEC §6.3 (M16)', () => {
  it('cada casilla marcada nombra al menos un archivo de prueba que existe', () => {
    const spec = read('SPEC.md');
    const sec = spec.split('### 6.3 Criterios de aceptación')[1]?.split('\n## ')[0] ?? '';
    const checked = [...sec.matchAll(/^- \[x\] (.+)$/gm)].map((m) => m[1]!);
    expect(checked.length).toBeGreaterThanOrEqual(6);
    for (const line of checked) {
      const refs = [...line.matchAll(/`((?:test|\.github\/workflows)\/[^`]+)`/g)].map((m) => m[1]!);
      expect(refs.length, `casilla sin archivo de prueba: ${line}`).toBeGreaterThan(0);
      for (const ref of refs) expect(existsSync(path.join(root, ref)), `no existe ${ref}`).toBe(true);
    }
  });
});
