/**
 * layout.ts
 */
import { type GateType, type Netlist, type Ref } from './netlist';

export interface Pt { x: number; y: number }

export interface LaidOutGate {
  id: string; type: GateType;
  x: number; y: number; w: number; h: number;
  inPins: Pt[]; out: Pt;
}

export interface LaidOutWire { path: string; from: Pt; to: Pt; key: string }

export interface Layout {
  nodes: LaidOutGate[];
  wires: LaidOutWire[];
  inputs: { name: string; x: number; y: number; pinX: number }[];
  /** The first output, kept for callers that only ever draw one. */
  output: { name: string; x: number; y: number };
  /** Every output, for multi-output blocks like a full adder. */
  outputs: { name: string; x: number; y: number }[];
  width: number;
  height: number;
}

const GW = 46, GH = 34, COL_GAP = 96, ROW_GAP = 26, PAD = 28, IN_X = 18, PIN_LEN = 14;

export function layout(net: Netlist): Layout {
  const byId = new Map(net.nodes.map((n) => [n.id, n]));
  const level = new Map<string, number>();
  const lv = (ref: Ref, seen: Set<string> = new Set()): number => {
    if (ref.k !== 'node') return 0;
    if (level.has(ref.id)) return level.get(ref.id)!;
    if (seen.has(ref.id)) throw new Error('Feedback loop through ' + ref.id);
    seen.add(ref.id);
    const n = byId.get(ref.id)!;
    const d = 1 + Math.max(0, ...n.inputs.map((r) => lv(r, seen)));
    seen.delete(ref.id);
    level.set(ref.id, d);
    return d;
  };
  for (const n of net.nodes) lv({ k: 'node', id: n.id });
  const maxLevel = Math.max(0, ...[...level.values()]);

  const byLevel: string[][] = [];
  for (let L = 0; L <= maxLevel; L++) byLevel[L] = [];
  for (const n of net.nodes) byLevel[level.get(n.id)!]!.push(n.id);

  // inputs that are actually referenced, in order of first appearance
  const usedInputs: string[] = [];
  for (const n of net.nodes) for (const r of n.inputs) if (r.k === 'in' && !usedInputs.includes(r.name)) usedInputs.push(r.name);
  for (const o of net.outputs) if (o.ref.k === 'in' && !usedInputs.includes(o.ref.name)) usedInputs.push(o.ref.name);

  const inputY = new Map<string, number>();
  usedInputs.forEach((name, i) => inputY.set(name, PAD + i * (GH + ROW_GAP) + GH / 2));

  // barycentre ordering, two passes
  const orderIdx = new Map<string, number>();
  usedInputs.forEach((name, i) => orderIdx.set('in:' + name, i));
  for (let pass = 0; pass < 3; pass++) {
    for (let L = 1; L <= maxLevel; L++) {
      const withBary = byLevel[L]!.map((id) => {
        const n = byId.get(id)!;
        const ps = n.inputs
          .map((r) => (r.k === 'const' ? undefined : orderIdx.get(r.k === 'in' ? 'in:' + r.name : r.id)))
          .filter((x): x is number => x !== undefined);
        return { id, b: ps.length ? ps.reduce((a, b) => a + b, 0) / ps.length : 0 };
      });
      withBary.sort((a, b) => a.b - b.b);
      byLevel[L] = withBary.map((x) => x.id);
      byLevel[L]!.forEach((id, i) => orderIdx.set(id, i));
    }
  }

  const colX = (L: number): number => IN_X + 46 + PIN_LEN + (L - 1) * (GW + COL_GAP) + COL_GAP;
  const pos = new Map<string, { x: number; y: number }>();
  for (let L = 1; L <= maxLevel; L++) {
    const ids = byLevel[L]!;
    // start evenly spaced, then pull each gate toward the mean y of its sources
    ids.forEach((id, i) => pos.set(id, { x: colX(L), y: PAD + i * (GH + ROW_GAP) }));
    for (const id of ids) {
      const n = byId.get(id)!;
      const ys = n.inputs
        .map((r) => (r.k === 'in' ? inputY.get(r.name) : r.k === 'node' ? (pos.get(r.id)?.y ?? PAD) + GH / 2 : undefined))
        .filter((y): y is number => y !== undefined);
      if (ys.length) pos.get(id)!.y = ys.reduce((a, b) => a + b, 0) / ys.length - GH / 2;
    }
    // resolve overlaps, keeping order
    const sorted = [...ids].sort((a, b) => pos.get(a)!.y - pos.get(b)!.y);
    let cursor = PAD;
    for (const id of sorted) {
      const p = pos.get(id)!;
      p.y = Math.max(p.y, cursor);
      cursor = p.y + GH + ROW_GAP;
    }
    byLevel[L] = sorted;
  }

  const nodes: LaidOutGate[] = net.nodes.map((n) => {
    const p = pos.get(n.id)!;
    const k = n.inputs.length;
    const inPins = n.inputs.map((_, i) => ({ x: p.x, y: p.y + (GH * (i + 1)) / (k + 1) }));
    return { id: n.id, type: n.type, x: p.x, y: p.y, w: GW, h: GH, inPins, out: { x: p.x + GW + (isInverting(n.type) ? 7 : 0), y: p.y + GH / 2 } };
  });
  const nodeById = new Map(nodes.map((n) => [n.id, n]));

  const wires: LaidOutWire[] = [];
  const trackCount = new Map<number, number>();

  // Obstacle map. A wire that runs horizontally at the source's y crosses any
  // gate sitting at that y in an intermediate column, and because gate bodies
  // are filled the wire disappears behind one and reappears the other side —
  // which reads as a connection that is not there. So every long run picks a
  // clear horizontal lane instead.
  const boxes = nodes.map((n) => ({
    id: n.id, x0: n.x - 12, x1: n.x + n.w + 10, y0: n.y - 5, y1: n.y + n.h + 5,
  }));
  const blockedH = (xa: number, xb: number, y: number, skip: Set<string>): boolean => {
    const lo = Math.min(xa, xb), hi = Math.max(xa, xb);
    return boxes.some((b) => !skip.has(b.id) && b.x0 < hi && b.x1 > lo && b.y0 < y && b.y1 > y);
  };
  const blockedV = (x: number, ya: number, yb: number, skip: Set<string>): boolean => {
    const lo = Math.min(ya, yb), hi = Math.max(ya, yb);
    return boxes.some((b) => !skip.has(b.id) && b.y0 < hi && b.y1 > lo && b.x0 < x && b.x1 > x);
  };

  // Lanes to try, in preference order: straight across at the source's height,
  // then at the target's, then just clear of each gate's top and bottom edge.
  const laneChoices = (sy: number, ty: number): number[] => {
    const mid = (sy + ty) / 2;
    const edges = boxes.flatMap((b) => [b.y0 - 7, b.y1 + 7]);
    return [sy, ty, ...edges.sort((a, b) => Math.abs(a - mid) - Math.abs(b - mid))];
  };

  for (const n of net.nodes) {
    const target = nodeById.get(n.id)!;
    n.inputs.forEach((r, i) => {
      const to = target.inPins[i]!;
      const from = r.k === 'in'
        ? { x: IN_X + 46, y: inputY.get(r.name)! }
        : r.k === 'const' ? { x: IN_X + 46, y: PAD } : nodeById.get(r.id)!.out;
      const L = level.get(n.id)!;
      const t = (trackCount.get(L) ?? 0);
      trackCount.set(L, t + 1);
      const chan = target.x - 22 - (t % 9) * 8;
      const srcKey = r.k === 'node' ? r.id : r.k === 'in' ? 'in-' + r.name : 'const';
      const skip = new Set<string>([n.id]);
      if (r.k === 'node') skip.add(r.id);

      const exit = from.x + 12 + (t % 5) * 6;
      let path: string;
      if (exit >= chan - 4 || !blockedH(from.x, chan, from.y, skip)) {
        // the direct run is clear, or the columns are adjacent — keep it simple
        path = `M ${from.x} ${from.y} H ${chan} V ${to.y} H ${to.x}`;
      } else {
        const lane = laneChoices(from.y, to.y).find((y) =>
          !blockedH(exit, chan, y, skip)
          && !blockedV(exit, from.y, y, skip)
          && !blockedV(chan, y, to.y, skip)) ?? to.y;
        path = lane === from.y
          ? `M ${from.x} ${from.y} H ${chan} V ${to.y} H ${to.x}`
          : `M ${from.x} ${from.y} H ${exit} V ${lane} H ${chan} V ${to.y} H ${to.x}`;
      }
      wires.push({ path, from, to, key: `${srcKey}->${n.id}:${i}` });
    });
  }

  // Every output gets its own stub and label on the right-hand edge.
  const outX = Math.max(colX(maxLevel) + GW + COL_GAP * 0.7, IN_X + 200);
  const outputs = net.outputs.map((o) => {
    const from = o.ref.k === 'node' ? nodeById.get(o.ref.id)!.out
      : o.ref.k === 'in' ? { x: IN_X + 46, y: inputY.get(o.ref.name)! }
      : { x: IN_X + 46, y: PAD };
    wires.push({ path: `M ${from.x} ${from.y} H ${outX}`, from, to: { x: outX, y: from.y }, key: 'out-' + o.name });
    return { name: o.name, x: outX + 8, y: from.y };
  });

  const height = Math.max(
    PAD * 2 + Math.max(0, usedInputs.length - 1) * (GH + ROW_GAP) + GH,
    PAD * 2 + Math.max(0, ...nodes.map((n) => n.y + GH)),
  );
  return {
    nodes,
    wires,
    inputs: usedInputs.map((name) => ({ name, x: IN_X, y: inputY.get(name)!, pinX: IN_X + 46 })),
    output: outputs[0] ?? { name: '', x: outX + 8, y: PAD },
    outputs,
    width: outX + 46,
    height: height + 8,
  };
}

export const isInverting = (t: GateType): boolean => t === 'NOT' || t === 'NAND' || t === 'NOR' || t === 'XNOR';
