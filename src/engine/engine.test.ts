import { describe, expect, it } from 'vitest';
import {
  type Cell, type TruthTable, type Basis,
  SyntaxErrorAt, buildCircuit, envFor, evaluate, exprEq, kmapGroups,
  kmapMinterm, kmapShape, layout, literalCount, netlistTruthTable, parse,
  parseConditions, popcount, render, solveFromTable, sortedVars, truthTableOf,
  looksLikeWordProblem,
  exprToNetlist, CONDITIONS_EXAMPLE,
} from './index';

const table = (vars: string[], ones: number[], dcs: number[] = []): TruthTable => ({
  vars,
  rows: Array.from({ length: 1 << vars.length },
    (_, m): Cell => (ones.includes(m) ? 1 : dcs.includes(m) ? 'X' : 0)),
});

const rowsOf = (tt: TruthTable): string => tt.rows.join('');
const BASES: Basis[] = ['mixed', 'nand', 'nor', 'both', 'xor'];

/* ------------------------------------------------------------------ §3 */

describe('tokenizer and parser', () => {
  it('accepts every notation for NOT', () => {
    const forms = ["!A", "~A", "\u00ACA", "A'", 'NOT A'];
    const seen = new Set(forms.map((f) => rowsOf(truthTableOf(parse(f), ['A']))));
    expect(seen.size).toBe(1);
    expect([...seen][0]).toBe('10');
  });

  it('accepts every notation for AND, including implicit', () => {
    const forms = ['A\u00B7B', 'A*B', 'A&B', 'A&&B', 'A AND B', 'AB'];
    const seen = new Set(forms.map((f) => rowsOf(truthTableOf(parse(f), ['A', 'B']))));
    expect([...seen]).toEqual(['0001']);
  });

  it('accepts every notation for OR', () => {
    const forms = ['A+B', 'A|B', 'A||B', 'A OR B'];
    expect(new Set(forms.map((f) => rowsOf(truthTableOf(parse(f), ['A', 'B']))))).toEqual(new Set(['0111']));
  });

  it('handles the word gates', () => {
    expect(rowsOf(truthTableOf(parse('A NAND B'), ['A', 'B']))).toBe('1110');
    expect(rowsOf(truthTableOf(parse('A NOR B'), ['A', 'B']))).toBe('1000');
    expect(rowsOf(truthTableOf(parse('A XNOR B'), ['A', 'B']))).toBe('1001');
    expect(rowsOf(truthTableOf(parse('A XOR B'), ['A', 'B']))).toBe('0110');
  });

  it("binds postfix ' tightest, so AB' negates only B", () => {
    const a = rowsOf(truthTableOf(parse("AB'C"), ['A', 'B', 'C']));
    const b = rowsOf(truthTableOf(parse('A AND (NOT B) AND C'), ['A', 'B', 'C']));
    expect(a).toBe(b);
    expect(a).toBe('00000100');   // minterm 5 = A=1, B=0, C=1
  });

  it('splits a bare run of letters into single-letter variables', () => {
    expect(sortedVars(parse('ABC'))).toEqual(['A', 'B', 'C']);
    expect(sortedVars(parse('x1 + x2'))).toEqual(['x1', 'x2']);
  });

  it.each([
    ['(A+B', 'unbalanced parens'],
    ['A+', 'trailing operator'],
    ['', 'empty input'],
    ['A $ B', 'unknown character'],
  ])('reports %s as a structured error', (src) => {
    try {
      parse(src);
      throw new Error('should have thrown');
    } catch (e) {
      expect(e).toBeInstanceOf(SyntaxErrorAt);
      const err = e as SyntaxErrorAt;
      expect(typeof err.position).toBe('number');
      expect(err.length).toBeGreaterThan(0);
    }
  });
});

/* ----------------------------------------------------------------- §10 */

describe('SPEC \u00A710 minimisation cases', () => {
  it('\u03A3m(0,1,2,5,6,7,8,9,10,14): exact cover beats the greedy answer', () => {
    const tt = table(['A', 'B', 'C', 'D'], [0, 1, 2, 5, 6, 7, 8, 9, 10, 14]);
    const r = solveFromTable(tt);
    expect(r.primes).toHaveLength(6);
    // The SPEC said 4 terms; the exact minimum is 3. Greedy-after-essentials
    // is what returns 4 here, which is exactly why Petrick is used.
    expect(r.sopCover).toHaveLength(3);
    expect(rowsOf(truthTableOf(r.sopExpr, tt.vars))).toBe(rowsOf(tt));
  });

  it("\u03A3m(1,3,7,11,15) + d(0,2,5): uses the don't-cares", () => {
    const tt = table(['A', 'B', 'C', 'D'], [1, 3, 7, 11, 15], [0, 2, 5]);
    const r = solveFromTable(tt);
    expect(r.sopCover.length).toBeLessThanOrEqual(2);
    for (const [m, c] of tt.rows.entries()) {
      if (c !== 'X') expect(evaluate(r.sopExpr, envFor(tt.vars, m))).toBe(c);
    }
  });

  it('\u03A3m(1,2,4,7) folds to a three-literal XOR chain', () => {
    const tt = table(['A', 'B', 'C'], [1, 2, 4, 7]);
    const r = solveFromTable(tt);
    expect(literalCount(r.xorExpr)).toBe(3);
    expect(render(r.xorExpr)).toMatch(/\u2295/);
    expect(rowsOf(truthTableOf(r.xorExpr, tt.vars))).toBe(rowsOf(tt));
  });

  it('\u03A3m(0,2,8,10) is one group wrapping to all four corners', () => {
    const tt = table(['A', 'B', 'C', 'D'], [0, 2, 8, 10]);
    const r = solveFromTable(tt);
    const groups = kmapGroups(kmapShape(tt.vars), r.sopCover);
    expect(groups).toHaveLength(1);
    expect(groups[0]!.cells).toHaveLength(4);
    expect(groups[0]!.wrapsHorizontally).toBe(true);
    expect(groups[0]!.wrapsVertically).toBe(true);
    expect(render(r.sopExpr)).toBe("B'\u00B7D'");
  });

  it('handles the degenerate functions', () => {
    expect(render(solveFromTable(table(['A', 'B'], [])).sopExpr)).toBe('0');
    const ones = solveFromTable(table(['A', 'B'], [0, 1, 2, 3]));
    expect(render(ones.sopExpr)).toBe('1');
    expect(ones.sopCover[0]!.mask).toBe(0);
    expect(render(solveFromTable(table(['A', 'B', 'C'], [5])).sopExpr)).toBe("A\u00B7B'\u00B7C");
    expect(render(solveFromTable({ vars: ['A', 'B'], rows: ['X', 'X', 'X', 'X'] }).sopExpr)).toBe('0');
  });

  it('is deterministic when the minimum cover is not unique', () => {
    const tt = table(['A', 'B', 'C'], [0, 1, 2, 5, 6, 7]);
    const runs = Array.from({ length: 6 }, () => render(solveFromTable(tt).sopExpr));
    expect(new Set(runs).size).toBe(1);
    expect(rowsOf(truthTableOf(solveFromTable(tt).sopExpr, tt.vars))).toBe(rowsOf(tt));
  });
});

/* ------------------------------------------------------ round-trips §10 */

describe('round-trip properties', () => {
  const samples = ['A', "A'", 'AB+C', "(A+B)'C", 'A\u2295B\u2295C', 'A NAND (B+C)',
    "AB'C+A'BC'", "((A+B)(C+D))'"];

  it('parse(render(e)) is structurally equal to e', () => {
    for (const s of samples) {
      const e = parse(s);
      expect(exprEq(parse(render(e)), e)).toBe(true);
    }
  });

  it('netlistToExpr(exprToNetlist(e)) has the same truth table as e', () => {
    for (const s of samples) {
      const e = parse(s);
      const vars = sortedVars(e);
      expect(rowsOf(netlistTruthTable(exprToNetlist(e, vars), vars))).toBe(rowsOf(truthTableOf(e, vars)));
    }
  });

  it('every basis produces a circuit with the original truth table', () => {
    const cases: [string[], number[], number[]][] = [
      [['A', 'B', 'C', 'D'], [0, 1, 2, 5, 6, 7, 8, 9, 10, 14], []],
      [['A', 'B', 'C'], [1, 2, 4, 7], []],
      [['A', 'B', 'C', 'D'], [0, 2, 8, 10], []],
      [['A', 'B', 'C', 'D'], [1, 3, 7, 11, 15], [0, 2, 5]],
      [['A', 'B'], [1], []],
      [['A', 'B'], [0, 1, 2, 3], []],
      [['A', 'B'], [], []],
      [['A', 'B', 'C', 'D', 'E'], [3, 7, 12, 19, 23, 28, 31], []],
    ];
    for (const basis of BASES) {
      for (const [vars, ones, dcs] of cases) {
        const tt = table(vars, ones, dcs);
        const net = buildCircuit(basis, solveFromTable(tt));
        const got = netlistTruthTable(net, vars).rows;
        tt.rows.forEach((c, m) => { if (c !== 'X') expect(got[m], `${basis} \u03A3m(${ones})`).toBe(c); });
        expect(() => layout(net)).not.toThrow();
      }
    }
  });

  it('holds for all 256 three-variable functions in all four bases', () => {
    for (let f = 0; f < 256; f++) {
      const rows = Array.from({ length: 8 }, (_, m): Cell => ((f >> m) & 1) as Cell);
      const tt: TruthTable = { vars: ['A', 'B', 'C'], rows };
      const r = solveFromTable(tt);
      expect(rowsOf(truthTableOf(r.sopExpr, tt.vars))).toBe(rowsOf(tt));
      expect(rowsOf(truthTableOf(r.posExpr, tt.vars))).toBe(rowsOf(tt));
      expect(rowsOf(truthTableOf(r.xorExpr, tt.vars))).toBe(rowsOf(tt));
      for (const b of BASES) expect(rowsOf(netlistTruthTable(buildCircuit(b, r), tt.vars))).toBe(rowsOf(tt));
    }
  });
});

/* ------------------------------------------------------------------ §7 */

describe('K-map geometry', () => {
  it('lays columns and rows out in Gray code order', () => {
    const shape = kmapShape(['A', 'B', 'C', 'D']);
    expect(shape.colCodes).toEqual([0, 1, 3, 2]);
    expect(shape.rowCodes).toEqual([0, 1, 3, 2]);
    expect(kmapMinterm(shape, 0, 0, 0)).toBe(0);
    expect(kmapMinterm(shape, 0, 3, 3)).toBe(10);
  });

  it('splits 5 and 6 variables across sheets that tile every minterm once', () => {
    expect(kmapShape(['A', 'B', 'C', 'D', 'E']).sheetCodes).toHaveLength(2);
    const s6 = kmapShape(['A', 'B', 'C', 'D', 'E', 'F']);
    expect(s6.sheetCodes).toHaveLength(4);
    const seen = new Set<number>();
    for (let s = 0; s < 4; s++) for (let r = 0; r < 4; r++) for (let c = 0; c < 4; c++) seen.add(kmapMinterm(s6, s, r, c));
    expect(seen.size).toBe(64);
  });
});

/* --------------------------------------------------- conditions layer */

describe('the conditions language', () => {
  it('assembles on / never / only-if in the right order', () => {
    const r = parseConditions(['vars: L T M E', 'on: L and T', 'on: M and L', 'never: E'].join('\n'));
    expect(r.errors).toEqual([]);
    expect(r.vars.map((v) => v.name)).toEqual(['L', 'T', 'M', 'E']);
    const tt = truthTableOf(r.expr!, ['L', 'T', 'M', 'E']);
    // pump runs only when E is low and (LT or ML)
    for (let m = 0; m < 16; m++) {
      const L = (m >> 3) & 1, T = (m >> 2) & 1, M = (m >> 1) & 1, E = m & 1;
      expect(tt.rows[m]).toBe(!E && ((L && T) || (M && L)) ? 1 : 0);
    }
  });

  it('expands counting quantifiers', () => {
    const r = parseConditions('vars: T P S\non: at least 2 of (T, P, S)');
    const tt = truthTableOf(r.expr!, ['T', 'P', 'S']);
    expect(rowsOf(tt)).toBe('00010111');
    const maj = parseConditions('vars: T P S\non: majority of (T, P, S)');
    expect(rowsOf(truthTableOf(maj.expr!, ['T', 'P', 'S']))).toBe('00010111');
    const one = parseConditions('vars: A B C\non: exactly 1 of (A, B, C)');
    expect(rowsOf(truthTableOf(one.expr!, ['A', 'B', 'C']))).toBe('01101000');
  });

  it('keeps the declared variable order rather than sorting', () => {
    const r = parseConditions('vars: A F H M D\nA = attendance\non: A and F and H\non: M and F and H\nnever: D');
    expect(r.vars.map((v) => v.name)).toEqual(['A', 'F', 'H', 'M', 'D']);
  });

  it('reads a minterm list with don\'t-cares', () => {
    const r = parseConditions('vars: C B K S E\nminterms: 12, 16, 18\ndontcare: 13, 17');
    expect(r.minterms).toEqual([12, 16, 18]);
    expect(r.dontCares).toEqual([13, 17]);
    expect(r.errors).toEqual([]);
  });

  it('rejects a minterm that cannot exist', () => {
    const r = parseConditions('vars: A B\nminterms: 9');
    expect(r.errors.map((e) => e.message).join()).toMatch(/does not exist/);
  });

  it('tells raw prose apart from condition lines', () => {
    const q2 = `A water pump is controlled by:
L: water level is low
T: storage-tank demand is active
M: manual-start switch is active
E: emergency shutdown is active
The pump should operate when:
1. The water level is low and the tank demands water.
2. Manual start is active and the water level is low.
3. Emergency shutdown must override every other condition.
Let the pump-control output be P(L, T, M, E).`;
    expect(looksLikeWordProblem(q2)).toBe(true);
    expect(looksLikeWordProblem(CONDITIONS_EXAMPLE)).toBe(false);
    expect(looksLikeWordProblem('vars: L T M E\non: L and T\non: M and L\nnever: E')).toBe(false);
    expect(looksLikeWordProblem('')).toBe(false);
    expect(looksLikeWordProblem('vars: T P S\non: at least 2 of (T, P, S)')).toBe(false);
  });

  it('flags a condition it cannot read', () => {
    const r = parseConditions('vars: A B\non: A and');
    expect(r.errors).toHaveLength(1);
    expect(r.expr).toBeNull();
  });
});

/* -------------------------------------------------- two-input fan-in */

describe('maximum fan-in', () => {
  const widest = (net: ReturnType<typeof buildCircuit>): number =>
    Math.max(0, ...net.nodes.map((n) => n.inputs.length));

  const CASES: [string[], number[], number[]][] = [
    [['A', 'B', 'C', 'D'], [0, 1, 2, 5, 6, 7, 8, 9, 10, 14], []],
    [['A', 'F', 'H', 'M', 'D'], [14, 28, 30], []],
    [['C', 'B', 'K', 'S', 'E'], [12, 16, 18, 20, 22, 24, 26, 28, 30], [13, 17, 21, 25, 29, 31]],
    [['A', 'B', 'C'], [1, 2, 4, 7], []],
    [['A', 'B'], [0, 1, 2, 3], []],
    [['A', 'B'], [], []],
  ];

  it.each([2, 3, 4] as const)('never exceeds %i inputs per gate, in any basis', (k) => {
    for (const basis of BASES) {
      for (const [vars, ones, dcs] of CASES) {
        const net = buildCircuit(basis, solveFromTable(table(vars, ones, dcs)), k);
        expect(widest(net), `${basis} \u03A3m(${ones})`).toBeLessThanOrEqual(k);
      }
    }
  });

  it.each([2, 3, 4, 'any'] as const)('still reproduces the function at fan-in %s', (k) => {
    for (const [vars, ones, dcs] of CASES) {
      const tt = table(vars, ones, dcs);
      const sol = solveFromTable(tt);
      for (const basis of BASES) {
        const got = netlistTruthTable(buildCircuit(basis, sol, k), vars).rows;
        tt.rows.forEach((c, m) => {
          if (c !== 'X') expect(got[m], `${basis}/${k} \u03A3m(${ones}) row ${m}`).toBe(c);
        });
      }
    }
  });

  it('holds for all 256 three-variable functions at every fan-in', () => {
    for (let f = 0; f < 256; f++) {
      const rows = Array.from({ length: 8 }, (_, m): Cell => ((f >> m) & 1) as Cell);
      const tt: TruthTable = { vars: ['A', 'B', 'C'], rows };
      const sol = solveFromTable(tt);
      for (const k of [2, 3, 'any'] as const) {
        for (const b of BASES) {
          const net = buildCircuit(b, sol, k);
          if (k !== 'any') expect(widest(net), `${b}/${k} f=${f}`).toBeLessThanOrEqual(k);
          expect(rowsOf(netlistTruthTable(net, tt.vars)), `${b}/${k} f=${f}`).toBe(rowsOf(tt));
        }
      }
    }
  });

  it('splits a wide AND into a tree as the cap tightens', () => {
    const sol = solveFromTable(table(['A', 'B', 'C', 'D'], [15]));   // one four-literal term
    expect(widest(buildCircuit('mixed', sol, 'any'))).toBe(4);
    expect(buildCircuit('mixed', sol, 4).nodes).toHaveLength(1);
    expect(buildCircuit('mixed', sol, 3).nodes).toHaveLength(2);
    expect(buildCircuit('mixed', sol, 2).nodes).toHaveLength(3);
  });

  it('mixing genuinely beats either family alone on some functions', () => {
    // EE1202 Q6: power, guard, start, auto/manual exclusive, emergency stop
    const sol = solveFromTable(truthTableOf(
      parse("P·G·A·S·M' + P·G·M·S·A'"), ['P', 'G', 'S', 'A', 'M']));
    const nand = buildCircuit('nand', sol, 2).nodes.length;
    const nor = buildCircuit('nor', sol, 2).nodes.length;
    const both = buildCircuit('both', sol, 2).nodes.length;
    expect(both).toBeLessThan(Math.min(nand, nor));
  });

  it('a mixed NAND+NOR map is never worse than the better single family', () => {
    for (const [vars, ones, dcs] of CASES) {
      const sol = solveFromTable(table(vars, ones, dcs));
      for (const k of [2, 3, 'any'] as const) {
        const nand = buildCircuit('nand', sol, k).nodes.length;
        const nor = buildCircuit('nor', sol, k).nodes.length;
        const both = buildCircuit('both', sol, k).nodes.length;
        expect(both, `\u03A3m(${ones}) at ${k}`).toBeLessThanOrEqual(Math.min(nand, nor));
      }
    }
  });

  it('the mixed map uses only NAND and NOR gates', () => {
    for (const [vars, ones, dcs] of CASES) {
      const sol = solveFromTable(table(vars, ones, dcs));
      for (const k of [2, 3, 'any'] as const) {
        const kinds = new Set(buildCircuit('both', sol, k).nodes.map((n) => n.type));
        for (const t of kinds) expect(['NAND', 'NOR']).toContain(t);
      }
    }
  });

  it('gives the textbook count for AB + CD: three two-input NANDs', () => {
    const tt = table(['A', 'B', 'C', 'D'], [3, 7, 11, 12, 13, 14, 15]);
    const sol = solveFromTable(tt);
    expect(render(sol.sopExpr)).toBe('C\u00B7D + A\u00B7B');
    const net = buildCircuit('nand', sol, 2);
    expect(net.nodes).toHaveLength(3);
    expect(net.nodes.every((n) => n.type === 'NAND')).toBe(true);
  });

  it('counts a tied-input inverter as one NAND', () => {
    const sol = solveFromTable(table(['A', 'B', 'C'], [3, 4, 5, 6, 7]));   // BC + A
    expect(render(sol.sopExpr)).toBe('B\u00B7C + A');
    const net = buildCircuit('nand', sol, 2);
    expect(net.nodes).toHaveLength(3);
    const inverter = net.nodes.find((n) => n.inputs.length === 2
      && n.inputs[0]!.k === 'in' && n.inputs[1]!.k === 'in'
      && (n.inputs[0] as { name: string }).name === (n.inputs[1] as { name: string }).name);
    expect(inverter).toBeDefined();
  });
});

/* ------------------------------------------------------ wire routing */

describe('schematic routing', () => {
  /** Every straight segment of every wire, as [x0, y0, x1, y1]. */
  const segments = (path: string): [number, number, number, number][] => {
    const parts = path.split(/(?=[MHV])/).map((p) => p.trim()).filter(Boolean);
    const head = parts[0]!.slice(1).trim().split(/\s+/).map(Number);
    let x = head[0]!, y = head[1]!;
    const out: [number, number, number, number][] = [];
    for (const p of parts.slice(1)) {
      const v = Number(p.slice(1));
      const nx = p[0] === 'H' ? v : x;
      const ny = p[0] === 'V' ? v : y;
      out.push([x, y, nx, ny]);
      x = nx; y = ny;
    }
    return out;
  };

  /**
   * A wire that runs through a gate body disappears behind the fill and comes
   * out the other side, which reads as a connection that is not there. It is a
   * drawing bug that makes the schematic say something false, so it is checked
   * rather than eyeballed.
   */
  const crossings = (net: ReturnType<typeof buildCircuit>): string[] => {
    const lay = layout(net);
    const boxes = lay.nodes.map((n) => ({ id: n.id, x0: n.x, x1: n.x + n.w, y0: n.y, y1: n.y + n.h }));
    const bad: string[] = [];
    for (const w of lay.wires) {
      const [src, rest] = w.key.split('->');
      const dst = rest?.split(':')[0];
      for (const [x0, y0, x1, y1] of segments(w.path)) {
        if (Math.abs(x1 - x0) < 2 && Math.abs(y1 - y0) < 2) continue;
        const lo = Math.min(x0, x1), hi = Math.max(x0, x1);
        const ylo = Math.min(y0, y1), yhi = Math.max(y0, y1);
        for (const b of boxes) {
          if (b.id === src || b.id === dst) continue;
          if (b.x0 < hi && b.x1 > lo && b.y0 < yhi + 0.5 && b.y1 > ylo - 0.5) bad.push(`${w.key} through ${b.id}`);
        }
      }
    }
    return bad;
  };

  it('never routes a wire through a gate it is not connected to', () => {
    const cases: [string[], number[], number[]][] = [
      [['A', 'F', 'H', 'M', 'D'], [14, 28, 30], []],                       // EE1202 Q3
      [['A', 'B', 'C', 'D'], [3, 5, 7, 10, 11, 12, 13, 14, 15], []],       // Q1
      [['L', 'T', 'M', 'E'], [10, 12, 14], []],                            // Q2
      [['A', 'B', 'C', 'D'], [0, 1, 2, 5, 6, 7, 8, 9, 10, 14], []],
      [['C', 'B', 'K', 'S', 'E'], [12, 16, 18, 20, 22, 24, 26, 28, 30], [13, 17, 21, 25, 29, 31]],
    ];
    for (const [vars, ones, dcs] of cases) {
      const sol = solveFromTable(table(vars, ones, dcs));
      for (const basis of BASES) {
        for (const fanIn of [2, 3, 'any'] as const) {
          expect(crossings(buildCircuit(basis, sol, fanIn)), `${basis}/${fanIn} \u03A3m(${ones})`).toEqual([]);
        }
      }
    }
  });
});

/* ------------------------------------------- the EE1202 assignment set */

describe('EE1202 assignment questions', () => {
  it('Q1 laboratory access controller', () => {
    const r = parseConditions([
      'vars: A B C D',
      'on: A and B', 'on: A and C', 'on: D and (B or C)',
    ].join('\n'));
    const vars = ['A', 'B', 'C', 'D'];
    const tt = truthTableOf(r.expr!, vars);
    const sol = solveFromTable(tt);
    // spot-check the specification directly against the table
    for (let m = 0; m < 16; m++) {
      const A = (m >> 3) & 1, B = (m >> 2) & 1, C = (m >> 1) & 1, D = m & 1;
      const want = (A && B) || (A && C) || (D && (B || C)) ? 1 : 0;
      expect(tt.rows[m]).toBe(want);
    }
    expect(rowsOf(truthTableOf(sol.sopExpr, vars))).toBe(rowsOf(tt));
    // every basis still reproduces it, including the NAND-only build Q1 asks for
    for (const b of BASES) expect(rowsOf(netlistTruthTable(buildCircuit(b, sol), vars))).toBe(rowsOf(tt));
  });

  it('Q4 industrial alarm: maintenance suppresses T and P but never S or G', () => {
    const r = parseConditions([
      'vars: T P S G R',
      'on: not R and at least 2 of (T, P, S)',
      'on: not R and G',
      'on: R and S',
      'on: R and G',
    ].join('\n'));
    const vars = ['T', 'P', 'S', 'G', 'R'];
    const tt = truthTableOf(r.expr!, vars);
    for (let m = 0; m < 32; m++) {
      const T = (m >> 4) & 1, P = (m >> 3) & 1, S = (m >> 2) & 1, G = (m >> 1) & 1, R = m & 1;
      const two = T + P + S >= 2;
      const want = R ? (S || G ? 1 : 0) : (two || G ? 1 : 0);
      expect(tt.rows[m], `m=${m}`).toBe(want);
    }
    // in maintenance, a temperature+pressure pair alone must NOT fire
    expect(evaluate(r.expr!, { T: 1, P: 1, S: 0, G: 0, R: 1 })).toBe(0);
    expect(evaluate(r.expr!, { T: 1, P: 1, S: 0, G: 0, R: 0 })).toBe(1);
  });

  it('Q7 secure vault: don\'t-cares are used and the cover is exact', () => {
    const vars = ['C', 'B', 'K', 'S', 'E'];
    const tt = table(vars, [12, 16, 18, 20, 22, 24, 26, 28, 30], [13, 17, 21, 25, 29, 31]);
    const sol = solveFromTable(tt);
    for (const [m, c] of tt.rows.entries()) {
      if (c !== 'X') expect(evaluate(sol.sopExpr, envFor(vars, m))).toBe(c);
    }
    // deterministic, and the NAND build Q7 part 4 asks for still matches
    expect(render(solveFromTable(tt).sopExpr)).toBe(render(sol.sopExpr));
    const net = buildCircuit('nand', sol);
    tt.rows.forEach((c, m) => {
      if (c !== 'X') expect(netlistTruthTable(net, vars).rows[m]).toBe(c);
    });
    expect(sol.primes.length).toBeGreaterThan(0);
    expect(sol.sopCover.every((p) => popcount(p.mask) > 0 || sol.sopCover.length === 1)).toBe(true);
  });

  it('Q9 dual-tank: six variables, POS from the complement, one solution reported', () => {
    const vars = ['A', 'B', 'T', 'P', 'V', 'M'];
    const tt = table(vars,
      [10, 11, 14, 15, 26, 27, 30, 31, 42, 43, 46, 47, 56, 57, 58, 59, 60, 61, 62, 63],
      [8, 9, 24, 25, 40, 41, 44, 45]);
    const sol = solveFromTable(tt);
    for (const [m, c] of tt.rows.entries()) {
      if (c !== 'X') {
        expect(evaluate(sol.sopExpr, envFor(vars, m)), `sop m=${m}`).toBe(c);
        expect(evaluate(sol.posExpr, envFor(vars, m)), `pos m=${m}`).toBe(c);
      }
    }
    const net = buildCircuit('nor', sol);
    tt.rows.forEach((c, m) => { if (c !== 'X') expect(netlistTruthTable(net, vars).rows[m]).toBe(c); });
  });
});
