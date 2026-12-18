/**
 * Escritor de ZIP mínimo, sin dependencias: deflate con `CompressionStream`
 * (el mismo que usan los enlaces), nombres en UTF-8 y sin ZIP64 (los
 * proyectos son chicos). Es puro: se prueba en Node, leyendo el resultado
 * con el `zipfile` de CPython.
 */

export interface ZipEntry {
  nombre: string;
  datos: Uint8Array;
  fecha?: Date;
}

let crcTable: Uint32Array | null = null;

export function crc32(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) crc = crcTable[(crc ^ data[i]!) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

async function deflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new CompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/** Fecha y hora en el formato de MS-DOS (hora local, resolución de 2 s). */
function dosTime(d: Date): { time: number; date: number } {
  const year = Math.max(1980, d.getFullYear());
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Arma un ZIP con `entries` (los nombres tienen que ser únicos). */
export async function makeZip(entries: ZipEntry[]): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const e of entries) {
    const name = enc.encode(e.nombre);
    const crc = crc32(e.datos);
    const packed = await deflate(e.datos);
    // Si comprimir no ayuda, se guarda tal cual.
    const stored = packed.length >= e.datos.length;
    const body = stored ? e.datos : packed;
    const method = stored ? 0 : 8;
    const { time, date } = dosTime(e.fecha ?? new Date());
    const FLAG_UTF8 = 0x0800;

    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true); // versión necesaria
    lv.setUint16(6, FLAG_UTF8, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, time, true);
    lv.setUint16(12, date, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, body.length, true);
    lv.setUint32(22, e.datos.length, true);
    lv.setUint16(26, name.length, true);
    lv.setUint16(28, 0, true);
    local.set(name, 30);
    locals.push(local, body);

    const central = new Uint8Array(46 + name.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true); // versión que lo hizo
    cv.setUint16(6, 20, true);
    cv.setUint16(8, FLAG_UTF8, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, time, true);
    cv.setUint16(14, date, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, body.length, true);
    cv.setUint32(24, e.datos.length, true);
    cv.setUint16(28, name.length, true);
    // extra, comentario, disco, atributos internos y externos: 0
    cv.setUint32(42, offset, true);
    central.set(name, 46);
    centrals.push(central);

    offset += local.length + body.length;
  }
  const centralSize = centrals.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const parts = [...locals, ...centrals, end];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const MAX_ZIP_UNCOMPRESSED = 20 * 1024 * 1024;

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Lee un ZIP (métodos 0 = sin compresión y 8 = deflate-raw), verificando el
 * CRC32 de cada entrada (M87). Puro: se prueba en Node.
 */
export async function readZip(buf: Uint8Array): Promise<ZipEntry[]> {
  const view = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // Buscar el End of Central Directory (0x06054b50) desde el final.
  const minEocd = Math.max(0, buf.length - 65557);
  let eocd = -1;
  for (let i = buf.length - 22; i >= minEocd; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error('El archivo no es un ZIP válido.');

  const count = view.getUint16(eocd + 10, true);
  const cdOffset = view.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const entries: ZipEntry[] = [];
  let pos = cdOffset;
  let totalSize = 0;

  for (let i = 0; i < count; i++) {
    if (pos + 46 > buf.length || view.getUint32(pos, true) !== 0x02014b50) {
      throw new Error('Directorio central del ZIP dañado.');
    }
    const method = view.getUint16(pos + 10, true);
    const crc = view.getUint32(pos + 16, true);
    const compSize = view.getUint32(pos + 20, true);
    const uncompSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localOffset = view.getUint32(pos + 42, true);
    const nombre = dec.decode(buf.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (nombre.endsWith('/')) continue;
    totalSize += uncompSize;
    if (totalSize > MAX_ZIP_UNCOMPRESSED) throw new Error('El ZIP supera el tamaño permitido.');

    if (localOffset + 30 > buf.length || view.getUint32(localOffset, true) !== 0x04034b50) {
      throw new Error(`Entrada dañada en el ZIP: ${nombre}`);
    }
    const lNameLen = view.getUint16(localOffset + 26, true);
    const lExtraLen = view.getUint16(localOffset + 28, true);
    const start = localOffset + 30 + lNameLen + lExtraLen;
    if (start + compSize > buf.length) throw new Error(`Entrada truncada en el ZIP: ${nombre}`);
    const comp = buf.subarray(start, start + compSize);
    let datos: Uint8Array;
    if (method === 0) datos = comp.slice();
    else if (method === 8) datos = await inflate(comp);
    else throw new Error(`Método de compresión no soportado (${method}) en ${nombre}`);
    if (crc32(datos) !== crc) throw new Error(`Datos corruptos (CRC) en ${nombre}`);
    entries.push({ nombre, datos });
  }
  return entries;
}
