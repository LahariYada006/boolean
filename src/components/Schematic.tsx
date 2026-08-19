import { type RefObject } from 'react';
import { type Netlist } from '../engine/netlist';
import { type Layout, layout } from '../engine/layout';
import { type Theme } from '../theme';
import { GateSymbol } from './GateSymbol';

export interface SchematicProps {
  net: Netlist;
  t: Theme;
  svgRef?: RefObject<SVGSVGElement> | null;
}


export function Schematic({ net, t, svgRef }: SchematicProps) {
  let lay: Layout;
  try { lay = layout(net); } catch (e) { return <p className="mono" style={{ color: t.red }}>{(e as Error).message}</p>; }
  const leadIn = 10;
  // a junction dot belongs only where a source actually fans out
  const fanout = new Map<string, number>();
  for (const w of lay.wires) {
    const k = w.from.x + ':' + w.from.y;
    fanout.set(k, (fanout.get(k) ?? 0) + 1);
  }
  return (
    <svg ref={svgRef} width={lay.width} height={lay.height} viewBox={`0 0 ${lay.width} ${lay.height}`}
      xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Logic schematic of the minimised function">
      <defs>
        <pattern id="dots" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="0.9" fill={t.grid} />
        </pattern>
      </defs>
      <rect width={lay.width} height={lay.height} fill="url(#dots)" />
      {lay.wires.map((w) => (
        <path key={w.key} d={w.path} fill="none" stroke={t.dim} strokeWidth="1.4" strokeLinejoin="round" />
      ))}
      {lay.wires.map((w) => (
        (fanout.get(w.from.x + ':' + w.from.y) ?? 0) > 1
          ? <circle key={w.key + 'j'} cx={w.from.x} cy={w.from.y} r="2.4" fill={t.dim} /> : null
      ))}
      {lay.inputs.map((i) => (
        <g key={i.name}>
          <text x={i.x} y={i.y + 4} fontSize="13" fill={t.amber} fontFamily="ui-monospace,monospace" fontWeight="600">{i.name}</text>
          <line x1={i.x + 14} y1={i.y} x2={i.pinX} y2={i.y} stroke={t.dim} strokeWidth="1.4" />
        </g>
      ))}
      {lay.nodes.map((n) => (
        <g key={n.id}>
          {n.inPins.map((p, i) => (
            <line key={i} x1={p.x} y1={p.y} x2={n.x + leadIn} y2={p.y} stroke={t.dim} strokeWidth="1.4" />
          ))}
          <GateSymbol type={n.type} x={n.x} y={n.y} stroke={t.ink} fill={t.panel} />
        </g>
      ))}
      <text x={lay.output.x} y={lay.output.y + 4} fontSize="13" fill={t.amber} fontFamily="ui-monospace,monospace" fontWeight="600">{lay.output.name}</text>
    </svg>
  );
}
