import { type PointerEvent, useRef, useState } from 'react';
import { type BinKind, type Expr, bin, nt, vr } from '../engine/ast';
import { type GateType } from '../engine/netlist';
import { isInverting } from '../engine/layout';
import { type Theme } from '../theme';
import { GateSymbol } from './GateSymbol';

export interface DNode {
  id: string;
  type: 'IN' | 'OUT' | 'AND' | 'OR' | 'NOT' | 'XOR' | 'NAND' | 'NOR' | 'XNOR';
  x: number;
  y: number;
  name?: string;
}

export interface DWire { from: { node: string }; to: { node: string; pin: number } }
export interface Diagram { nodes: DNode[]; wires: DWire[] }

export interface TraceResult {
  expr: Expr | null;
  errors: string[];
  warnings: string[];
  reachable: Set<string>;
}

export interface DiagramEditorProps {
  dg: Diagram;
  setDg: (d: Diagram) => void;
  t: Theme;
  trace: TraceResult;
}


export const ARITY: Record<string, number> = { IN: 0, OUT: 1, NOT: 1, AND: 2, OR: 2, XOR: 2, NAND: 2, NOR: 2, XNOR: 2 };

/** Memoised post-order DFS from the output node. Cycles, unconnected pins and
    fan-in collisions are reported; unreachable nodes are only warned about. */
export function traceDiagram(nodes: DNode[], wires: DWire[]): TraceResult {
  const byId = new Map(nodes.map((n) => [n.id, n] as const));
  const errors: string[] = [], warnings: string[] = [];
  const src = new Map<string, string>();
  for (const w of wires) {
    const key = w.to.node + ':' + w.to.pin;
    if (src.has(key)) {
      const n = byId.get(w.to.node);
      errors.push(`Two wires land on pin ${w.to.pin + 1} of ${n ? n.type : w.to.node}. A pin takes one wire.`);
    } else src.set(key, w.from.node);
  }
  const outs = nodes.filter((n) => n.type === 'OUT');
  if (outs.length === 0) errors.push('Add an output node and wire it up to read the function.');
  if (outs.length > 1) warnings.push('Only the first output node is read.');
  if (errors.length) return { expr: null, errors, warnings, reachable: new Set() };

  const memo = new Map<string, Expr | null>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const reachable = new Set<string>();
  const build = (id: string): Expr | null => {
    const n = byId.get(id);
    if (!n) { errors.push('A wire points at a node that is gone.'); return null; }
    reachable.add(id);
    if (memo.has(id)) return memo.get(id)!;
    if (onStack.has(id)) {
      const cyc = stack.slice(stack.indexOf(id)).map((x) => byId.get(x)?.type ?? x);
      errors.push(`Feedback loop: ${cyc.join(' → ')} → ${byId.get(id)!.type}. Combinational circuits have no loops.`);
      return null;
    }
    onStack.add(id); stack.push(id);
    let out: Expr | null = null;
    if (n.type === 'IN') out = vr(n.name ?? '?');
    else {
      const k = ARITY[n.type] ?? 0;
      const kids: (Expr | null)[] = [];
      for (let p = 0; p < k; p++) {
        const from = src.get(id + ':' + p);
        if (from === undefined) { errors.push(`${n.type} has nothing on input pin ${p + 1}.`); kids.push(null); continue; }
        kids.push(build(from));
      }
      if (!kids.some((x) => x === null)) {
        if (n.type === 'OUT') out = kids[0]!;
        else if (n.type === 'NOT') out = nt(kids[0]!);
        else out = bin(n.type.toLowerCase() as BinKind, kids[0]!, kids[1]!);
      }
    }
    onStack.delete(id); stack.pop();
    memo.set(id, out);
    return out;
  };
  const expr = build(outs[0]!.id);
  const dead = nodes.filter((n) => !reachable.has(n.id));
  if (dead.length) warnings.push(`${dead.length} node${dead.length > 1 ? 's are' : ' is'} not reachable from the output — ignored.`);
  return { expr: errors.length ? null : expr, errors, warnings, reachable };
}



const NODE_H = 34;

export function DiagramEditor({ dg, setDg, t, trace }: DiagramEditorProps) {
  const [pending, setPending] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const drag = useRef<{ id: string; dx: number; dy: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const nextIn = (): string => {
    const used = new Set(dg.nodes.filter((n) => n.type === 'IN').map((n) => n.name));
    return 'ABCDEF'.split('').find((c) => !used.has(c)) ?? 'A';
  };
  const add = (type: DNode['type']): void => {
    const id = 'n' + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
    const col = type === 'IN' ? 30 : type === 'OUT' ? 470 : 220;
    const y = 30 + (dg.nodes.filter((n) => n.type === type).length % 7) * 52;
    setDg({ ...dg, nodes: [...dg.nodes, { id, type, x: col, y, name: type === 'IN' ? nextIn() : undefined }] });
    setSel(id);
  };
  const removeNode = (id: string): void => setDg({
    nodes: dg.nodes.filter((n) => n.id !== id),
    wires: dg.wires.filter((w) => w.from.node !== id && w.to.node !== id),
  });

  const onDown = (e: PointerEvent<SVGGElement>, id: string): void => {
    const n = dg.nodes.find((x) => x.id === id)!;
    const pt = svgRef.current!.getBoundingClientRect();
    drag.current = { id, dx: e.clientX - pt.left - n.x, dy: e.clientY - pt.top - n.y };
    setSel(id);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: PointerEvent<SVGSVGElement>): void => {
    if (!drag.current) return;
    const pt = svgRef.current!.getBoundingClientRect();
    const x = Math.max(4, Math.min(660, e.clientX - pt.left - drag.current.dx));
    const y = Math.max(4, Math.min(400, e.clientY - pt.top - drag.current.dy));
    const id = drag.current.id;
    setDg({ ...dg, nodes: dg.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) });
  };
  const onUp = (): void => { drag.current = null; };

  const clickOut = (id: string): void => setPending(pending === id ? null : id);
  const clickIn = (id: string, pin: number): void => {
    if (!pending) return;
    if (pending === id) { setPending(null); return; }
    setDg({
      ...dg,
      wires: [...dg.wires.filter((w) => !(w.to.node === id && w.to.pin === pin)), { from: { node: pending }, to: { node: id, pin } }],
    });
    setPending(null);
  };

  const posOf = (id: string): DNode | undefined => dg.nodes.find((n) => n.id === id);
  const outPt = (n: DNode): { x: number; y: number } =>
    ({ x: n.x + (n.type === 'IN' ? 22 : 46 + (n.type !== 'OUT' && isInverting(n.type as GateType) ? 7 : 0)), y: n.y + NODE_H / 2 });
  const inPt = (n: DNode, pin: number): { x: number; y: number } => {
    const k = ARITY[n.type] ?? 1;
    return { x: n.x - 10, y: n.y + (NODE_H * (pin + 1)) / (k + 1) };
  };

  return (
    <div>
      <div className="palette">
        <button className="pal" onClick={() => add('IN')}>+ input</button>
        {(['AND', 'OR', 'NOT', 'XOR', 'NAND', 'NOR', 'XNOR'] as DNode['type'][]).map((g) => (
          <button key={g} className="pal" onClick={() => add(g)}>+ {g.toLowerCase()}</button>
        ))}
        <button className="pal" onClick={() => add('OUT')}>+ output</button>
        <button className="pal" onClick={() => { setDg({ nodes: [], wires: [] }); setSel(null); setPending(null); }}>clear</button>
        {sel && <button className="pal" onClick={() => { removeNode(sel); setSel(null); }}>delete selected</button>}
      </div>
      <svg ref={svgRef} className="canvas" width="100%" height="440" viewBox="0 0 700 440"
        onPointerMove={onMove} onPointerUp={onUp} onPointerLeave={onUp}>
        <defs>
          <pattern id="dg-dots" width="14" height="14" patternUnits="userSpaceOnUse">
            <circle cx="1" cy="1" r="1" fill={t.grid} />
          </pattern>
        </defs>
        <rect width="700" height="440" fill="url(#dg-dots)" />
        {dg.wires.map((w, i) => {
          const a = posOf(w.from.node), b = posOf(w.to.node);
          if (!a || !b) return null;
          const p = outPt(a), q = inPt(b, w.to.pin);
          const mid = (p.x + q.x) / 2;
          return (
            <path key={i} d={`M ${p.x} ${p.y} H ${mid} V ${q.y} H ${q.x}`} fill="none"
              stroke={t.dim} strokeWidth="1.6" style={{ cursor: 'pointer' }}
              onClick={() => setDg({ ...dg, wires: dg.wires.filter((_, j) => j !== i) })}>
              <title>Click to remove this wire</title>
            </path>
          );
        })}
        {dg.nodes.map((n) => {
          const k = ARITY[n.type] ?? 0;
          const isPending = pending === n.id;
          return (
            <g key={n.id}>
              <g onPointerDown={(e) => onDown(e, n.id)} style={{ cursor: 'grab' }}>
                {n.type === 'IN' ? (
                  <>
                    <rect x={n.x} y={n.y + 6} width="22" height="22" rx="3" fill={t.panel}
                      stroke={sel === n.id ? t.amber : t.ink} strokeWidth="1.6" />
                    <text x={n.x + 11} y={n.y + 22} textAnchor="middle" fontSize="12" fill={t.amber}
                      fontFamily="ui-monospace,monospace" fontWeight="600">{n.name}</text>
                  </>
                ) : n.type === 'OUT' ? (
                  <>
                    <circle cx={n.x + 11} cy={n.y + 17} r="11" fill={t.panel}
                      stroke={sel === n.id ? t.amber : t.ink} strokeWidth="1.6" />
                    <text x={n.x + 11} y={n.y + 21} textAnchor="middle" fontSize="11" fill={t.amber}
                      fontFamily="ui-monospace,monospace" fontWeight="600">F</text>
                  </>
                ) : (
                  <GateSymbol type={n.type as GateType} x={n.x} y={n.y} stroke={sel === n.id ? t.amber : t.ink} fill={t.panel} />
                )}
              </g>
              {Array.from({ length: k }, (_, p) => {
                const q = inPt(n, p);
                return (
                  <g key={p}>
                    <line x1={q.x} y1={q.y} x2={n.x + 8} y2={q.y} stroke={t.dim} strokeWidth="1.4" />
                    <circle cx={q.x} cy={q.y} r="5" fill={t.inset} stroke={pending ? t.amber : t.faint}
                      strokeWidth="1.4" style={{ cursor: 'crosshair' }} onClick={() => clickIn(n.id, p)}>
                      <title>Input pin {p + 1}</title>
                    </circle>
                  </g>
                );
              })}
              {n.type !== 'OUT' && (() => {
                const p = outPt(n);
                return (
                  <circle cx={p.x + 6} cy={p.y} r="5" fill={isPending ? t.amber : t.inset}
                    stroke={isPending ? t.amber : t.faint} strokeWidth="1.4"
                    style={{ cursor: 'crosshair' }} onClick={() => clickOut(n.id)}>
                    <title>Output pin — click, then click an input pin</title>
                  </circle>
                );
              })()}
            </g>
          );
        })}
      </svg>
      <p className="hint">
        Click an output pin, then an input pin, to wire them. Click a wire to remove it. Drag gates to move.
        Fan-out is fine; a second wire onto the same input pin replaces the first.
      </p>
      {trace.errors.map((e, i) => <p key={i} className="diag-msg e"><span>✕</span><span>{e}</span></p>)}
      {trace.warnings.map((w, i) => <p key={i} className="diag-msg w"><span>!</span><span>{w}</span></p>)}
    </div>
  );
}
