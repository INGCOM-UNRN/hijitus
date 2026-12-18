/**
 * Historial de la barra de estado (M100): los últimos avisos, con su hora,
 * para leer el que el siguiente tapó. Puro (se prueba en Node).
 *
 * - Un aviso repetido (el mismo texto que el último) no se agrega: suma una vez más.
 * - Lo que avisa la sincronización mientras se escribe (`rutina`) es un estado
 *   que cambia a cada tecla: reemplaza al aviso de rutina anterior si es el
 *   último, y de un informe de rutina solo quedan las partes de advertencia o
 *   error («Sincronizado…» no se guarda).
 * - Como mucho `MAX_AVISOS`. Al pasarse, se va primero el aviso más viejo que
 *   no es un error: los errores quedan aunque los tapen otros.
 */
export const MAX_AVISOS = 20;

export type Nivel = 'info' | 'warn' | 'error';

export interface Aviso {
  texto: string;
  nivel: Nivel;
  /** Hora del último (ms desde la época). */
  hora: number;
  /** Cuántas veces seguidas se repitió. */
  veces: number;
  rutina: boolean;
  /** Detalles técnicos para copiar (p. ej. error inesperado de la UI, M119). */
  detalles?: string;
}

export interface Parte {
  text: string;
  cls?: string;
}

const nivelDe = (cls: string | undefined): Nivel => (cls === 'error' ? 'error' : cls === 'warn' ? 'warn' : 'info');

export class StatusLog {
  private items: Aviso[] = [];

  /** Los avisos, del más viejo al más nuevo. */
  get avisos(): readonly Aviso[] {
    return this.items;
  }

  /** Registra lo que se mostró en la barra. Devuelve si la lista cambió. */
  push(parts: readonly Parte[], hora: number, rutina = false, detalles?: string): boolean {
    const shown = rutina ? parts.filter((p) => nivelDe(p.cls) !== 'info') : parts;
    const texto = shown
      .map((p) => p.text.trim())
      .filter(Boolean)
      .join(' · ');
    if (!texto) return false;
    const nivel = shown.reduce<Nivel>((n, p) => {
      const x = nivelDe(p.cls);
      return n === 'error' || x === 'error' ? 'error' : n === 'warn' || x === 'warn' ? 'warn' : 'info';
    }, 'info');
    const last = this.items[this.items.length - 1];
    if (last && last.texto === texto) {
      last.veces++;
      last.hora = hora;
      if (detalles) last.detalles = detalles;
      return true;
    }
    if (rutina && last?.rutina) this.items.pop();
    this.items.push({ texto, nivel, hora, veces: 1, rutina, ...(detalles ? { detalles } : {}) });
    while (this.items.length > MAX_AVISOS) {
      const i = this.items.findIndex((a) => a.nivel !== 'error');
      this.items.splice(Math.max(i, 0), 1);
    }
    return true;
  }

  clear() {
    this.items = [];
  }
}
