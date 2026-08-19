/**
 * parser.ts — recursive descent.
 */
import { type Expr, type BinKind, bin, cst, nt, vr } from './ast';
import { type Token, type TokenType, err, tokenize } from './tokenizer';

export function parse(src: string): Expr {
  const toks = tokenize(src);
  let i = 0;
  const peek = (): Token => toks[i]!;
  const eat = (t: TokenType): Token | null => { if (toks[i]!.t === t) { return toks[i++]!; } return null; };
  const startsAtom = (t: TokenType) => t === 'var' || t === 'const' || t === 'lp' || t === 'pnot';

  function parseOr(): Expr {
    let left = parseXor();
    for (;;) {
      const t = peek();
      if (t.t === 'or' || t.t === 'nor' || t.t === 'nand') {
        i++;
        const right = parseXor();
        left = bin(t.t as BinKind, left, right);
      } else return left;
    }
  }
  function parseXor(): Expr {
    let left = parseAnd();
    for (;;) {
      const t = peek();
      if (t.t === 'xor' || t.t === 'xnor') { i++; left = bin(t.t as BinKind, left, parseAnd()); }
      else return left;
    }
  }
  function parseAnd(): Expr {
    let left = parseUnary();
    for (;;) {
      const t = peek();
      if (t.t === 'and') { i++; left = bin('and', left, parseUnary()); }
      else if (startsAtom(t.t)) { left = bin('and', left, parseUnary()); } // implicit AND
      else return left;
    }
  }
  function parseUnary(): Expr {
    if (eat('pnot')) return nt(parseUnary());
    return parsePostfix();
  }
  function parsePostfix(): Expr {
    let e = parseAtom();
    while (eat('snot')) e = nt(e);
    return e;
  }
  function parseAtom(): Expr {
    const t = peek();
    if (t.t === 'var') { i++; return vr(String(t.v)); }
    if (t.t === 'const') { i++; return cst(t.v as 0 | 1); }
    if (t.t === 'lp') {
      i++;
      const e = parseOr();
      if (!eat('rp')) err('This bracket is never closed.', t.p, 1);
      return e;
    }
    if (t.t === 'rp') err('Closing bracket with nothing to close.', t.p, t.l);
    if (t.t === 'eof') err('The expression ends early — an operand is missing here.', Math.max(0, t.p - 1), 1);
    err('An operand should go here, not an operator.', t.p, t.l);
  }

  if (toks.length === 1) err('Nothing to parse yet.', 0, 1);
  const e = parseOr();
  if (peek().t !== 'eof') err('I could not read the rest of this.', peek().p, peek().l);
  return e;
}
