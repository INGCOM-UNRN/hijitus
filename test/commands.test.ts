/** Paleta de comandos (M96): la lista sale de los menús y se filtra. */
import { describe, expect, it } from 'vitest';
import { commandList, filterCommands, normalize } from '../src/app/commands.js';
import type { Menu } from '../src/app/menubar.js';

const noop = () => {};
const menus: Menu[] = [
  {
    label: 'Archivo',
    items: [
      { label: 'Nuevo archivo…', shortcut: 'Ctrl+Alt+N', action: noop },
      { label: 'Descargar el proyecto (.zip)', action: noop },
      'sep',
      { label: 'Proyectos…', action: noop },
    ],
  },
  {
    label: 'Ejecutar',
    items: [
      { label: 'Ejecutar / Continuar', shortcut: 'F5', action: noop },
      { label: 'Paso', shortcut: 'F10', action: noop, enabled: () => false },
      { label: 'Ir a la línea actual', shortcut: 'Alt+F5', action: noop },
    ],
  },
];
const labels = (q: string) => filterCommands(commandList(menus), q).map((c) => c.item.label);

describe('paleta de comandos (M96)', () => {
  it('tiene todas las acciones de los menús, sin separadores', () => {
    const all = commandList(menus);
    expect(all.map((c) => `${c.menu} › ${c.item.label}`)).toEqual([
      'Archivo › Nuevo archivo…',
      'Archivo › Descargar el proyecto (.zip)',
      'Archivo › Proyectos…',
      'Ejecutar › Ejecutar / Continuar',
      'Ejecutar › Paso',
      'Ejecutar › Ir a la línea actual',
    ]);
    expect(commandList(menus, (it) => it.label === 'Paso')).toHaveLength(5);
  });

  it('filtra por palabras, sin importar mayúsculas ni tildes', () => {
    expect(normalize('Línea ACTUAL')).toBe('linea actual');
    expect(labels('')).toHaveLength(6);
    expect(labels('linea')).toEqual(['Ir a la línea actual']);
    expect(labels('PROY')).toEqual(['Proyectos…', 'Descargar el proyecto (.zip)']);
    // Por el menú y por el atajo.
    expect(labels('ejecutar paso')).toEqual(['Paso']);
    expect(labels('f10')).toEqual(['Paso']);
    expect(labels('zzz')).toEqual([]);
  });

  it('primero lo que empieza con la búsqueda', () => {
    // «Ejecutar / Continuar» empieza con «ejec»; los demás de Ejecutar lo tienen solo en el menú.
    expect(labels('ejec')[0]).toBe('Ejecutar / Continuar');
    expect(labels('ejec')).toHaveLength(3);
  });
});
