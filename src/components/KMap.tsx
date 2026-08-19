import { type KeyboardEvent, useRef } from 'react';
import { type KMapGroup, type KMapShape, kmapCellsOf, kmapMinterm } from '../engine/kmap';
import { type Implicant, covers, coverToSOP } from '../engine/quineMcCluskey';
import { type TruthTable } from '../engine/truthTable';
import { render } from '../engine/ast';
import { type Theme, GROUP_COLORS } from '../theme';

export interface Rect { r0: number; r1: number; c0: number; c1: number }
export interface GroupRects { sheets: number[]; rects: Rect[] }

export interface KMapProps {
  shape: KMapShape;
  tt: TruthTable;
  groups: KMapGroup[];
  lit: number | null;
  setLit: (i: number | null) => void;
  editable: boolean;
  onToggle: (minterm: number) => void;
  t: Theme;
}


const runsOf = (sorted: number[]): [number, number][] => {
  const out: [number, number][] = [];
  for (const v of sorted) {
    const last = out[out.length - 1];
    if (last && v === last[1] + 1) last[1] = v; else out.push([v, v]);
  }
  return out;
};

/** An implicant's cells are rowSet x colSet, so its rectangles are rowRuns x colRuns.
    A wraparound group therefore falls out as 2 (or 4) separate rectangles automatically. */
export function groupRects(shape: KMapShape, imp: Implicant): GroupRects {
  const cells = kmapCellsOf(shape, imp);
  if (!cells.length) return { sheets: [], rects: [] };
  const sheets = [...new Set(cells.map((c) => c.sheet))].sort((a, b) => a - b);
  const first = cells.filter((c) => c.sheet === sheets[0]);
  const rows = runsOf([...new Set(first.map((c) => c.row))].sort((a, b) => a - b));
  const cols = runsOf([...new Set(first.map((c) => c.col))].sort((a, b) => a - b));
  const rects: Rect[] = [];
  for (const [r0, r1] of rows) for (const [c0, c1] of cols) rects.push({ r0, r1, c0, c1 });
  return { sheets, rects };
}

const bits2 = (code: number, n: number): string => code.toString(2).padStart(n, '0');
const CS = 52;

export function KMap({ shape, tt, groups, lit, setLit, editable, onToggle, t }: KMapProps) {
  const gridRef = useRef<HTMLDivElement>(null);
  const nR = shape.rowCodes.length, nC = shape.colCodes.length;

  const onKey = (e: KeyboardEvent<HTMLDivElement>): void => {
    const el = document.activeElement as HTMLElement | null;
    const idx = el?.dataset?.['kidx'];
    if (idx === undefined) return;
    const map: Record<string, number> = { ArrowRight: 1, ArrowLeft: -1, ArrowDown: nC, ArrowUp: -nC };
    const step = map[e.key];
    if (step === undefined) return;
    e.preventDefault();
    const per = nR * nC;
    const parts = idx.split('-').map(Number);
    const s = parts[0]!, i = parts[1]!;
    let next = i + step;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const row = Math.floor(i / nC);
      next = row * nC + ((i % nC) + step + nC) % nC;
    } else next = (next + per) % per;
    gridRef.current?.querySelector<HTMLElement>(`[data-kidx="${s}-${next}"]`)?.focus();
  };

  return (
    <div ref={gridRef} onKeyDown={onKey}>
      {shape.sheetCodes.map((sheetCode, s) => (
        <div className="sheet" key={s}>
          {shape.sheetVars.length > 0 && (
            <div className="sheet-lab">
              {shape.sheetVars.join('')} = {bits2(sheetCode, shape.sheetVars.length)}
            </div>
          )}
          <div className="kwrap">
            <div className="kcorner">
              <span>{shape.rowVars.join('')} \ {shape.colVars.join('')}</span>
            </div>
            <div className="kgrid-out">
              <div className="khead" style={{ marginLeft: 0 }}>
                {shape.colCodes.map((c, i) => <div key={i}>{bits2(c, shape.colBits)}</div>)}
              </div>
              <div className="kbody">
                <div className="kcells" style={{ gridTemplateColumns: `repeat(${nC}, ${CS}px)` }}>
                  {shape.rowCodes.map((_rc, r) => shape.colCodes.map((_cc, c) => {
                    const m = kmapMinterm(shape, s, r, c);
                    const v = tt.rows[m];
                    const inLit = lit !== null && groups[lit] && covers(groups[lit].implicant, m);
                    return (
                      <button key={`${r}-${c}`} data-kidx={`${s}-${r * nC + c}`}
                        className={'kcell ' + (v === 1 ? 'one' : v === 'X' ? 'dc' : '')}
                        style={inLit ? { background: t.panel2, boxShadow: `inset 0 0 0 1px ${t.amber}` } : undefined}
                        onClick={() => editable && onToggle(m)}
                        aria-label={`minterm ${m}, value ${v}`}
                        title={editable ? `minterm ${m} — click to cycle 0 / 1 / X` : `minterm ${m}`}>
                        <span className="m">{m}</span>{v}
                      </button>
                    );
                  }))}
                  <svg className="kov" width={nC * CS} height={nR * CS}>
                    {groups.map((g, gi) => {
                      const { sheets, rects } = groupRects(shape, g.implicant);
                      if (!sheets.includes(s)) return null;
                      const pad = 4 + (gi % 4) * 3.5;
                      const on = lit === gi;
                      return rects.map((rc, ri) => (
                        <rect key={gi + '-' + ri}
                          x={rc.c0 * CS + pad} y={rc.r0 * CS + pad}
                          width={(rc.c1 - rc.c0 + 1) * CS - pad * 2}
                          height={(rc.r1 - rc.r0 + 1) * CS - pad * 2}
                          rx="8" fill="none"
                          stroke={GROUP_COLORS[g.colorIndex % GROUP_COLORS.length]}
                          strokeWidth={on ? 3 : 1.8}
                          opacity={lit === null || on ? 1 : 0.32} />
                      ));
                    })}
                  </svg>
                </div>
                <div className="kside">
                  {shape.rowCodes.map((rc, i) => <div key={i}>{bits2(rc, shape.rowBits)}</div>)}
                </div>
              </div>
            </div>
          </div>
        </div>
      ))}
      {shape.sheetVars.length > 0 && (
        <p className="hint" style={{ marginTop: 0 }}>
          {shape.sheetCodes.length} sheets, one per value of {shape.sheetVars.join('')}. A group can span
          sheets — it then appears outlined on each sheet it covers, in the same colour.
        </p>
      )}
      <div className="legend">
        {groups.length === 0 && <span className="hint" style={{ margin: 0 }}>No groups — the function is constant.</span>}
        {groups.map((g, gi) => (
          <button key={gi} className={'leg ' + (lit === gi ? 'lit' : '')}
            onMouseEnter={() => setLit(gi)} onMouseLeave={() => setLit(null)}
            onFocus={() => setLit(gi)} onBlur={() => setLit(null)}>
            <span className="swatch" style={{ background: GROUP_COLORS[g.colorIndex % GROUP_COLORS.length] }} />
            <span>{render(coverToSOP([g.implicant], tt.vars))}</span>
            {g.implicant.isEssential && <span style={{ color: t.faint, fontSize: 10 }}>essential</span>}
            <span className="mm">m{g.implicant.minterms.join(', ')}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
