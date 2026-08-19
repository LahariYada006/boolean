/**
 * quineMcCluskey.ts
 */
import { type Expr, cst, fold, nt, vr } from './ast';
import { petrick } from './petrick';

/** A cube in n-space. A set bit in `mask` means that variable is FIXED. */
export interface Cube {
  mask: number;    // 1 = variable participates, 0 = don't care in this cube
  bits: number;    // value of the fixed variables (bits outside mask are 0)
  minterms: number[];
}

export interface Implicant extends Cube {
  isEssential: boolean;
}

/** A cube as it appears in one column of the merge table. */
export interface MergeCube extends Cube {
  used: boolean;
}

export interface Literal { name: string; neg: boolean }
export interface ChartRow { m: number; by: number[] }
export type Score = [terms: number, literals: number, signature: string];

export interface CoverResult {
  cover: Implicant[];
  essentials: number[];
  chart: ChartRow[];
}

export const popcount = (x: number): number => { let c = 0; while (x) { x &= x - 1; c++; } return c; };
export const covers = (imp: Cube, m: number): boolean => (m & imp.mask) === imp.bits;

export function primeImplicants(n: number, ones: number[], dontCares: number[]): { primes: Implicant[]; steps: MergeCube[][] } {
  const full = (1 << n) - 1;
  const seed = new Map<string, MergeCube>();
  for (const m of [...ones, ...dontCares]) seed.set(`${full}:${m}`, { mask: full, bits: m, minterms: [m], used: false });
  let current = [...seed.values()];
  const primes = new Map<string, Implicant>();
  const steps: MergeCube[][] = [];

  while (current.length) {
    const next = new Map<string, MergeCube>();
    for (let a = 0; a < current.length; a++) {
      for (let b = a + 1; b < current.length; b++) {
        const A = current[a]!, B = current[b]!;
        if (A.mask !== B.mask) continue;
        const diff = A.bits ^ B.bits;
        if (popcount(diff) !== 1) continue;
        A.used = true; B.used = true;
        const mask = A.mask & ~diff;
        const bits = A.bits & ~diff;
        const key = `${mask}:${bits}`;
        if (!next.has(key)) {
          const minterms = [...new Set([...A.minterms, ...B.minterms])].sort((x, y) => x - y);
          next.set(key, { mask, bits, minterms, used: false });
        }
      }
    }
    steps.push(current.map((c) => ({ mask: c.mask, bits: c.bits, minterms: c.minterms, used: c.used })));
    for (const c of current) {
      if (!c.used) primes.set(`${c.mask}:${c.bits}`, { mask: c.mask, bits: c.bits, minterms: c.minterms, isEssential: false });
    }
    current = [...next.values()];
  }
  const list = [...primes.values()].sort((a, b) => a.minterms[0]! - b.minterms[0]! || a.mask - b.mask);
  return { primes: list, steps };
}

/** Full cover selection: essential PIs, then Petrick on what's left. */
export function selectCover(primes: Implicant[], ones: number[]): CoverResult {
  if (ones.length === 0) return { cover: [], essentials: [], chart: [] };

  const chart: ChartRow[] = ones.map((m) => ({ m, by: primes.map((_p, i) => i).filter((i) => covers(primes[i]!, m)) }));
  const essential = new Set<number>();
  for (const row of chart) if (row.by.length === 1) essential.add(row.by[0]!);
  for (const i of essential) primes[i]!.isEssential = true;

  const covered = new Set<number>();
  for (const i of essential) for (const m of primes[i]!.minterms) covered.add(m);
  const remaining = ones.filter((m) => !covered.has(m));

  if (remaining.length === 0) {
    const cover = [...essential].map((i) => primes[i]!);
    return { cover: sortCover(cover), essentials: [...essential], chart };
  }

  const candidates = primes.map((_p, i) => i).filter((i) => !essential.has(i));
  const sums = remaining.map((m) =>
    candidates.map((ci, k) => ({ ci, k })).filter(({ ci }) => covers(primes[ci]!, m)).map(({ k }) => k));
  const products = petrick(sums);

  let best: { cover: Implicant[]; score: Score } | null = null;
  for (const prod of products) {
    const picks: number[] = [];
    for (let k = 0; k < candidates.length; k++) if ((prod >> BigInt(k)) & 1n) picks.push(candidates[k]!);
    const all = [...essential, ...picks].map((i) => primes[i]!);
    const terms = all.length;
    const lits = all.reduce((s, p) => s + popcount(p.mask), 0);
    const sig = sortCover(all).map((p) => p.minterms.join('.')).join('|');
    const score: Score = [terms, lits, sig];
    if (!best || score[0] < best.score[0] ||
      (score[0] === best.score[0] && score[1] < best.score[1]) ||
      (score[0] === best.score[0] && score[1] === best.score[1] && score[2] < best.score[2])) {
      best = { cover: sortCover(all), score };
    }
  }
  return { cover: best!.cover, essentials: [...essential], chart };
}

const sortCover = (c: Implicant[]): Implicant[] =>
  [...c].sort((a, b) => a.minterms[0]! - b.minterms[0]! || a.mask - b.mask);

export function implicantLiterals(imp: Implicant, vars: string[]): Literal[] {
  const n = vars.length;
  const out: Literal[] = [];
  for (let j = 0; j < n; j++) {
    const bit = 1 << (n - 1 - j);
    if (imp.mask & bit) out.push({ name: vars[j]!, neg: !(imp.bits & bit) });
  }
  return out;
}

/** SOP expression for a cover. Empty cover = 0; a mask-0 implicant = 1. */
export function coverToSOP(cover: Implicant[], vars: string[]): Expr {
  if (cover.length === 0) return cst(0);
  const terms = cover.map((imp) => {
    const lits = implicantLiterals(imp, vars);
    if (lits.length === 0) return cst(1);
    return fold(lits.map((l) => (l.neg ? nt(vr(l.name)) : vr(l.name))), 'and');
  });
  if (terms.some((t) => t.kind === 'const' && t.value === 1)) return cst(1);
  return fold(terms, 'or');
}

/** POS from the cover of the COMPLEMENT, via De Morgan on each term. */
export function coverToPOS(coverOfComplement: Implicant[], vars: string[]): Expr {
  if (coverOfComplement.length === 0) return cst(1);
  const sums = coverOfComplement.map((imp) => {
    const lits = implicantLiterals(imp, vars);
    if (lits.length === 0) return cst(0);
    return fold(lits.map((l) => (l.neg ? vr(l.name) : nt(vr(l.name)))), 'or');
  });
  if (sums.some((s) => s.kind === 'const' && s.value === 0)) return cst(0);
  return fold(sums, 'and');
}
