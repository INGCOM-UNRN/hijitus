/**
 * Al descargar un archivo, un comentario arriba con la fecha y la hora
 * (`# Descargado de hijitus: 2026-12-17 08:52:10 (UTC-03:00)`). Puro: se
 * prueba en Node.
 *
 * - Va después de un shebang (`#!…`) o de la declaración de codificación
 *   (PEP 263), que tienen que seguir en la primera o la segunda línea.
 * - Si el archivo ya la trae (se descargó, se volvió a abrir y se descarga
 *   otra vez), se reemplaza en vez de sumar otra.
 */

export const MARCA = '# Descargado de hijitus: ';

const CODING = /^[ \t\f]*#.*?coding[:=][ \t]*[-\w.]+/;

const dos = (n: number) => String(n).padStart(2, '0');

/** `2026-12-17 08:52:10 (UTC-03:00)`, en la hora local de `d`. */
export function fechaLocal(d: Date): string {
  const off = -d.getTimezoneOffset();
  const signo = off >= 0 ? '+' : '-';
  const abs = Math.abs(off);
  return (
    `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())} ` +
    `${dos(d.getHours())}:${dos(d.getMinutes())}:${dos(d.getSeconds())} ` +
    `(UTC${signo}${dos(Math.floor(abs / 60))}:${dos(abs % 60)})`
  );
}

/** El texto con la marca de la descarga en su lugar. */
export function conMarcaDeTiempo(texto: string, d: Date): string {
  const lineas = texto.split('\n');
  let i = 0;
  if (lineas[0]?.startsWith('#!')) i = 1;
  if (i < 2 && CODING.test(lineas[i] ?? '')) i++;
  else if (i === 0 && CODING.test(lineas[1] ?? '')) {
    // Una línea cualquiera y la codificación en la segunda: la codificación tiene que quedar ahí.
    i = 2;
  }
  const marca = `${MARCA}${fechaLocal(d)}`;
  if (lineas[i]?.startsWith(MARCA)) lineas[i] = marca;
  else lineas.splice(i, 0, marca);
  return lineas.join('\n');
}
