import { type GateType } from '../engine/netlist';
import { isInverting } from '../engine/layout';

export interface GateSymbolProps {
  type: GateType;
  x: number;
  y: number;
  w?: number;
  h?: number;
  stroke: string;
  fill: string;
  label?: string;
}


const bodyEndX = (type: GateType): number => (type === 'NOT' ? 34 : 46);

export function gatePaths(type: GateType, w = 46, h = 34): string[] {
  const r = h / 2;
  switch (type) {
    case 'AND': case 'NAND':
      return [`M 0 0 L ${w - r} 0 A ${r} ${r} 0 0 1 ${w - r} ${h} L 0 ${h} Z`];
    case 'OR': case 'NOR':
      return [`M 0 0 Q ${w * 0.26} ${r} 0 ${h} L ${w * 0.34} ${h} Q ${w * 0.86} ${h - 3} ${w} ${r} Q ${w * 0.86} 3 ${w * 0.34} 0 Z`];
    case 'XOR': case 'XNOR':
      return [`M 5 0 Q ${w * 0.26 + 5} ${r} 5 ${h} L ${w * 0.34} ${h} Q ${w * 0.86} ${h - 3} ${w} ${r} Q ${w * 0.86} 3 ${w * 0.34} 0 Z`,
        `M -3 0 Q ${w * 0.26 - 3} ${r} -3 ${h}`];
    case 'NOT': case 'BUF':
      return [`M 0 0 L 34 ${r} L 0 ${h} Z`];
    default:
      return [`M 0 0 L ${w} 0 L ${w} ${h} L 0 ${h} Z`];
  }
}

/** IEEE distinctive-shape symbol: curved OR/XOR back, output bubble, XOR's extra arc. */
export function GateSymbol({ type, x, y, w = 46, h = 34, stroke, fill, label }: GateSymbolProps) {
  const paths = gatePaths(type, w, h);
  const inv = isInverting(type);
  const bx = bodyEndX(type);
  return (
    <g transform={`translate(${x},${y})`}>
      <path d={paths[0]} fill={fill} stroke={stroke} strokeWidth="1.6" strokeLinejoin="round" />
      {paths[1] && <path d={paths[1]} fill="none" stroke={stroke} strokeWidth="1.6" />}
      {inv && <circle cx={bx + 4} cy={h / 2} r="3.6" fill={fill} stroke={stroke} strokeWidth="1.5" />}
      <line x1={inv ? bx + 7.6 : bx} y1={h / 2} x2={w + (inv ? 7 : 0)} y2={h / 2} stroke={stroke} strokeWidth="1.6" />
      {label && <text x={w / 2 - 4} y={h / 2 + 4} textAnchor="middle" fontSize="9" fill={stroke} fontFamily="ui-monospace,monospace" opacity="0.55">{label}</text>}
    </g>
  );
}
