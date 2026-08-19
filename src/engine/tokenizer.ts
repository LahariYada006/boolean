/**
 * tokenizer.ts — accepts every common notation for the Boolean operators.
 */

export type TokenType =
  | 'var' | 'const' | 'pnot' | 'snot'
  | 'and' | 'or' | 'xor' | 'nand' | 'nor' | 'xnor'
  | 'lp' | 'rp' | 'eof';

export interface Token {
  t: TokenType;
  p: number;
  l: number;
  v?: string | number;
}

export class SyntaxErrorAt extends Error {
  position: number;
  length: number;
  constructor(message: string, position: number, length: number) {
    super(message);
    this.position = position;
    this.length = Math.max(1, length);
  }
}
export const err: (m: string, p: number, l: number) => never =
  (m, p, l) => { throw new SyntaxErrorAt(m, p, l); };

const WORD_OPS: Record<string, string> = {
  NOT: 'not', AND: 'and', OR: 'or', XOR: 'xor',
  NAND: 'nand', NOR: 'nor', XNOR: 'xnor', XAND: 'xnor', EQ: 'xnor',
};

// Multi-char symbol ops must be tried before single-char ones.
const SYMBOLS: [string, TokenType][] = [
  ['&&', 'and'], ['||', 'or'],
  ['!', 'pnot'], ['~', 'pnot'], ['\u00AC', 'pnot'],
  ['\u00B7', 'and'], ['*', 'and'], ['&', 'and'], ['\u2227', 'and'],
  ['+', 'or'], ['|', 'or'], ['\u2228', 'or'],
  ['^', 'xor'], ['\u2295', 'xor'], ['\u2299', 'xnor'], ['\u2261', 'xnor'],
  ["'", 'snot'], ['\u2019', 'snot'],
  ['(', 'lp'], [')', 'rp'],
];

const isLetter = (c: string) => /[A-Za-z]/.test(c);
const isIdentTail = (c: string) => /[A-Za-z0-9_]/.test(c);

/**
 * Letter-run rule (documented in the UI hint):
 *   - a run matching a word operator (case-insensitive) is that operator
 *   - a run of PURE letters longer than 1 splits into single-letter variables,
 *     so `AB'C` is A · B' · C
 *   - a run containing a digit or underscore stays one identifier (`X1`, `q_a`)
 */
export function tokenize(src: string): Token[] {
  const toks: Token[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i]!;
    if (/\s/.test(c)) { i++; continue; }

    if (c === '0' || c === '1') { toks.push({ t: 'const', v: Number(c) as 0 | 1, p: i, l: 1 }); i++; continue; }
    if (/[0-9]/.test(c)) err(`Only 0 and 1 are valid constants.`, i, 1);

    if (isLetter(c)) {
      const start = i;
      while (i < src.length && isIdentTail(src[i]!)) i++;
      const run = src.slice(start, i);
      const kw = WORD_OPS[run.toUpperCase()];
      if (kw) { toks.push({ t: (kw === 'not' ? 'pnot' : kw) as TokenType, p: start, l: run.length }); continue; }
      if (/^[A-Za-z]+$/.test(run) && run.length > 1) {
        for (let k = 0; k < run.length; k++) toks.push({ t: 'var', v: run[k]!, p: start + k, l: 1 });
      } else {
        toks.push({ t: 'var', v: run, p: start, l: run.length });
      }
      continue;
    }

    const sym = SYMBOLS.find(([s]) => src.startsWith(s, i));
    if (sym) { toks.push({ t: sym[1], p: i, l: sym[0].length }); i += sym[0].length; continue; }

    err(`I don't recognise the character "${c}".`, i, 1);
  }
  toks.push({ t: 'eof', p: src.length, l: 1 });
  return toks;
}
