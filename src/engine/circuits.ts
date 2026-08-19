/**
 * circuits.ts — the gate-level circuit behind each calculator operation, with
 * the actual signal values carried through it.
 *
 * The Calculate tab is about a specific set of inputs, so a circuit drawn there
 * should show what every wire is *doing* for those inputs, not just its shape.
 * Each builder returns a netlist plus the value on every node, so the drawing
 * can light the active wires.
 *
 * Expressions are constructed directly rather than parsed, because the
 * tokenizer's bare-letter-run rule would split names like `Cin` into C·i·n.
 */
import { type Expr, bin, nt, vr } from './ast';
import { type Bit, type Bits, atColumn, toInt } from './compute';
import { type Env } from './evaluate';
import { type Netlist, evalNetlistNodes, exprsToNetlist } from './netlist';

export interface LiveCircuit {
  net: Netlist;
  /** Value on every gate output, keyed by node id. */
  values: Map<string, Bit>;
  /** Value on every primary input. */
  env: Env;
  /** What this circuit is, in one line. */
  caption: string;
  /** Which inputs and outputs to emphasise, by name. */
  highlight: string[];
}

const and = (a: Expr, b: Expr): Expr => bin('and', a, b);
const or = (a: Expr, b: Expr): Expr => bin('or', a, b);
const xor = (a: Expr, b: Expr): Expr => bin('xor', a, b);
const xnor = (a: Expr, b: Expr): Expr => bin('xnor', a, b);
const orAll = (xs: Expr[]): Expr => xs.reduce((p, q) => or(p, q));
const andAll = (xs: Expr[]): Expr => xs.reduce((p, q) => and(p, q));

const live = (
  outputs: { name: string; expr: Expr }[],
  vars: string[],
  env: Env,
  caption: string,
  highlight: string[] = [],
): LiveCircuit => {
  const net = exprsToNetlist(outputs, vars, 2);
  return { net, values: evalNetlistNodes(net, env) as Map<string, Bit>, env, caption, highlight };
};

/* ------------------------------------------------------------------- adders */

/**
 * Full adder, written so the A ⊕ B term is shared:
 *   S    = (A ⊕ B) ⊕ Cin
 *   Cout = A·B + Cin·(A ⊕ B)
 * Because the netlist builder memoises on structure, that shared term becomes a
 * single XOR gate with fan-out — which is precisely the two-half-adder
 * construction drawn in every textbook.
 */
export function fullAdderCircuit(a: Bit, b: Bit, cin: Bit): LiveCircuit {
  const [A, B, C] = [vr('A'), vr('B'), vr('C')];
  const half = xor(A, B);
  return live(
    [
      { name: 'S', expr: xor(half, C) },
      { name: 'Cout', expr: or(and(A, B), and(C, half)) },
    ],
    ['A', 'B', 'C'],
    { A: a, B: b, C: cin },
    'Full adder — the A ⊕ B term is shared between both outputs, giving the two-half-adder form',
    ['S', 'Cout'],
  );
}

/**
 * Full subtractor. The difference is the same XOR as the adder's sum; the
 * borrow is the adder's carry with A complemented:
 *   D    = (A ⊕ B) ⊕ Bin
 *   Bout = A'·B + A'·Bin + B·Bin,  written as A'·(B ⊕ Bin) + B·Bin to share
 */
export function fullSubtractorCircuit(a: Bit, b: Bit, bin_: Bit): LiveCircuit {
  const [A, B, C] = [vr('A'), vr('B'), vr('C')];
  const half = xor(B, C);
  return live(
    [
      { name: 'D', expr: xor(A, half) },
      { name: 'Bout', expr: or(and(nt(A), half), and(B, C)) },
    ],
    ['A', 'B', 'C'],
    { A: a, B: b, C: bin_ },
    "Full subtractor — same XOR as the adder, but the borrow uses A complemented",
    ['D', 'Bout'],
  );
}

/* --------------------------------------------------------------- comparator */

/** 1-bit comparator: three mutually exclusive flags. */
export function comparatorCircuit(a: Bit, b: Bit): LiveCircuit {
  const [A, B] = [vr('A'), vr('B')];
  return live(
    [
      { name: 'A>B', expr: and(A, nt(B)) },
      { name: 'A=B', expr: xnor(A, B) },
      { name: 'A<B', expr: and(nt(A), B) },
    ],
    ['A', 'B'],
    { A: a, B: b },
    'One comparator cell — exactly one flag is high for any input',
    ['A>B', 'A=B', 'A<B'],
  );
}

/* ---------------------------------------------------------------- mux/demux */

const selectVars = (n: number): Expr[] =>
  Array.from({ length: n }, (_, i) => vr('S' + (n - 1 - i)));

/** The AND of select literals that picks input `i`. */
const selectTerm = (n: number, i: number): Expr =>
  andAll(selectVars(n).map((s, k) => {
    const bit = (i >> (n - 1 - k)) & 1;
    return bit ? s : nt(s);
  }));

/** 2ⁿ-to-1 multiplexer: one gated AND per data input, all ORed. */
export function muxCircuit(select: Bits, data: Bits): LiveCircuit {
  const n = select.length;
  const count = 1 << n;
  const vars = [
    ...Array.from({ length: n }, (_, i) => 'S' + (n - 1 - i)),
    ...Array.from({ length: count }, (_, i) => 'I' + i),
  ];
  const env: Env = {};
  for (let i = 0; i < n; i++) env['S' + (n - 1 - i)] = select[i] ?? 0;
  for (let i = 0; i < count; i++) env['I' + i] = data[i] ?? 0;

  const expr = orAll(Array.from({ length: count },
    (_, i) => and(selectTerm(n, i), vr('I' + i))));

  return live([{ name: 'Y', expr }], vars, env,
    `${count}-to-1 multiplexer — only the gate for I${toInt(select)} can pass a value`,
    ['Y', 'I' + toInt(select)]);
}

/** 1-to-2ⁿ demultiplexer: the data line ANDed with each select condition. */
export function demuxCircuit(select: Bits, data: Bit): LiveCircuit {
  const n = select.length;
  const count = 1 << n;
  const vars = [...Array.from({ length: n }, (_, i) => 'S' + (n - 1 - i)), 'D'];
  const env: Env = { D: data };
  for (let i = 0; i < n; i++) env['S' + (n - 1 - i)] = select[i] ?? 0;

  const outputs = Array.from({ length: count }, (_, i) => ({
    name: 'Y' + i,
    expr: and(selectTerm(n, i), vr('D')),
  }));

  return live(outputs, vars, env,
    `1-to-${count} demultiplexer — the same AND structure as the mux, fanned out instead of ORed`,
    ['Y' + toInt(select)]);
}

/* ------------------------------------------------------- multi-bit cascades */

/** One stage of a ripple chain, for the block-level diagram. */
export interface CascadeStage {
  /** Column index, 0 being the least significant. */
  index: number;
  label: string;
  a: Bit;
  b: Bit;
  /** carry in for an adder, borrow in for a subtractor */
  carryIn: Bit;
  out: Bit;
  carryOut: Bit;
}

export interface Cascade {
  kind: 'add' | 'sub';
  stages: CascadeStage[];
  /** Value entering the least significant stage. */
  initialCarry: Bit;
  /** Value leaving the most significant stage. */
  finalCarry: Bit;
  carryLabel: string;
  outLabel: string;
  caption: string;
}

/**
 * The block-level picture: n full adders (or subtractors) in a row, with the
 * actual carry or borrow value on each link. This is the diagram that shows why
 * the delay is proportional to the width — stage k cannot settle until stage
 * k−1 has.
 */
export function rippleCascade(
  kind: 'add' | 'sub',
  a: Bits,
  b: Bits,
  initial: Bit = 0,
): Cascade {
  const width = Math.max(a.length, b.length);
  const stages: CascadeStage[] = [];
  let carry: Bit = initial;
  for (let c = 0; c < width; c++) {
    const x = atColumn(a, c), y = atColumn(b, c);
    const total = kind === 'add' ? x + y + carry : x - y - carry;
    const out = (total & 1) as Bit;
    const cout = (kind === 'add' ? (total >= 2 ? 1 : 0) : (total < 0 ? 1 : 0)) as Bit;
    stages.push({
      index: c,
      label: (kind === 'add' ? 'FA' : 'FS') + c,
      a: x, b: y, carryIn: carry, out, carryOut: cout,
    });
    carry = cout;
  }
  return {
    kind,
    stages,
    initialCarry: initial,
    finalCarry: carry,
    carryLabel: kind === 'add' ? 'C' : 'B',
    outLabel: kind === 'add' ? 'S' : 'D',
    caption: kind === 'add'
      ? `${width} full adders in a row. The carry out of each stage is the carry in of the next, so the most significant stage cannot settle until every stage below it has — this is why ripple-carry delay grows with the width.`
      : `${width} full subtractors in a row, with the borrow rippling leftward exactly as the carry does in an adder. In practice this circuit is not built: complementing B and setting the initial carry to 1 turns an adder into a subtractor.`,
  };
}
