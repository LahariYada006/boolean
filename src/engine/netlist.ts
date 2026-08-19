/**
 * netlist.ts — Expr -> Netlist, plus netlist evaluation and cost metrics.
 */
import { type Expr, exprKey } from './ast';
import { type Env } from './evaluate';
import { type TruthTable, envFor } from './truthTable';

export type GateType = 'AND' | 'OR' | 'NOT' | 'XOR' | 'NAND' | 'NOR' | 'XNOR' | 'BUF';

/** Where a gate input comes from. */
export type Ref =
  | { k: 'in'; name: string }
  | { k: 'node'; id: string }
  | { k: 'const'; value: 0 | 1 };

export interface GateNode { id: string; type: GateType; inputs: Ref[] }

export interface Netlist {
  inputs: string[];
  nodes: GateNode[];
  outputs: { name: string; ref: Ref }[];
}

let uid = 0;
const nid = (): string => 'g' + (++uid);

/** Expr -> Netlist. Shared subtrees are merged into fan-out via exprKey. */
export function exprToNetlist(expr: Expr, vars: string[]): Netlist {
  uid = 0;
  const nodes: GateNode[] = [];
  const memo = new Map<string, Ref>();
  const build = (e: Expr): Ref => {
    const key = exprKey(e);
    if (memo.has(key)) return memo.get(key)!;
    let ref: Ref;
    switch (e.kind) {
      case 'var': ref = { k: 'in', name: e.name }; break;
      case 'const': ref = { k: 'const', value: e.value }; break;
      case 'not': {
        const id = nid();
        nodes.push({ id, type: 'NOT', inputs: [build(e.a)] });
        ref = { k: 'node', id }; break;
      }
      default: {
        const id = nid();
        const a = build(e.a), b = build(e.b);
        nodes.push({ id, type: e.kind.toUpperCase() as GateType, inputs: [a, b] });
        ref = { k: 'node', id }; break;
      }
    }
    memo.set(key, ref);
    return ref;
  };
  const out = build(expr);
  return { inputs: vars, nodes, outputs: [{ name: 'F', ref: out }] };
}

/** Collect an associative chain, so a·b·c becomes one three-input gate. */
function flattenAssoc(e: Expr, kind: Expr['kind'], out: Expr[] = []): Expr[] {
  if (e.kind === kind && (e.kind === 'and' || e.kind === 'or' || e.kind === 'xor')) {
    flattenAssoc(e.a, kind, out);
    flattenAssoc(e.b, kind, out);
  } else out.push(e);
  return out;
}

/**
 * Expr -> Netlist with a cap on how many inputs any one gate may have.
 *
 * Associative chains (AND/OR/XOR) are collected and then split into a tree of
 * gates of at most `maxFanIn` inputs each, so `A·B·C·D` is one four-input AND
 * when the cap is 4, two gates when it is 3, and three gates when it is 2.
 * Pass Infinity for no cap.
 */
export function exprToNetlistLimited(expr: Expr, vars: string[], maxFanIn: number): Netlist {
  const k = Math.max(2, maxFanIn);
  uid = 0;
  const nodes: GateNode[] = [];
  const memo = new Map<string, Ref>();

  const emit = (type: GateType, inputs: Ref[]): Ref => {
    const id = nid();
    nodes.push({ id, type, inputs });
    return { k: 'node', id };
  };

  /** Fold a wide chain into a tree of gates that each respect the cap. */
  const tree = (type: GateType, parts: Ref[]): Ref => {
    let level = parts;
    while (level.length > k) {
      const next: Ref[] = [];
      for (let i = 0; i < level.length; i += k) {
        const chunk = level.slice(i, i + k);
        next.push(chunk.length === 1 ? chunk[0]! : emit(type, chunk));
      }
      level = next;
    }
    return level.length === 1 ? level[0]! : emit(type, level);
  };

  const build = (e: Expr): Ref => {
    const key = exprKey(e);
    const hit = memo.get(key);
    if (hit) return hit;
    let ref: Ref;
    switch (e.kind) {
      case 'var': ref = { k: 'in', name: e.name }; break;
      case 'const': ref = { k: 'const', value: e.value }; break;
      case 'not': ref = emit('NOT', [build(e.a)]); break;
      default: {
        const type = e.kind.toUpperCase() as GateType;
        // Flattening an associative chain is only useful when gates may be wider
        // than two inputs. At a cap of 2 the expression is already a binary
        // tree, and flattening would build the intermediate gates outside the
        // memo — which silently duplicates a shared subexpression instead of
        // giving it fan-out. The full adder's shared A ⊕ B depends on this.
        const assoc = e.kind === 'and' || e.kind === 'or' || e.kind === 'xor';
        const parts = assoc && k > 2
          ? flattenAssoc(e, e.kind).map(build)
          : [build(e.a), build(e.b)];
        ref = tree(type, parts);
        break;
      }
    }
    memo.set(key, ref);
    return ref;
  };

  const out = build(expr);
  return { inputs: vars, nodes, outputs: [{ name: 'F', ref: out }] };
}

/**
 * Several named outputs over shared inputs, built into ONE netlist.
 *
 * The memo is shared across outputs, so a subexpression used by more than one
 * of them becomes a single gate with fan-out rather than being duplicated. In a
 * full adder that is exactly the A ⊕ B term feeding both the sum and the carry
 * — the sharing that turns two independent circuits into the standard
 * two-half-adder construction.
 */
export function exprsToNetlist(
  outputs: { name: string; expr: Expr }[],
  vars: string[],
  maxFanIn = 2,
): Netlist {
  const k = Math.max(2, maxFanIn);
  uid = 0;
  const nodes: GateNode[] = [];
  const memo = new Map<string, Ref>();

  const emit = (type: GateType, inputs: Ref[]): Ref => {
    const id = nid();
    nodes.push({ id, type, inputs });
    return { k: 'node', id };
  };
  const tree = (type: GateType, parts: Ref[]): Ref => {
    let level = parts;
    while (level.length > k) {
      const next: Ref[] = [];
      for (let i = 0; i < level.length; i += k) {
        const chunk = level.slice(i, i + k);
        next.push(chunk.length === 1 ? chunk[0]! : emit(type, chunk));
      }
      level = next;
    }
    return level.length === 1 ? level[0]! : emit(type, level);
  };
  const build = (e: Expr): Ref => {
    const key = exprKey(e);
    const hit = memo.get(key);
    if (hit) return hit;
    let ref: Ref;
    switch (e.kind) {
      case 'var': ref = { k: 'in', name: e.name }; break;
      case 'const': ref = { k: 'const', value: e.value }; break;
      case 'not': ref = emit('NOT', [build(e.a)]); break;
      default: {
        const type = e.kind.toUpperCase() as GateType;
        // Flattening an associative chain is only useful when gates may be wider
        // than two inputs. At a cap of 2 the expression is already a binary
        // tree, and flattening would build the intermediate gates outside the
        // memo — which silently duplicates a shared subexpression instead of
        // giving it fan-out. The full adder's shared A ⊕ B depends on this.
        const assoc = e.kind === 'and' || e.kind === 'or' || e.kind === 'xor';
        const parts = assoc && k > 2
          ? flattenAssoc(e, e.kind).map(build)
          : [build(e.a), build(e.b)];
        ref = tree(type, parts);
        break;
      }
    }
    memo.set(key, ref);
    return ref;
  };

  return {
    inputs: vars,
    nodes,
    outputs: outputs.map((o) => ({ name: o.name, ref: build(o.expr) })),
  };
}

const GATE_FN: Record<GateType, (v: (0 | 1)[]) => 0 | 1> = {
  AND: (v) => v.every((x) => x === 1) ? 1 : 0,
  OR: (v) => v.some((x) => x === 1) ? 1 : 0,
  NOT: (v) => (v[0] ? 0 : 1),
  BUF: (v) => v[0]!,
  XOR: (v) => (v.reduce<number>((a, b) => a ^ b, 0) ? 1 : 0),
  XNOR: (v) => (v.reduce<number>((a, b) => a ^ b, 0) ? 0 : 1),
  NAND: (v) => v.every((x) => x === 1) ? 0 : 1,
  NOR: (v) => v.some((x) => x === 1) ? 0 : 1,
};

/** Cycle detection is mandatory: a feedback loop must name the nodes, not blow the stack. */
/** Value of every node, for annotating a drawing with live signal values. */
export function evalNetlistNodes(net: Netlist, env: Env): Map<string, 0 | 1> {
  const byId = new Map(net.nodes.map((n) => [n.id, n]));
  const memo = new Map<string, 0 | 1>();
  const stack = new Set<string>();
  const val = (ref: Ref): 0 | 1 => {
    if (ref.k === 'in') {
      const v = env[ref.name];
      if (v === undefined) throw new Error('unconnected input pin: ' + ref.name);
      return v;
    }
    if (ref.k === 'const') return ref.value;
    const hit = memo.get(ref.id);
    if (hit !== undefined) return hit;
    if (stack.has(ref.id)) throw new Error('Feedback loop through ' + [...stack].join(' → '));
    stack.add(ref.id);
    const node = byId.get(ref.id);
    if (!node) throw new Error('dangling wire to ' + ref.id);
    const v = GATE_FN[node.type](node.inputs.map(val));
    stack.delete(ref.id);
    memo.set(ref.id, v);
    return v;
  };
  for (const o of net.outputs) val(o.ref);
  return memo;
}

export function evalNetlist(net: Netlist, env: Env): 0 | 1 {
  const byId = new Map(net.nodes.map((n) => [n.id, n]));
  const memo = new Map<string, 0 | 1>();
  const stack = new Set<string>();
  const val = (ref: Ref): 0 | 1 => {
    if (ref.k === 'in') {
      const v = env[ref.name];
      if (v === undefined) throw new Error('unconnected input pin: ' + ref.name);
      return v;
    }
    if (ref.k === 'const') return ref.value;
    if (memo.has(ref.id)) return memo.get(ref.id)!;
    if (stack.has(ref.id)) throw new Error('Feedback loop through ' + [...stack].join(' \u2192 '));
    stack.add(ref.id);
    const node = byId.get(ref.id);
    if (!node) throw new Error('dangling wire to ' + ref.id);
    const v = GATE_FN[node.type](node.inputs.map(val));
    stack.delete(ref.id);
    memo.set(ref.id, v);
    return v;
  };
  return val(net.outputs[0]!.ref);
}

export const netlistTruthTable = (net: Netlist, vars: string[]): TruthTable => ({
  vars, rows: Array.from({ length: 1 << vars.length }, (_, m) => evalNetlist(net, envFor(vars, m))),
});

export function circuitStats(net: Netlist): { gates: number; depth: number } {
  const byId = new Map(net.nodes.map((n) => [n.id, n]));
  const memo = new Map<string, number>();
  const depth = (ref: Ref): number => {
    if (ref.k !== 'node') return 0;
    if (memo.has(ref.id)) return memo.get(ref.id)!;
    const node = byId.get(ref.id)!;
    const d = 1 + Math.max(0, ...node.inputs.map(depth));
    memo.set(ref.id, d);
    return d;
  };
  return { gates: net.nodes.length, depth: Math.max(0, ...net.outputs.map((o) => depth(o.ref))) };
}
