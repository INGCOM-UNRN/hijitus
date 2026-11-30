/** Tokenizador mínimo de Python para colorear el código de los bloques opacos (§1.3). */

const KEYWORDS = new Set(
  'False None True and as assert async await break class continue def del elif else except finally for from global if import in is lambda nonlocal not or pass raise return try while with yield match case'.split(
    ' ',
  ),
);
const BUILTINS = new Set('print input int float str len range list dict set tuple abs min max sum round sorted enumerate zip open type isinstance'.split(' '));

export type TokenKind = 'kw' | 'str' | 'num' | 'com' | 'fn' | 'txt';

/** Tokenizador mínimo de una línea de Python, solo para colorear. */
export function tokenizeLine(line: string, inString: string | null = null): { tokens: [TokenKind, string][]; open: string | null } {
  const out: [TokenKind, string][] = [];
  let i = 0;
  let quote = inString;
  const push = (k: TokenKind, s: string) => {
    if (!s) return;
    const last = out[out.length - 1];
    if (last && last[0] === k) last[1] += s;
    else out.push([k, s]);
  };
  while (i < line.length) {
    if (quote) {
      const end = line.indexOf(quote, i);
      if (end < 0) {
        push('str', line.slice(i));
        return { tokens: out, open: quote };
      }
      push('str', line.slice(i, end + quote.length));
      i = end + quote.length;
      quote = null;
      continue;
    }
    const ch = line[i]!;
    if (ch === '#') {
      push('com', line.slice(i));
      break;
    }
    const str = /^[rRbBuUfF]{0,2}('''|"""|'|")/.exec(line.slice(i));
    if (str) {
      const q = str[1]!;
      const start = i;
      i += str[0].length;
      let j = i;
      for (; j < line.length; j++) {
        if (line[j] === '\\') j++;
        else if (line.startsWith(q, j)) break;
      }
      if (j >= line.length && q.length === 3) {
        push('str', line.slice(start));
        return { tokens: out, open: q };
      }
      push('str', line.slice(start, Math.min(j + q.length, line.length)));
      i = j + q.length;
      continue;
    }
    const word = /^[A-Za-z_À-￿][\wÀ-￿]*/.exec(line.slice(i));
    if (word) {
      const w = word[0];
      push(KEYWORDS.has(w) ? 'kw' : BUILTINS.has(w) ? 'fn' : 'txt', w);
      i += w.length;
      continue;
    }
    const num = /^\d[\d_]*(\.\d*)?([eE][+-]?\d+)?/.exec(line.slice(i));
    if (num) {
      push('num', num[0]);
      i += num[0].length;
      continue;
    }
    push('txt', ch);
    i++;
  }
  return { tokens: out, open: quote };
}
