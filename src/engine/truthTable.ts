/**
 * truthTable.ts — THE canonical form. Everything lowers to this.
 *
 * MINTERM INDEXING CONVENTION, stated once and obeyed by every module:
 * for vars = ['A','B','C'], minterm 5 = 0b101 means A=1, B=0, C=1.
 * vars[0] is the MOST SIGNIFICANT bit; the bit for vars[i] is (n - 1 - i).
 */
import { type Expr } from './ast';
import { type Env, evaluate } from './evaluate';

/** X = don't care. */
export type Cell = 0 | 1 | 'X';

export interface TruthTable {
  vars: string[];
  rows: Cell[];      // length 2^n, indexed by minterm
}

export function envFor(vars: string[], minterm: number): Env {
  const n = vars.length;
  const env: Env = {};
  for (let j = 0; j < n; j++) env[vars[j]!] = ((minterm >> (n - 1 - j)) & 1) as 0 | 1;
  return env;
}

export function truthTableOf(expr: Expr, vars: string[]): TruthTable {
  const n = vars.length;
  const rows: Cell[] = new Array(1 << n);
  for (let m = 0; m < (1 << n); m++) rows[m] = evaluate(expr, envFor(vars, m));
  return { vars, rows };
}

export const onesOf = (tt: TruthTable): number[] => tt.rows.flatMap((c, m) => (c === 1 ? [m] : []));
export const dcOf = (tt: TruthTable): number[] => tt.rows.flatMap((c, m) => (c === 'X' ? [m] : []));

export const complementTable = (tt: TruthTable): TruthTable => ({
  vars: tt.vars,
  rows: tt.rows.map((c) => (c === 'X' ? 'X' : c === 1 ? 0 : 1)),
});
