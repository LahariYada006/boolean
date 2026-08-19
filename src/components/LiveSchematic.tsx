import { type LiveCircuit, type Cascade } from '../engine/circuits';
import { layout } from '../engine/layout';
import { type Theme } from '../theme';
import { GateSymbol } from './GateSymbol';

/**
 * A schematic with the actual signal values drawn on it. Wires carrying 1 are
 * highlighted and labelled; wires carrying 0 stay dim. For a specific set of
 * inputs that is far more informative than the bare shape — you can follow the
 * live path from input to output with a finger.
 */
export function LiveSchematic({ circuit, t }: { circuit: LiveCircuit; t: Theme }) {
  let lay;
  try { lay = layout(circuit.net); }
  catch (e) { return <p className="mono" style={{ color: t.red }}>{(e as Error).message}</p>; }

  const nodeValue = (id: string): 0 | 1 => circuit.values.get(id) ?? 0;
  const hot = (v: number): string => (v ? t.amber : t.faint);

  // value carried by each wire, taken from its source
  const wireValue = (key: string): 0 | 1 => {
    const src = key.split('->')[0]!;
    if (src.startsWith('in-')) return (circuit.env[src.slice(3)] ?? 0) as 0 | 1;
    if (src.startsWith('out-')) return 0;
    return nodeValue(src);
  };

  const outByName = new Map(lay.outputs.map((o) => [o.name, o] as const));

  return (
    <svg width={lay.width} height={lay.height} viewBox={`0 0 ${lay.width} ${lay.height}`}
      xmlns="http://www.w3.org/2000/svg" role="img"
      aria-label={`Circuit with live values: ${circuit.caption}`}>
      <defs>
        <pattern id="live-dots" width="12" height="12" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r="0.9" fill={t.grid} />
        </pattern>
      </defs>
      <rect width={lay.width} height={lay.height} fill="url(#live-dots)" />

      {lay.wires.map((w) => {
        const v = w.key.startsWith('out-')
          ? (() => {
              const o = circuit.net.outputs.find((x) => 'out-' + x.name === w.key);
              if (!o) return 0;
              return o.ref.k === 'node' ? nodeValue(o.ref.id)
                : o.ref.k === 'in' ? ((circuit.env[o.ref.name] ?? 0) as 0 | 1) : o.ref.value;
            })()
          : wireValue(w.key);
        return (
          <path key={w.key} d={w.path} fill="none"
            stroke={v ? t.amber : t.dim} strokeWidth={v ? 2.1 : 1.3}
            opacity={v ? 1 : 0.5} strokeLinejoin="round" />
        );
      })}

      {lay.inputs.map((i) => {
        const v = (circuit.env[i.name] ?? 0) as 0 | 1;
        return (
          <g key={i.name}>
            <text x={i.x} y={i.y + 4} fontSize="12" fill={hot(v)}
              fontFamily="ui-monospace,monospace" fontWeight="600">{i.name}</text>
            <text x={i.x + 30} y={i.y + 4} fontSize="13" fill={v ? t.amber : t.faint}
              fontFamily="ui-monospace,monospace" fontWeight="700">{v}</text>
            <line x1={i.x + 40} y1={i.y} x2={i.pinX} y2={i.y}
              stroke={v ? t.amber : t.dim} strokeWidth={v ? 2.1 : 1.3} opacity={v ? 1 : 0.5} />
          </g>
        );
      })}

      {lay.nodes.map((n) => {
        const v = nodeValue(n.id);
        return (
          <g key={n.id}>
            {n.inPins.map((p, i) => (
              <line key={i} x1={p.x} y1={p.y} x2={n.x + 10} y2={p.y}
                stroke={t.dim} strokeWidth="1.3" opacity="0.5" />
            ))}
            <GateSymbol type={n.type} x={n.x} y={n.y}
              stroke={v ? t.amber : t.ink} fill={t.panel} />
            <text x={n.x + n.w + 14} y={n.y - 3} fontSize="11"
              fill={v ? t.amber : t.faint} fontFamily="ui-monospace,monospace"
              fontWeight="700">{v}</text>
          </g>
        );
      })}

      {circuit.net.outputs.map((o) => {
        const pos = outByName.get(o.name);
        if (!pos) return null;
        const v = o.ref.k === 'node' ? nodeValue(o.ref.id)
          : o.ref.k === 'in' ? ((circuit.env[o.ref.name] ?? 0) as 0 | 1) : o.ref.value;
        return (
          <g key={o.name}>
            <text x={pos.x} y={pos.y + 4} fontSize="12" fill={hot(v)}
              fontFamily="ui-monospace,monospace" fontWeight="600">{o.name}</text>
            <text x={pos.x + o.name.length * 7.4 + 8} y={pos.y + 4} fontSize="14"
              fill={v ? t.amber : t.faint} fontFamily="ui-monospace,monospace"
              fontWeight="700">{v}</text>
          </g>
        );
      })}
    </svg>
  );
}

const SW = 74, SH = 54, SGAP = 34;

/**
 * The block-level ripple chain: one box per column, with the actual carry or
 * borrow value on each link between them. This is the picture that shows why
 * the delay grows with the width.
 */
export function CascadeDiagram({ cascade, t }: { cascade: Cascade; t: Theme }) {
  const stages = [...cascade.stages].reverse();     // MSB on the left
  const n = stages.length;
  const width = n * SW + (n - 1) * SGAP + 190;
  const height = SH + 96;
  const top = 46;
  const x0 = 96;
  const boxX = (i: number): number => x0 + i * (SW + SGAP);

  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`}
      xmlns="http://www.w3.org/2000/svg" role="img" aria-label={cascade.caption}>
      {stages.map((s, i) => {
        const x = boxX(i);
        const live = s.carryOut === 1;
        return (
          <g key={s.index}>
            {/* operand inputs entering the top */}
            <text x={x + 20} y={top - 22} fontSize="10" fill={t.faint}
              fontFamily="ui-monospace,monospace">A{s.index}</text>
            <text x={x + 20} y={top - 8} fontSize="13" fill={s.a ? t.amber : t.faint}
              fontFamily="ui-monospace,monospace" fontWeight="700">{s.a}</text>
            <text x={x + 48} y={top - 22} fontSize="10" fill={t.faint}
              fontFamily="ui-monospace,monospace">B{s.index}</text>
            <text x={x + 48} y={top - 8} fontSize="13" fill={s.b ? t.amber : t.faint}
              fontFamily="ui-monospace,monospace" fontWeight="700">{s.b}</text>
            <line x1={x + 24} y1={top - 4} x2={x + 24} y2={top}
              stroke={t.dim} strokeWidth="1.3" />
            <line x1={x + 52} y1={top - 4} x2={x + 52} y2={top}
              stroke={t.dim} strokeWidth="1.3" />

            {/* the stage itself */}
            <rect x={x} y={top} width={SW} height={SH} rx="4"
              fill={t.panel} stroke={t.ink} strokeWidth="1.6" />
            <text x={x + SW / 2} y={top + SH / 2 + 5} textAnchor="middle" fontSize="13"
              fill={t.ink} fontFamily="ui-monospace,monospace" fontWeight="600">{s.label}</text>

            {/* carry or borrow link to the next stage on the left */}
            <line x1={x} y1={top + SH / 2} x2={x - (i === 0 ? SGAP + 8 : SGAP)} y2={top + SH / 2}
              stroke={live ? t.amber : t.dim} strokeWidth={live ? 2.2 : 1.3}
              opacity={live ? 1 : 0.55} />
            <text x={x - SGAP / 2} y={top + SH / 2 - 7} textAnchor="middle" fontSize="12"
              fill={live ? t.amber : t.faint} fontFamily="ui-monospace,monospace"
              fontWeight="700">{s.carryOut}</text>

            {/* result bit leaving the bottom */}
            <line x1={x + SW / 2} y1={top + SH} x2={x + SW / 2} y2={top + SH + 12}
              stroke={s.out ? t.amber : t.dim} strokeWidth={s.out ? 2.1 : 1.3} />
            <text x={x + SW / 2} y={top + SH + 28} textAnchor="middle" fontSize="14"
              fill={s.out ? t.amber : t.faint} fontFamily="ui-monospace,monospace"
              fontWeight="700">{s.out}</text>
            <text x={x + SW / 2} y={top + SH + 41} textAnchor="middle" fontSize="9.5"
              fill={t.faint} fontFamily="ui-monospace,monospace">
              {cascade.outLabel}{s.index}
            </text>
          </g>
        );
      })}

      {/* the value leaving the most significant stage */}
      <text x={10} y={top + SH / 2 - 8} fontSize="10"
        fill={t.faint} fontFamily="ui-monospace,monospace">
        {cascade.carryLabel}out
      </text>
      <text x={10} y={top + SH / 2 + 10} fontSize="15"
        fill={cascade.finalCarry ? t.amber : t.faint}
        fontFamily="ui-monospace,monospace" fontWeight="700">
        {cascade.finalCarry}
      </text>

      {/* and the value entering the least significant one */}
      <line x1={boxX(n - 1) + SW} y1={top + SH / 2} x2={boxX(n - 1) + SW + 26} y2={top + SH / 2}
        stroke={cascade.initialCarry ? t.amber : t.dim}
        strokeWidth={cascade.initialCarry ? 2.2 : 1.3} opacity={cascade.initialCarry ? 1 : 0.55} />
      <text x={boxX(n - 1) + SW + 32} y={top + SH / 2 + 5} fontSize="12"
        fill={cascade.initialCarry ? t.amber : t.faint}
        fontFamily="ui-monospace,monospace" fontWeight="700">
        {cascade.carryLabel}in {cascade.initialCarry}
      </text>
    </svg>
  );
}
