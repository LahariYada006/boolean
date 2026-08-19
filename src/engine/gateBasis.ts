/**
 * gateBasis.ts — NAND-only / NOR-only conversions and XOR factoring.
 */
import { type Expr, type BinKind, bin, exprEq, fold, simplify } from './ast';
import { type Implicant } from './quineMcCluskey';
import {
  type GateNode, type GateType, type Netlist, type Ref, exprToNetlistLimited,
} from './netlist';

/** A wire plus whether the value on it is the complement of what we wanted. */
interface Signal { ref: Ref; neg: boolean }

/** 0 = the signal itself, 1 = its complement. */
type Pol = 0 | 1;
const flip = (p: Pol): Pol => (p === 0 ? 1 : 0);

export type Basis = 'mixed' | 'nand' | 'nor' | 'both' | 'xor';

/** The largest number of inputs any one gate may have. */
export type FanIn = 2 | 3 | 4 | 'any';

export const FAN_INS: FanIn[] = [2, 3, 4, 'any'];

/** What buildCircuit needs out of a solve. Kept local so there is no import cycle. */
export interface CircuitInput {
  vars: string[];
  sopCover: Implicant[];
  posCover: Implicant[];
  sopExpr: Expr;
  posExpr: Expr;
  xorExpr: Expr;
}

const flatten = (e: Expr, kind: BinKind, out: Expr[] = []): Expr[] => {
  if (e.kind === kind) { flatten(e.a, kind, out); flatten(e.b, kind, out); } else out.push(e);
  return out;
};

function isComplementPair(x: Expr, y: Expr): boolean {
  if (x.kind === 'not' && exprEq(x.a, y)) return true;
  if (y.kind === 'not' && exprEq(y.a, x)) return true;
  if (x.kind === 'xor' && y.kind === 'xnor' && exprEq(x.a, y.a) && exprEq(x.b, y.b)) return true;
  if (y.kind === 'xor' && x.kind === 'xnor' && exprEq(x.a, y.a) && exprEq(x.b, y.b)) return true;
  return false;
}
const stripNot = (e: Expr): Expr => (e.kind === 'not' ? e.a : e.kind === 'xnor' ? bin('xor', e.a, e.b) : e);

function tryFold(t1: Expr[], t2: Expr[]): Expr[] | null {
  const common: Expr[] = [], r1: Expr[] = [], r2: Expr[] = [];
  const used = new Array(t2.length).fill(false);
  for (const f of t1) {
    const j = t2.findIndex((g, k) => !used[k] && exprEq(f, g));
    if (j >= 0) { used[j] = true; common.push(f); } else r1.push(f);
  }
  for (let k = 0; k < t2.length; k++) if (!used[k]) r2.push(t2[k]!);
  if (r1.length !== 2 || r2.length !== 2) return null;

  const pairings: [number, number, number, number][] = [[0, 0, 1, 1], [0, 1, 1, 0]];
  for (const [i1, j1, i2, j2] of pairings) {
    const a1 = r1[i1]!, b1 = r1[i2]!, a2 = r2[j1]!, b2 = r2[j2]!;
    const aComp = isComplementPair(a1, a2), bComp = isComplementPair(b1, b2);
    if (!aComp || !bComp) continue;
    const a = stripNot(a1), b = stripNot(b1);
    const negs = (a1.kind === 'not' || a1.kind === 'xnor' ? 1 : 0) + (b1.kind === 'not' || b1.kind === 'xnor' ? 1 : 0);
    // one negation among the pair -> XOR; zero or two -> XNOR
    const folded = negs === 1 ? bin('xor', a, b) : bin('xnor', a, b);
    return [...common, folded];
  }
  return null;
}

export function foldXor(expr: Expr): Expr {
  if (expr.kind !== 'or') return expr;
  const terms = flatten(expr, 'or').map((t) => flatten(t, 'and'));
  let changed = true;
  while (changed) {
    changed = false;
    outer: for (let i = 0; i < terms.length; i++) {
      for (let j = i + 1; j < terms.length; j++) {
        const folded = tryFold(terms[i]!, terms[j]!);
        if (folded) {
          terms.splice(j, 1); terms[i] = folded; changed = true; break outer;
        }
      }
    }
  }
  const products = terms.map((fs) => fold(fs, 'and'));
  return fold(products, 'or');
}

/**
 * Convert an AND/OR/NOT netlist into one built only from NAND gates (or only
 * from NOR gates), at whatever fan-in the source netlist already uses.
 *
 *   NAND basis:  AND(x..) = NOT(NAND(x..))      OR(x..)  = NAND(NOT x..)
 *   NOR basis:   OR(x..)  = NOT(NOR(x..))       AND(x..) = NOR(NOT x..)
 *
 * Each signal is carried as a reference plus a polarity flag rather than being
 * inverted eagerly. An OR needs its inputs negated, and an AND hands back a
 * value that is already negated, so in a two-level SOP every one of those
 * inversions cancels and nothing is emitted for them — which is exactly why
 * AB + CD costs three NANDs and not seven. Whatever inversions survive become
 * a gate with its inputs tied together, counting as one gate as intended.
 */
export function toSingleGateBasis(net: Netlist, gate: 'NAND' | 'NOR'): Netlist {
  let uid = 0;
  const nid = (): string => 'h' + (++uid);
  const nodes: GateNode[] = [];
  const byId = new Map(net.nodes.map((n) => [n.id, n] as const));
  const memo = new Map<string, Signal>();
  const invMemo = new Map<string, Ref>();

  const emit = (inputs: Ref[]): Ref => {
    const id = nid();
    nodes.push({ id, type: gate, inputs });
    return { k: 'node', id };
  };
  const refKey = (r: Ref): string =>
    r.k === 'in' ? 'i:' + r.name : r.k === 'node' ? 'n:' + r.id : 'c:' + r.value;
  const invert = (r: Ref): Ref => {
    const key = refKey(r);
    const hit = invMemo.get(key);
    if (hit) return hit;
    const out = emit([r, r]);          // inputs tied together = one inverter
    invMemo.set(key, out);
    return out;
  };

  // the operation this basis implements directly, and its De Morgan partner
  const direct: GateType = gate === 'NAND' ? 'AND' : 'OR';
  const partner: GateType = gate === 'NAND' ? 'OR' : 'AND';

  const value = (r: Ref): Signal => {
    if (r.k !== 'node') return { ref: r, neg: false };
    const hit = memo.get(r.id);
    if (hit) return hit;
    const n = byId.get(r.id);
    if (!n) throw new Error('dangling wire to ' + r.id);
    let out: Signal;
    if (n.type === 'NOT') {
      const a = value(n.inputs[0]!);
      out = { ref: a.ref, neg: !a.neg };            // free: just flip the flag
    } else if (n.type === 'BUF') {
      out = value(n.inputs[0]!);
    } else if (n.type === direct) {
      const ins = n.inputs.map(value).map((v) => (v.neg ? invert(v.ref) : v.ref));
      out = { ref: emit(ins), neg: true };
    } else if (n.type === partner) {
      const ins = n.inputs.map(value).map((v) => (v.neg ? v.ref : invert(v.ref)));
      out = { ref: emit(ins), neg: false };
    } else {
      throw new Error(`${n.type} cannot be rebuilt from ${gate} gates alone`);
    }
    memo.set(r.id, out);
    return out;
  };

  const o = net.outputs[0]!;
  const v = value(o.ref);
  return {
    inputs: net.inputs,
    nodes,
    outputs: [{ name: o.name, ref: v.neg ? invert(v.ref) : v.ref }],
  };
}

/**
 * Technology mapping into {NAND, NOR} together.
 *
 * Every signal can be produced true or complemented, and the two gate families
 * are duals, so the choice at each node is: build it at the polarity that is
 * wanted, or build the opposite and pay one inverter.
 *
 *   AND wanted complemented -> NAND of true inputs
 *   AND wanted true         -> NOR  of complemented inputs
 *   OR  wanted complemented -> NOR  of true inputs
 *   OR  wanted true         -> NAND of complemented inputs
 *
 * A cost is computed bottom-up for both polarities of every node, then the
 * cheaper option is taken. Doing this without the choice — forcing polarity to
 * alternate down the tree — can come out worse than a single-family build,
 * because sometimes one inverter buys back several gates.
 */
export function toMixedNandNor(net: Netlist): Netlist {
  const byId = new Map(net.nodes.map((n) => [n.id, n] as const));
  const baseMemo = new Map<string, number>();
  const costMemo = new Map<string, number>();

  const cost = (r: Ref, pol: Pol): number => {
    if (r.k !== 'node') return pol === 0 ? 0 : 1;
    const key = r.id + ':' + pol;
    const hit = costMemo.get(key);
    if (hit !== undefined) return hit;
    const n = byId.get(r.id)!;
    let c: number;
    if (n.type === 'NOT') c = cost(n.inputs[0]!, flip(pol));
    else if (n.type === 'BUF') c = cost(n.inputs[0]!, pol);
    else c = Math.min(base(r.id, pol), base(r.id, flip(pol)) + 1);
    costMemo.set(key, c);
    return c;
  };

  /** Cost of building this node directly at `pol`, ignoring the invert option. */
  const base = (id: string, pol: Pol): number => {
    const key = id + ':' + pol;
    const hit = baseMemo.get(key);
    if (hit !== undefined) return hit;
    const n = byId.get(id)!;
    const c = 1 + n.inputs.reduce((sum, i) => sum + cost(i, flip(pol)), 0);
    baseMemo.set(key, c);
    return c;
  };

  let uid = 0;
  const nodes: GateNode[] = [];
  const emitMemo = new Map<string, Ref>();
  const invMemo = new Map<string, Ref>();
  const mk = (type: GateType, inputs: Ref[]): Ref => {
    const id = 'm' + (++uid);
    nodes.push({ id, type, inputs });
    return { k: 'node', id };
  };
  const refKey = (r: Ref): string =>
    r.k === 'in' ? 'i:' + r.name : r.k === 'node' ? 'n:' + r.id : 'c:' + r.value;
  const invert = (r: Ref): Ref => {
    const key = refKey(r);
    const hit = invMemo.get(key);
    if (hit) return hit;
    const out = mk('NAND', [r, r]);
    invMemo.set(key, out);
    return out;
  };

  const emit = (r: Ref, pol: Pol): Ref => {
    if (r.k !== 'node') return pol === 0 ? r : invert(r);
    const key = r.id + ':' + pol;
    const hit = emitMemo.get(key);
    if (hit) return hit;
    const n = byId.get(r.id)!;
    let out: Ref;
    if (n.type === 'NOT') out = emit(n.inputs[0]!, flip(pol));
    else if (n.type === 'BUF') out = emit(n.inputs[0]!, pol);
    else if (base(r.id, pol) <= base(r.id, flip(pol)) + 1) {
      const ins = n.inputs.map((i) => emit(i, flip(pol)));
      // AND complemented and OR true both land on NAND; the other two on NOR
      const isAnd = n.type === 'AND';
      out = mk(isAnd === (pol === 1) ? 'NAND' : 'NOR', ins);
    } else {
      out = invert(emit(r, flip(pol)));
    }
    emitMemo.set(key, out);
    return out;
  };

  const o = net.outputs[0]!;
  return { inputs: net.inputs, nodes, outputs: [{ name: o.name, ref: emit(o.ref, 0) }] };
}

export function buildCircuit(
  basis: Basis,
  { vars, sopExpr, posExpr, xorExpr }: CircuitInput,
  fanIn: FanIn = 2,
): Netlist {
  const k = fanIn === 'any' ? Number.POSITIVE_INFINITY : fanIn;
  if (basis === 'nand') return toSingleGateBasis(exprToNetlistLimited(simplify(sopExpr), vars, k), 'NAND');
  if (basis === 'nor') return toSingleGateBasis(exprToNetlistLimited(simplify(posExpr), vars, k), 'NOR');
  if (basis === 'both') {
    // Mapping with fan-out is not solved exactly by the per-node cost above:
    // a shared subtree gets counted once per use, which can mislead the choice.
    // So generate the candidates and keep whichever came out smallest, rather
    // than claiming an optimum the search does not actually guarantee.
    const sopNet = exprToNetlistLimited(simplify(sopExpr), vars, k);
    const posNet = exprToNetlistLimited(simplify(posExpr), vars, k);
    const candidates = [
      toMixedNandNor(sopNet),
      toMixedNandNor(posNet),
      toSingleGateBasis(sopNet, 'NAND'),
      toSingleGateBasis(posNet, 'NOR'),
    ];
    return candidates.reduce((best, c) => (c.nodes.length < best.nodes.length ? c : best));
  }
  return exprToNetlistLimited(simplify(basis === 'xor' ? xorExpr : sopExpr), vars, k);
}
