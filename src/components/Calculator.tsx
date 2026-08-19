import { useMemo, useState } from 'react';
import {
  type Bit, type Bits, type ComputeOp,
  COMPUTE_OPS, addBits, subBits, mulBits, compareBits, muxSelect, demuxRoute,
  bitsToString, toBits, toInt, atColumn,
} from '../engine/compute';
import {
  comparatorCircuit, demuxCircuit, fullAdderCircuit, fullSubtractorCircuit,
  muxCircuit, rippleCascade,
} from '../engine/circuits';
import { CascadeDiagram, LiveSchematic } from './LiveSchematic';
import { type Theme } from '../theme';

export interface CalculatorProps { t: Theme }

/** A row of clickable bits, MSB on the left, with its decimal value alongside. */
function BitField({ label, bits, onChange, hint }: {
  label: string;
  bits: Bits;
  onChange: (b: Bits) => void;
  hint?: string;
}) {
  const flip = (i: number): void => {
    const next = [...bits];
    next[i] = (bits[i] ? 0 : 1) as Bit;
    onChange(next as Bits);
  };
  return (
    <div className="bitrow">
      <span className="bitlabel mono">{label}</span>
      <div className="bits">
        {bits.map((b, i) => (
          <button key={i} className={'bit' + (b ? ' on' : '')} onClick={() => flip(i)}
            aria-label={`${label} bit ${bits.length - 1 - i}, currently ${b}`}>
            {b}
          </button>
        ))}
      </div>
      <span className="bitval mono">= {toInt(bits)}</span>
      {hint && <span className="bithint">{hint}</span>}
    </div>
  );
}

function Steps({ steps }: { steps: { title: string; detail: string; figure?: string }[] }) {
  return (
    <ol className="calc-steps">
      {steps.map((s, i) => (
        <li key={i}>
          <strong>{s.title}</strong>
          <p>{s.detail}</p>
          {s.figure && <pre className="figure">{s.figure}</pre>}
        </li>
      ))}
    </ol>
  );
}

/** The column-by-column table shared by the adder and the subtractor. */
function ColumnTable({ columns, carryWord, outWord }: {
  columns: { index: number; a: Bit; b: Bit; carryIn: Bit; out: Bit; carryOut: Bit; note: string }[];
  carryWord: string;
  outWord: string;
}) {
  return (
    <table className="calc-cols">
      <thead>
        <tr>
          <th>Col</th><th>A</th><th>B</th><th>{carryWord} in</th>
          <th>{outWord}</th><th>{carryWord} out</th><th>Working</th>
        </tr>
      </thead>
      <tbody>
        {[...columns].reverse().map((c) => (
          <tr key={c.index}>
            <td className="dim">{c.index}</td>
            <td>{c.a}</td>
            <td>{c.b}</td>
            <td className={c.carryIn ? 'hot' : ''}>{c.carryIn}</td>
            <td className="out">{c.out}</td>
            <td className={c.carryOut ? 'hot' : ''}>{c.carryOut}</td>
            <td className="note">{c.note}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export function Calculator({ t }: CalculatorProps) {
  const [op, setOp] = useState<ComputeOp>('add');
  const [width, setWidth] = useState(4);
  const [a, setA] = useState<Bits>(() => toBits(0b1011, 4));
  const [b, setB] = useState<Bits>(() => toBits(0b0110, 4));
  const [carryIn, setCarryIn] = useState<Bit>(0);
  const [selWidth, setSelWidth] = useState(2);
  const [sel, setSel] = useState<Bits>(() => toBits(2, 2));
  const [data, setData] = useState<Bits>(() => [1, 0, 1, 0] as Bits);
  const [dataBit, setDataBit] = useState<Bit>(1);

  const setW = (w: number): void => {
    setWidth(w);
    setA((prev) => toBits(toInt(prev), w));
    setB((prev) => toBits(toInt(prev), w));
  };
  const setSW = (w: number): void => {
    setSelWidth(w);
    setSel((prev) => toBits(toInt(prev) % (1 << w), w));
    setData((prev) => Array.from({ length: 1 << w }, (_, i) => prev[i] ?? 0) as Bits);
  };

  const result = useMemo(() => {
    switch (op) {
      case 'add': return addBits(a, b, carryIn);
      case 'sub': return subBits(a, b);
      case 'mul': return mulBits(a, b);
      case 'cmp': return compareBits(a, b);
      case 'mux': return muxSelect(sel, data);
      case 'demux': return demuxRoute(sel, dataBit);
      default: { const _n: never = op; throw new Error(String(_n)); }
    }
  }, [op, a, b, carryIn, sel, data, dataBit]);

  const arithmetic = op === 'add' || op === 'sub' || op === 'mul' || op === 'cmp';

  /** Which column's gate-level circuit to show, for the multi-bit operations. */
  const [focusCol, setFocusCol] = useState(0);
  const col = Math.min(focusCol, width - 1);

  const circuit = useMemo(() => {
    if (op === 'add') {
      const c = rippleCascade('add', a, b, carryIn).stages[col]!;
      return fullAdderCircuit(c.a, c.b, c.carryIn);
    }
    if (op === 'sub') {
      const c = rippleCascade('sub', a, b, 0).stages[col]!;
      return fullSubtractorCircuit(c.a, c.b, c.carryIn);
    }
    if (op === 'cmp') return comparatorCircuit(atColumn(a, col), atColumn(b, col));
    if (op === 'mux') return muxCircuit(sel, data);
    if (op === 'demux') return demuxCircuit(sel, dataBit);
    return null;
  }, [op, a, b, carryIn, col, sel, data, dataBit]);

  const cascade = useMemo(
    () => (op === 'add' ? rippleCascade('add', a, b, carryIn)
      : op === 'sub' ? rippleCascade('sub', a, b, 0) : null),
    [op, a, b, carryIn]);

  return (
    <div>
      <div className="calc-ops">
        {COMPUTE_OPS.map(({ op: o, label, blurb }) => (
          <button key={o} className="calc-op" aria-pressed={op === o}
            onClick={() => setOp(o)} title={blurb}>{label}</button>
        ))}
      </div>

      <div className="calc-inputs">
        {arithmetic ? (
          <>
            <div className="row-tools">
              <span className="eyebrow">Width</span>
              <div className="step">
                <button onClick={() => width > 1 && setW(width - 1)} aria-label="Fewer bits">−</button>
                <span>{width}</span>
                <button onClick={() => width < 8 && setW(width + 1)} aria-label="More bits">+</button>
              </div>
              <button className="chip" onClick={() => {
                setA(toBits(Math.floor(Math.random() * (1 << width)), width));
                setB(toBits(Math.floor(Math.random() * (1 << width)), width));
              }}>Randomize</button>
            </div>
            <BitField label="A" bits={a} onChange={setA} />
            <BitField label="B" bits={b} onChange={setB} />
            {op === 'add' && (
              <div className="bitrow">
                <span className="bitlabel mono">Cin</span>
                <div className="bits">
                  <button className={'bit' + (carryIn ? ' on' : '')}
                    onClick={() => setCarryIn((carryIn ? 0 : 1) as Bit)}
                    aria-label={`carry in, currently ${carryIn}`}>{carryIn}</button>
                </div>
                <span className="bithint">carry into the least significant column</span>
              </div>
            )}
          </>
        ) : (
          <>
            <div className="row-tools">
              <span className="eyebrow">Select lines</span>
              <div className="step">
                <button onClick={() => selWidth > 1 && setSW(selWidth - 1)} aria-label="Fewer select lines">−</button>
                <span>{selWidth}</span>
                <button onClick={() => selWidth < 3 && setSW(selWidth + 1)} aria-label="More select lines">+</button>
              </div>
              <span className="bithint">
                {op === 'mux' ? `${1 << selWidth}-to-1 multiplexer` : `1-to-${1 << selWidth} demultiplexer`}
              </span>
            </div>
            <BitField label="S" bits={sel} onChange={setSel} hint={`selects ${op === 'mux' ? 'I' : 'Y'}${toInt(sel)}`} />
            {op === 'mux' ? (
              <BitField label="I" bits={[...data].reverse() as Bits}
                onChange={(v) => setData([...v].reverse() as Bits)}
                hint={`I${data.length - 1} on the left down to I0 on the right`} />
            ) : (
              <div className="bitrow">
                <span className="bitlabel mono">D</span>
                <div className="bits">
                  <button className={'bit' + (dataBit ? ' on' : '')}
                    onClick={() => setDataBit((dataBit ? 0 : 1) as Bit)}
                    aria-label={`data input, currently ${dataBit}`}>{dataBit}</button>
                </div>
                <span className="bithint">the value to route</span>
              </div>
            )}
          </>
        )}
      </div>

      <div className="calc-answer">
        <span className="eyebrow">Result</span>
        {result.kind === 'add' && (
          <p className="answer mono">
            {bitsToString(result.a)} + {bitsToString(result.b)}
            {result.carryIn ? ' + 1' : ''} = <b>{bitsToString(result.sum)}</b>
            <span className="answer-dec">
              {result.check.a} + {result.check.b}{result.carryIn ? ' + 1' : ''} = {result.check.result}
            </span>
            <span className={'answer-flag' + (result.carryOut ? ' hot' : '')}>
              carry out {result.carryOut}
              {result.overflow ? ` — overflows ${result.width} bits, full result ${bitsToString(result.full)}` : ''}
            </span>
          </p>
        )}
        {result.kind === 'sub' && (
          <p className="answer mono">
            {bitsToString(result.a)} − {bitsToString(result.b)} = <b>{bitsToString(result.difference)}</b>
            <span className="answer-dec">
              {result.check.a} − {result.check.b} = {result.check.result}
            </span>
            <span className={'answer-flag' + (result.borrowOut ? ' hot' : '')}>
              borrow out {result.borrowOut}
              {result.negative ? ' — A < B, so the result is negative and the bits are its two’s complement' : ''}
            </span>
          </p>
        )}
        {result.kind === 'mul' && (
          <p className="answer mono">
            {bitsToString(result.a)} × {bitsToString(result.b)} = <b>{bitsToString(result.product)}</b>
            <span className="answer-dec">
              {result.check.a} × {result.check.b} = {result.check.result}
            </span>
            <span className="answer-flag">{result.width * 2} bits wide</span>
          </p>
        )}
        {result.kind === 'cmp' && (
          <p className="answer mono">
            {bitsToString(result.a)} <b>{result.check.relation}</b> {bitsToString(result.b)}
            <span className="answer-dec">
              {result.check.a} {result.check.relation} {result.check.b}
            </span>
            <span className="answer-flag">
              A&gt;B = {result.greater} · A=B = {result.equal} · A&lt;B = {result.less}
            </span>
          </p>
        )}
        {result.kind === 'mux' && (
          <p className="answer mono">
            S = {bitsToString(result.select)} selects I{result.selectValue}, so Y = <b>{result.output}</b>
            <span className="answer-dec">every other data input is ignored</span>
          </p>
        )}
        {result.kind === 'demux' && (
          <p className="answer mono">
            S = {bitsToString(result.select)} selects Y{result.selectValue}, which becomes <b>{result.data}</b>
            <span className="answer-dec">
              outputs Y{result.outputs.length - 1}…Y0 = {[...result.outputs].reverse().join('')}
            </span>
          </p>
        )}
      </div>

      {result.kind === 'add' && (
        <div className="substep">
          <h4>Column by column, carrying leftward</h4>
          <ColumnTable columns={result.columns} carryWord="Carry" outWord="Sum" />
        </div>
      )}

      {result.kind === 'sub' && (
        <>
          <div className="substep">
            <h4>Column by column, borrowing leftward</h4>
            <ColumnTable columns={result.columns} carryWord="Borrow" outWord="Diff" />
          </div>
          <div className="substep">
            <h4>The same subtraction as an addition</h4>
            <p className="calc-note">{result.viaComplement.note}</p>
          </div>
        </>
      )}

      {result.kind === 'cmp' && (
        <div className="substep">
          <h4>Most significant bit first — the first difference decides</h4>
          <table className="calc-cols">
            <thead><tr><th>Bit</th><th>A</th><th>B</th><th>Verdict</th><th>Working</th></tr></thead>
            <tbody>
              {result.columns.map((c) => (
                <tr key={c.index} className={c.decisive ? 'total' : ''}>
                  <td className="dim">{c.index}</td>
                  <td>{c.a}</td>
                  <td>{c.b}</td>
                  <td className={c.decisive ? 'hot' : 'dim'}>
                    {c.verdict === 'tie' ? '=' : c.verdict === 'greater' ? 'A > B' : 'A < B'}
                  </td>
                  <td className="note">{c.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {result.kind === 'mul' && (
        <div className="substep">
          <h4>Partial products</h4>
          <table className="calc-cols">
            <thead><tr><th>Bit</th><th>B<sub>j</sub></th><th>Row</th><th>Working</th></tr></thead>
            <tbody>
              {[...result.partials].reverse().map((p) => (
                <tr key={p.index}>
                  <td className="dim">{p.index}</td>
                  <td className={p.multiplierBit ? 'hot' : ''}>{p.multiplierBit}</td>
                  <td className="out">{bitsToString(p.row)}</td>
                  <td className="note">{p.note}</td>
                </tr>
              ))}
              <tr className="total">
                <td colSpan={2}>Sum</td>
                <td className="out">{bitsToString(result.product)}</td>
                <td className="note">= {result.check.result}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}

      {(result.kind === 'mux' || result.kind === 'demux') && (
        <div className="substep">
          <h4>{result.kind === 'mux' ? 'Which input is passed' : 'Where the data goes'}</h4>
          <table className="calc-cols">
            <thead>
              <tr><th>{result.kind === 'mux' ? 'Input' : 'Output'}</th><th>Value</th><th>Working</th></tr>
            </thead>
            <tbody>
              {[...result.rows].reverse().map((r) => (
                <tr key={r.index} className={r.selected ? 'total' : ''}>
                  <td className={r.selected ? 'hot' : 'dim'}>
                    {result.kind === 'mux' ? 'I' : 'Y'}{r.index}
                  </td>
                  <td className="out">{r.value}</td>
                  <td className="note">{r.note}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {cascade && (
        <div className="substep">
          <h4>The circuit, stage by stage</h4>
          <div className="svg-scroll"><CascadeDiagram cascade={cascade} t={t} /></div>
          <p className="calc-note" style={{ marginTop: 8 }}>{cascade.caption}</p>
        </div>
      )}

      {circuit && (
        <div className="substep">
          <div className="calc-focus">
            <h4 style={{ margin: 0 }}>
              {op === 'mux' || op === 'demux' ? 'The gate-level circuit' : 'Inside one stage'}
            </h4>
            {(op === 'add' || op === 'sub' || op === 'cmp') && width > 1 && (
              <div className="step">
                <button onClick={() => setFocusCol(Math.max(0, col - 1))} aria-label="Lower column">−</button>
                <span>bit {col}</span>
                <button onClick={() => setFocusCol(Math.min(width - 1, col + 1))} aria-label="Higher column">+</button>
              </div>
            )}
          </div>
          <div className="svg-scroll"><LiveSchematic circuit={circuit} t={t} /></div>
          <p className="calc-note" style={{ marginTop: 8 }}>{circuit.caption}</p>
          <p className="hint" style={{ marginTop: 4 }}>
            Wires carrying 1 are highlighted, and every gate output is labelled with its value —
            so the active path from input to output can be followed directly.
          </p>
        </div>
      )}

      <div className="substep">
        <h4>Full working</h4>
        <Steps steps={result.steps} />
      </div>

      <p className="hint" style={{ color: t.faint }}>
        Click any bit to flip it — everything recomputes. The traces here are checked against
        ordinary integer arithmetic in the test suite, exhaustively for every 4-bit pair.
      </p>
    </div>
  );
}
