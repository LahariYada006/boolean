/**
 * solve.ts — the one call the UI makes. Table in, everything out.
 */
import { type Expr, literalCount, simplify } from './ast';
import { type TruthTable, complementTable, dcOf, onesOf } from './truthTable';
import {
  type ChartRow, type Implicant, type MergeCube,
  coverToPOS, coverToSOP, primeImplicants, selectCover,
} from './quineMcCluskey';
import { foldXor } from './gateBasis';

export interface Solution {
  tt: TruthTable;
  vars: string[];
  primes: Implicant[];
  steps: MergeCube[][];
  chart: ChartRow[];
  essentials: number[];
  sopCover: Implicant[];
  posCover: Implicant[];
  sopExpr: Expr;
  posExpr: Expr;
  xorExpr: Expr;
  sopLiterals: number;
  posLiterals: number;
}

export function solveFromTable(tt: TruthTable): Solution {
  const n = tt.vars.length;
  const ones = onesOf(tt), dcs = dcOf(tt);
  const { primes, steps } = primeImplicants(n, ones, dcs);
  const { cover, essentials, chart } = selectCover(primes, ones);
  const sopExpr = coverToSOP(cover, tt.vars);

  const ctt = complementTable(tt);
  const cOnes = onesOf(ctt), cDcs = dcOf(ctt);
  const cRes = primeImplicants(n, cOnes, cDcs);
  const cSel = selectCover(cRes.primes, cOnes);
  const posExpr = coverToPOS(cSel.cover, tt.vars);

  const xorExpr = simplify(foldXor(sopExpr));

  return {
    tt, vars: tt.vars, primes, steps, chart, essentials,
    sopCover: cover, posCover: cSel.cover,
    sopExpr, posExpr, xorExpr,
    sopLiterals: literalCount(sopExpr), posLiterals: literalCount(posExpr),
  };
}
