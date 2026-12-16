import { describe, expect, it } from 'vitest';
import {
  apunteBaseUrl,
  apunteFileName,
  apunteItemKey,
  checkApunteVersion,
  sanitizeApunteParam,
  searchApunte,
} from '../src/app/apunte_types.js';
import { readShareHash } from '../src/app/share.js';

describe('contrato del apunte (SPEC §5.1)', () => {
  it('acepta versiones 1.x y rechaza versiones mayores incompatibles', () => {
    expect(checkApunteVersion('1.0')).toBeNull();
    expect(checkApunteVersion('1.3')).toBeNull();
    expect(checkApunteVersion('2.0')).toMatch(/necesita actualizar hijitus/);
    expect(checkApunteVersion('0.9')).toMatch(/necesita actualizar hijitus/);
    expect(checkApunteVersion('')).toMatch(/necesita actualizar hijitus/);
    expect(checkApunteVersion(null)).toMatch(/necesita actualizar hijitus/);
  });

  it('normaliza la dirección base con barra final', () => {
    expect(apunteBaseUrl('https://ingcom-unrn.github.io/apunte-ingreso/hijitus-apunte')).toBe(
      'https://ingcom-unrn.github.io/apunte-ingreso/hijitus-apunte/',
    );
    expect(apunteBaseUrl('/apunte-local/')).toBe('/apunte-local/');
  });

  it('busca sin distinguir tildes ni mayúsculas y prioriza el título', () => {
    const entradas = [
      { pagina: 'fundamentos', ancla: 'vars', titulo: 'Variables', texto: 'Los lazos se ven después.' },
      { pagina: 'lazos', ancla: 'while', titulo: 'Lazos con while', texto: 'Repetición con condición.' },
    ];
    const res = searchApunte(entradas, 'lázos');
    expect(res.map((r) => r.pagina)).toEqual(['lazos', 'fundamentos']);
  });

  it('genera claves y nombres de archivo estables válidos', () => {
    expect(apunteItemKey('lazos', 'ej-c-contador')).toBe('lazos/ej-c-contador');
    expect(apunteFileName('lazos', 'ej-c-contador')).toBe('lazos_ej-c-contador.py');
    expect(apunteFileName('3', 'ej/1')).toMatch(/^[A-Za-z_][A-Za-z0-9_-]*\.py$/);
  });

  it('sanitiza parámetros de #apunte= y rechaza URLs', async () => {
    expect(sanitizeApunteParam('lazos')).toBe('lazos');
    expect(sanitizeApunteParam('https://otro.sitio/')).toBeUndefined();
    expect(sanitizeApunteParam('../secreto')).toBeUndefined();

    const ok = await readShareHash('#apunte=lazos&seccion=while-lazos');
    expect(ok).toEqual({ apunte: 'lazos', seccion: 'while-lazos' });

    const bad = await readShareHash('#apunte=https://evil.example/x');
    expect(bad).toBeNull();
  });
});
