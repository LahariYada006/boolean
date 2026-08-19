/**
 * ast.ts — the Expr type, its constructors, structural equality and rendering.
 * Pure: no React, no DOM, no dependencies.
 */

export type BinKind = 'and' | 'or' | 'xor' | 'nand' | 'nor' | 'xnor';

export type Expr =
  | { kind: 'const'; value: 0 | 1 }
  | { kind: 'var'; name: string }
  | { kind: 'not'; a: Expr }
  | { kind: 'and'; a: Expr; b: Expr }
  | { kind: 'or'; a: Expr; b: Expr }
  | { kind: 'xor'; a: Expr; b: Expr }
  | { kind: 'nand'; a: Expr; b: Expr }
  | { kind: 'nor'; a: Expr; b: Expr }
  | { kind: 'xnor'; a: Expr; b: Expr };

export const cst = (value: 0 | 1): Expr => ({ kind: 'const', value });
export const vr = (name: string): Expr => ({ kind: 'var', name });
export const nt = (a: Expr): Expr => ({ kind: 'not', a });
export const bin = (kind: BinKind, a: Expr, b: Expr): Expr => ({ kind, a, b } as Expr);

/** Left-associative fold, shared by the minimiser and the XOR factoriser. */
export const fold = (parts: Expr[], kind: BinKind): Expr =>
  parts.reduce<Expr | null>((a, b) => (a === null ? b : bin(kind, a, b)), null)!;

/** Structural equality. Required by the XOR folder in gateBasis. */
export function exprEq(x: Expr, y: Expr): boolean {
  if (x === y) return true;
  if (x.kind !== y.kind) return false;
  // the kind check above guarantees the shapes match, but TS only narrows x
  switch (x.kind) {
    case 'const': return x.value === (y as typeof x).value;
    case 'var': return x.name === (y as typeof x).name;
    case 'not': return exprEq(x.a, (y as typeof x).a);
    case 'and': case 'or': case 'xor': case 'nand': case 'nor': case 'xnor': {
      const z = y as typeof x;
      return exprEq(x.a, z.a) && exprEq(x.b, z.b);
    }
    default: { const _n: never = x; throw new Error('unhandled kind ' + String(_n)); }
  }
}

export function exprKey(e: Expr): string {
  switch (e.kind) {
    case 'const': return String(e.value);
    case 'var': return 'v:' + e.name;
    case 'not': return '!(' + exprKey(e.a) + ')';
    case 'and': case 'or': case 'xor': case 'nand': case 'nor': case 'xnor':
      return e.kind + '(' + exprKey(e.a) + ',' + exprKey(e.b) + ')';
    default: { const _n: never = e; throw new Error('unhandled kind ' + String(_n)); }
  }
}

export function collectVars(e: Expr, out: Set<string> = new Set()): Set<string> {
  switch (e.kind) {
    case 'const': break;
    case 'var': out.add(e.name); break;
    case 'not': collectVars(e.a, out); break;
    default: collectVars(e.a, out); collectVars(e.b, out); break;
  }
  return out;
}

export function sortedVars(e: Expr): string[] {
  return [...collectVars(e)].sort((a, b) =>
    a.length === b.length ? (a < b ? -1 : a > b ? 1 : 0) : a.length - b.length);
}

export function literalCount(e: Expr): number {
  switch (e.kind) {
    case 'const': return 0;
    case 'var': return 1;
    case 'not': return literalCount(e.a);
    default: return literalCount(e.a) + literalCount(e.b);
  }
}

/** Cleanup pass run in every basis: NOT(NOT x) -> x, and constant folding. */
export function simplify(e: Expr): Expr {
  switch (e.kind) {
    case 'const': case 'var': return e;
    case 'not': {
      const a = simplify(e.a);
      if (a.kind === 'not') return a.a;
      if (a.kind === 'const') return cst(a.value ? 0 : 1);
      return nt(a);
    }
    default: return bin(e.kind, simplify(e.a), simplify(e.b));
  }
}

const PREC: Record<string, number> = { or: 1, nor: 1, nand: 1, xor: 2, xnor: 2, and: 3, not: 4, var: 5, const: 5 };
const OPSYM: Record<string, string> = { and: '\u00B7', or: ' + ', xor: ' \u2295 ', xnor: ' \u2299 ', nand: ' NAND ', nor: ' NOR ' };

export function render(e: Expr): string {
  switch (e.kind) {
    case 'const': return String(e.value);
    case 'var': return e.name;
    case 'not': {
      const inner = e.a;
      if (inner.kind === 'var' || inner.kind === 'const') return render(inner) + "'";
      return '(' + render(inner) + ")'";
    }
    default: {
      const p = PREC[e.kind]!;
      const wrap = (c: Expr, right: boolean): string => {
        const cp = PREC[c.kind]!;
        return (cp < p || (cp === p && right)) ? '(' + render(c) + ')' : render(c);
      };
      return wrap(e.a, false) + OPSYM[e.kind]! + wrap(e.b, true);
    }
  }
}
