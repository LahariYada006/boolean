import { useEffect, useMemo, useRef, useState } from 'react';
import {
  type Cell, type Expr, type Implicant, type KMapGroup, type Netlist, type Solution,
  type Basis, type FanIn, type TruthTable,
  FAN_INS, buildCircuit, circuitStats, covers, coverToSOP, exprToNetlist, implicantLiterals,
  kmapGroups, kmapShape, layout, literalCount, parse, parseConditions, render,
  simplify, solveFromTable, sortedVars, truthTableOf, looksLikeWordProblem, CONDITIONS_EXAMPLE,
} from './engine';
import { Calculator } from './components/Calculator';
import { type Diagram, DiagramEditor, traceDiagram } from './components/DiagramEditor';
import { KMap } from './components/KMap';
import { Schematic } from './components/Schematic';
import { CSS, THEMES, type ThemeName } from './theme';

type Mode = 'conditions' | 'statement' | 'table' | 'diagram' | 'calc';

const emptyRows = (n: number): Cell[] => Array.from({ length: 1 << n }, () => 0 as Cell);

/** A K-map needs at least two variables, so pad a degenerate function out. */
const padVars = (vars: string[]): string[] => {
  const out = [...vars];
  for (const c of 'ABCDEF') { if (out.length >= 2) break; if (!out.includes(c)) out.push(c); }
  return out;
};

/** `vars: A F H M D` on the first line of a statement fixes the bit order. */
function splitVarLine(text: string): { order: string[] | null; body: string } {
  const m = /^[ \t]*vars?[ \t]*:([^\n]*)\n?/i.exec(text);
  if (!m) return { order: null, body: text };
  const names = m[1]!.split(/[\s,]+/).map((s) => s.trim()).filter(Boolean);
  return { order: names.length ? names : null, body: text.slice(m[0].length) };
}

const BASES: [Basis, string][] = [
  ['mixed', 'AND/OR/NOT'], ['nand', 'NAND only'], ['nor', 'NOR only'],
  ['both', 'NAND + NOR'], ['xor', 'Allow XOR'],
];

export default function App() {
  const [theme, setTheme] = useState<ThemeName>('dark');
  const t = THEMES[theme];
  const [mode, setMode] = useState<Mode>('conditions');

  const [conditions, setConditions] = useState(CONDITIONS_EXAMPLE);
  const [condDebounced, setCondDebounced] = useState(conditions);
  const [text, setText] = useState("A'BD + AC + BC'D");
  const [debounced, setDebounced] = useState(text);
  useEffect(() => { const h = setTimeout(() => setDebounced(text), 200); return () => clearTimeout(h); }, [text]);
  useEffect(() => { const h = setTimeout(() => setCondDebounced(conditions), 200); return () => clearTimeout(h); }, [conditions]);

  const [tblVars, setTblVars] = useState<string[]>(['A', 'B', 'C', 'D']);
  const [tblRows, setTblRows] = useState<Cell[]>(() => emptyRows(4));
  const [dg, setDg] = useState<Diagram>({ nodes: [], wires: [] });
  const [basis, setBasis] = useState<Basis>('mixed');
  const [fanIn, setFanIn] = useState<FanIn>(2);
  const [lit, setLit] = useState<number | null>(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [aiNote, setAiNote] = useState<string | null>(null);
  const [question, setQuestion] = useState<string | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const dgTrace = useMemo(() => traceDiagram(dg.nodes, dg.wires), [dg]);
  // Raw prose is never fed to the expression parser — it gets offered to the
  // translator instead, so a pasted question does not produce a wall of errors.
  const isProse = useMemo(() => looksLikeWordProblem(condDebounced), [condDebounced]);
  const cond = useMemo(
    () => (isProse ? null : parseConditions(condDebounced)),
    [condDebounced, isProse],
  );

  /* ---- every input lowers to the one canonical truth table ---- */
  type Source = { tt: TruthTable | null; error: { message: string; position?: number; length?: number } | null; original: Expr | null };

  const source: Source = useMemo(() => {
    if (mode === 'table') return { tt: { vars: tblVars, rows: tblRows }, error: null, original: null };

    if (mode === 'calc') return { tt: null, error: null, original: null };


    if (mode === 'conditions') {
      if (!cond || cond.errors.length) return { tt: null, error: null, original: null };
      const vars = padVars(cond.vars.map((v) => v.name));
      if (cond.minterms !== null) {
        const rows: Cell[] = Array.from({ length: 1 << vars.length }, (_, m) =>
          cond.minterms!.includes(m) ? 1 : cond.dontCares.includes(m) ? 'X' : 0);
        return { tt: { vars, rows }, error: null, original: null };
      }
      if (!cond.expr) return { tt: null, error: null, original: null };
      return { tt: truthTableOf(cond.expr, vars), error: null, original: cond.expr };
    }

    if (mode === 'diagram') {
      if (!dgTrace.expr) return { tt: null, error: null, original: null };
      const vars = padVars(sortedVars(dgTrace.expr));
      if (vars.length > 6) return { tt: null, error: { message: 'Six variables is the limit.' }, original: null };
      return { tt: truthTableOf(dgTrace.expr, vars), error: null, original: dgTrace.expr };
    }

    const { order, body } = splitVarLine(debounced);
    if (!body.trim()) return { tt: null, error: { message: 'Type a Boolean expression to begin.', position: 0, length: 1 }, original: null };
    try {
      const expr = parse(body);
      const found = sortedVars(expr);
      const vars = padVars(order ? [...order, ...found.filter((v) => !order.includes(v))] : found);
      if (vars.length > 6) return { tt: null, error: { message: `${vars.length} variables — six is the limit.` }, original: null };
      return { tt: truthTableOf(expr, vars), error: null, original: expr };
    } catch (e) {
      const err = e as { message: string; position?: number; length?: number };
      return { tt: null, error: { message: err.message, position: err.position, length: err.length }, original: null };
    }
  }, [mode, debounced, tblVars, tblRows, dgTrace, cond]);

  const [lastGood, setLastGood] = useState<TruthTable | null>(null);
  useEffect(() => { if (source.tt) setLastGood(source.tt); }, [source.tt]);
  const tt = source.tt ?? lastGood;
  const stale = !source.tt;

  const sol: Solution | null = useMemo(() => (tt ? solveFromTable(tt) : null), [tt]);
  const shape = useMemo(() => (tt && tt.vars.length >= 2 ? kmapShape(tt.vars) : null), [tt]);
  const groups: KMapGroup[] = useMemo(() => (shape && sol ? kmapGroups(shape, sol.sopCover) : []), [shape, sol]);

  const nets = useMemo(() => {
    if (!sol) return null;
    const out: Partial<Record<Basis, { net: Netlist; stats: { gates: number; depth: number } }>> = {};
    for (const [b] of BASES) {
      try { const n = buildCircuit(b, sol, fanIn); out[b] = { net: n, stats: circuitStats(n) }; }
      catch { /* a basis that cannot be built is simply omitted */ }
    }
    return out;
  }, [sol, fanIn]);

  /* ------------------------------ actions ------------------------------ */

  const cycle = (m: number): void =>
    setTblRows((r) => r.map((c, i) => (i === m ? (c === 0 ? 1 : c === 1 ? 'X' : 0) : c)));

  const setCount = (n: number): void => {
    setTblVars('ABCDEF'.slice(0, n).split(''));
    setTblRows(emptyRows(n));
  };

  const loadDiagramFromSOP = (): void => {
    if (!sol) return;
    const net = exprToNetlist(simplify(sol.sopExpr), sol.vars);
    const lay = layout(net);
    const nodes: Diagram['nodes'] = lay.inputs.map((i) => ({ id: 'in_' + i.name, type: 'IN', name: i.name, x: i.x, y: i.y - 17 }));
    for (const n of lay.nodes) nodes.push({ id: n.id, type: n.type as Diagram['nodes'][number]['type'], x: Math.min(n.x, 600), y: n.y });
    nodes.push({ id: 'out', type: 'OUT', x: Math.min(lay.output.x, 660), y: lay.output.y - 17 });
    const wires: Diagram['wires'] = [];
    for (const n of net.nodes) n.inputs.forEach((r, i) => {
      if (r.k === 'const') return;
      wires.push({ from: { node: r.k === 'in' ? 'in_' + r.name : r.id }, to: { node: n.id, pin: i } });
    });
    const o = net.outputs[0]!.ref;
    if (o.k !== 'const') wires.push({ from: { node: o.k === 'in' ? 'in_' + o.name : o.id }, to: { node: 'out', pin: 0 } });
    setDg({ nodes, wires });
    setMode('diagram');
  };

  const switchMode = (m: Mode): void => {
    if (m === mode) return;
    if (m === 'table' && tt) { setTblVars([...tt.vars]); setTblRows([...tt.rows]); }
    if (m === 'statement' && sol && tt) {
      let keep = false;
      try {
        const { body } = splitVarLine(text);
        keep = truthTableOf(parse(body), tt.vars).rows.join('') === tt.rows.map((c) => (c === 'X' ? 0 : c)).join('');
      } catch { keep = false; }
      if (!keep) setText(`vars: ${tt.vars.join(' ')}\n${render(sol.sopExpr)}`);
    }
    if (m === 'diagram' && dg.nodes.length === 0 && sol) { loadDiagramFromSOP(); return; }
    setMode(m);
  };

  /** The model only transcribes English into the condition format; the engine
      still does every bit of the logic, and the draft is shown for checking. */
  const translateQuestion = async (): Promise<void> => {
    setAiBusy(true); setAiNote(null);
    const original = conditions;
    try {
      const res = await fetch('/api/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: original }),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { error?: string };
        setAiNote(body.error ?? `The drafting service replied ${res.status}.`);
        return;
      }
      const data = (await res.json()) as { conditions?: string };
      if (data.conditions) {
        setQuestion(original);
        setConditions(data.conditions);
        setAiNote('Translated. Read the lines below against the question before trusting the answer.');
      } else setAiNote('The translator returned nothing usable.');
    } catch {
      setAiNote('Could not reach /api/translate. Restart the dev server after adding GEMINI_API_KEY to .env.');
    } finally { setAiBusy(false); }
  };

  const exportSvg = (): void => {
    const el = svgRef.current;
    if (!el) return;
    const clone = el.cloneNode(true) as SVGSVGElement;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const blob = new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `circuit-${basis}.svg`; a.click();
    URL.revokeObjectURL(url);
  };

  /* ------------------------------ derived ------------------------------ */

  const sopTerms = sol ? sol.sopCover.map((imp: Implicant) => render(coverToSOP([imp], sol.vars))) : [];
  const posTerms = sol ? sol.posCover.map((imp: Implicant) => {
    const lits = implicantLiterals(imp, sol.vars).map((l) => (l.neg ? l.name : l.name + "'"));
    return lits.length > 1 ? '(' + lits.join(' + ') + ')' : lits[0] ?? '0';
  }) : [];
  const err = source.error;
  const { body: stmtBody } = splitVarLine(debounced);

  return (
    <div className={'blv ' + theme}>
      <style>{CSS}</style>
      <div className="wrap">
        <header className="mast">
          <div>
            <h1>Boolean Logic Visualizer</h1>
            <div className="pipe">
              <b>conditions</b> / <b>statement</b> / <b>truth table</b> / <b>diagram</b> &nbsp;→&nbsp;
              truth table &nbsp;→&nbsp; Quine–McCluskey &nbsp;→&nbsp; <b>expression</b> &nbsp;·&nbsp;
              <b>K-map</b> &nbsp;·&nbsp; <b>schematic</b>
            </div>
          </div>
          <div className="mast-actions">
            <button className="ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
              {theme === 'dark' ? 'Light' : 'Dark'}
            </button>
          </div>
        </header>

        <div className="cols">
          <div className="stack">
            <section className="panel">
              <div className="panel-hd">
                <span className="eyebrow">Input</span>
                <div className="tabs" role="tablist">
                  {([['conditions', 'Conditions'], ['statement', 'Expression'], ['table', 'Truth table'], ['diagram', 'Diagram'], ['calc', 'Calculate']] as [Mode, string][])
                    .map(([k, l]) => (
                      <button key={k} role="tab" className="tab" aria-selected={mode === k}
                        onClick={() => switchMode(k)}>{l}</button>
                    ))}
                </div>
              </div>
              <div className="panel-bd">

                {mode === 'conditions' && (
                  <div>
                    <textarea className="field cond" rows={12} value={conditions} spellCheck="false"
                      aria-label="Question or conditions" onChange={(e) => setConditions(e.target.value)} />

                    {isProse ? (
                      <div className="callout">
                        <p>That looks like a question, not conditions. Translate it and the
                          expression, K-map and circuit all follow.</p>
                        <button className="primary" onClick={translateQuestion} disabled={aiBusy}>
                          {aiBusy ? 'Translating…' : 'Translate this question'}
                        </button>
                      </div>
                    ) : (
                      <>
                        {cond?.errors.map((e, i) => (
                          <p key={i} className="errline">
                            <span className="mono">{e.line ? `line ${e.line}` : 'spec'}</span><span>{e.message}</span>
                          </p>
                        ))}
                        {cond?.warnings.map((w, i) => (
                          <p key={i} className="diag-msg w"><span>!</span><span>{w.message}</span></p>
                        ))}
                        {cond?.normalized && (
                          <p className="built">
                            <span className="eyebrow">Reads as</span>
                            <span className="mono">{cond.normalized}</span>
                          </p>
                        )}
                      </>
                    )}

                    <div className="chips">
                      {question && !isProse && (
                        <button className="chip" onClick={() => { setConditions(question); setQuestion(null); }}>
                          Show the question again
                        </button>
                      )}
                      {!isProse && (
                        <button className="chip" onClick={translateQuestion} disabled={aiBusy}>
                          {aiBusy ? 'Translating…' : 'Translate as a question'}
                        </button>
                      )}
                      <button className="chip" onClick={() => { setConditions(CONDITIONS_EXAMPLE); setQuestion(null); }}>Reset example</button>
                    </div>
                    {aiNote && <p className="diag-msg w"><span>!</span><span>{aiNote}</span></p>}
                    <p className="hint">
                      Paste a question straight from the sheet and press Translate, or write the
                      rules yourself: one per line. <code>on:</code> adds a term, <code>never:</code> is an override that
                      forces the output low, <code>only if:</code> is a requirement. <code>vars:</code> fixes the
                      bit order, so <code>vars: A F H M D</code> makes A the MSB.
                      <br />Counting works too: <code>at least 2 of (T, P, S)</code>, <code>majority of (…)</code>,
                      <code>exactly 1 of (…)</code>. Or give the function directly with{' '}
                      <code>minterms: 12, 16, 18</code> and <code>dontcare: 13, 17</code>.
                    </p>
                  </div>
                )}

                {mode === 'statement' && (
                  <div>
                    <textarea className="field" rows={3} value={text} spellCheck="false"
                      aria-label="Boolean expression" onChange={(e) => setText(e.target.value)} />
                    {err && err.position !== undefined && (
                      <div className="echo" aria-hidden="true">
                        {stmtBody.slice(0, err.position)}
                        <u>{stmtBody.slice(err.position, err.position + (err.length ?? 1)) || ' '}</u>
                        {stmtBody.slice(err.position + (err.length ?? 1))}
                      </div>
                    )}
                    {err && (
                      <p className="errline">
                        <span className="mono">col {(err.position ?? 0) + 1}</span><span>{err.message}</span>
                      </p>
                    )}
                    <div className="chips">
                      {["A'BD + AC + BC'D", "AB'C", 'A⊕B⊕C', "(A+B)(B+C)'", 'A NAND (B NAND C)', "ABCD + A'B'C'D'"].map((s) => (
                        <button key={s} className="chip" onClick={() => setText(s)}>{s}</button>
                      ))}
                    </div>
                    <p className="hint">
                      NOT is <code>!A ~A ¬A A' NOT A</code> · AND is <code>A·B A*B A&amp;B AB</code> ·
                      OR is <code>A+B A|B</code> · also <code>XOR NAND NOR XNOR</code>.
                      <br />A bare run of letters is separate single-letter variables, so <code>AB'C</code> is
                      A·B'·C. Start with <code>vars: A B C D</code> to pin the bit order.
                    </p>
                  </div>
                )}

                {mode === 'table' && (
                  <div>
                    <div className="row-tools">
                      <span className="eyebrow">Variables</span>
                      <div className="step">
                        <button onClick={() => tblVars.length > 2 && setCount(tblVars.length - 1)} aria-label="Fewer variables">−</button>
                        <span>{tblVars.length}</span>
                        <button onClick={() => tblVars.length < 6 && setCount(tblVars.length + 1)} aria-label="More variables">+</button>
                      </div>
                      <button className="chip" onClick={() => sol && setTblRows(truthTableOf(sol.sopExpr, tblVars).rows)}>Fill from expression</button>
                      <button className="chip" onClick={() => setTblRows((r) => r.map(() => (Math.random() < 0.5 ? 1 : 0)))}>Randomize</button>
                      <button className="chip" onClick={() => setTblRows(emptyRows(tblVars.length))}>All 0</button>
                      <button className="chip" onClick={() => setTblRows((r) => r.map(() => 1))}>All 1</button>
                    </div>
                    <div className="tt-scroll">
                      <table className="tt">
                        <thead>
                          <tr>
                            <th className="idx">m</th>
                            {tblVars.map((v, i) => (
                              <th key={i}>
                                <input className="namein" value={v} aria-label={`Name of variable ${i + 1}`}
                                  onChange={(e) => setTblVars(tblVars.map((x, j) => (j === i ? (e.target.value || x).slice(0, 4) : x)))} />
                              </th>
                            ))}
                            <th>F</th>
                          </tr>
                        </thead>
                        <tbody>
                          {tblRows.map((cell, m) => (
                            <tr key={m}>
                              <td className="idx">{m}</td>
                              {tblVars.map((_, j) => <td key={j}>{(m >> (tblVars.length - 1 - j)) & 1}</td>)}
                              <td>
                                <button className={'cellbtn v' + cell} onClick={() => cycle(m)}
                                  aria-label={`Output for minterm ${m}, currently ${cell}`}>{cell}</button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                    <p className="hint">Click an output cell to cycle 0 → 1 → X. Renaming a variable never reorders rows.</p>
                  </div>
                )}

                {mode === 'calc' && <Calculator t={t} />}

                {mode === 'diagram' && (
                  <div>
                    <DiagramEditor dg={dg} setDg={setDg} t={t} trace={dgTrace} />
                    <div className="chips">
                      <button className="chip" onClick={loadDiagramFromSOP}>Load the minimal SOP onto the canvas</button>
                    </div>
                  </div>
                )}
              </div>
            </section>

            <section className={'panel' + (stale ? ' stale' : '')}>
              <div className="panel-hd">
                <span className="eyebrow">Expression</span>
                {sol && <span className="count">{sol.vars.join(' ')} · {sol.tt.rows.filter((r) => r === 1).length} minterms</span>}
              </div>
              <div className="panel-bd">
                {!sol ? <p className="hint" style={{ margin: 0 }}>Waiting on a valid input.</p> : (
                  <>
                    {source.original && (
                      <div className="exprow">
                        <div className="lab">
                          <span className="eyebrow">As written &middot; before minimising</span>
                          <span className="count">{literalCount(source.original)} literals</span></div>
                        <div className="expr">{render(source.original)}</div>
                      </div>
                    )}
                    <div className="exprow">
                      <div className="lab"><span className="eyebrow">Canonical SOP</span>
                        <span className="count">Σm({sol.tt.rows.flatMap((c, m) => (c === 1 ? [m] : [])).join(', ') || '—'})</span></div>
                      {sol.tt.rows.some((c) => c === 'X') && (
                        <div className="count" style={{ marginTop: 4 }}>
                          d({sol.tt.rows.flatMap((c, m) => (c === 'X' ? [m] : [])).join(', ')})
                        </div>
                      )}
                    </div>
                    <div className="exprow">
                      <div className="lab"><span className="eyebrow">Minimal sum of products &middot; irredundant</span>
                        <span className="count">{sol.sopCover.length} terms · {sol.sopLiterals} literals</span></div>
                      <div className="expr">
                        {sopTerms.length === 0 ? render(sol.sopExpr) : sopTerms.map((s, i) => (
                          <span key={i}>
                            <span className={'term ' + (lit === i ? 'lit' : '')}
                              onMouseEnter={() => setLit(i)} onMouseLeave={() => setLit(null)}>{s}</span>
                            {i < sopTerms.length - 1 && ' + '}
                          </span>
                        ))}
                      </div>
                    </div>
                    <div className="exprow">
                      <div className="lab"><span className="eyebrow">Minimal product of sums</span>
                        <span className="count">{sol.posCover.length} terms · {sol.posLiterals} literals</span></div>
                      <div className="expr">{posTerms.length === 0 ? render(sol.posExpr) : posTerms.join(' · ')}</div>
                    </div>
                    {render(sol.xorExpr) !== render(sol.sopExpr) && (
                      <div className="exprow">
                        <div className="lab"><span className="eyebrow">With XOR factored out</span>
                          <span className="count">{literalCount(sol.xorExpr)} literals</span></div>
                        <div className="expr">{render(sol.xorExpr)}</div>
                      </div>
                    )}

                    <details className="steps">
                      <summary>Show the minimisation</summary>
                      <div className="substep">
                        <h4>Merge table — cubes that combined are dimmed, prime implicants are highlighted</h4>
                        {sol.steps.map((lvl, i) => (
                          <div key={i} style={{ marginBottom: 8 }}>
                            <span className="eyebrow">Column {i}</span><br />
                            {lvl.map((c, j) => (
                              <span key={j} className={'cube ' + (c.used ? 'used' : 'prime')}>
                                {render(coverToSOP([{ ...c, isEssential: false }], sol.vars))}
                                <span style={{ opacity: 0.55 }}> m{c.minterms.join(',')}</span>
                              </span>
                            ))}
                          </div>
                        ))}
                      </div>
                      <div className="substep" style={{ overflowX: 'auto' }}>
                        <h4>Prime implicant chart — essential rows are shaded</h4>
                        <table className="chart">
                          <thead><tr><th>PI</th>{sol.chart.map((r) => <th key={r.m}>{r.m}</th>)}</tr></thead>
                          <tbody>
                            {sol.primes.map((p, i) => (
                              <tr key={i} className={p.isEssential ? 'ess' : ''}>
                                <td className="pi">{render(coverToSOP([p], sol.vars))}{p.isEssential ? ' ★' : ''}</td>
                                {sol.chart.map((r) => (
                                  <td key={r.m} className={covers(p, r.m) ? 'hit' : ''}>{covers(p, r.m) ? '×' : ''}</td>
                                ))}
                              </tr>
                            ))}
                          </tbody>
                        </table>
                        <p className="hint">
                          Essential prime implicants go in first. Whatever minterms are left go through Petrick's
                          method, which enumerates every minimum cover — not a greedy fill, which gets standard
                          textbook cases wrong.
                        </p>
                      </div>
                    </details>
                  </>
                )}
              </div>
            </section>
          </div>

          <div className="stack">
            <section className={'panel' + (stale ? ' stale' : '')}>
              <div className="panel-hd">
                <span className="eyebrow">Karnaugh map</span>
                <span className="count">Gray code · {groups.length} group{groups.length === 1 ? '' : 's'}</span>
              </div>
              <div className="panel-bd" style={{ overflowX: 'auto' }}>
                {shape && sol ? (
                  <KMap shape={shape} tt={sol.tt} groups={groups} lit={lit} setLit={setLit}
                    editable={mode === 'table'} onToggle={cycle} t={t} />
                ) : <p className="hint" style={{ margin: 0 }}>Waiting on a valid input.</p>}
                <p className="hint">
                  Hover a group or a term — the map and the minimal expression highlight together.
                  {mode !== 'table' && ' Switch to the Truth table tab to edit cells directly.'}
                </p>
              </div>
            </section>

            <section className={'panel' + (stale ? ' stale' : '')}>
              <div className="panel-hd">
                <span className="eyebrow">Schematic</span>
                <div className="basis">
                  {BASES.map(([k, l]) => (
                    <button key={k} aria-pressed={basis === k} onClick={() => setBasis(k)}>{l}</button>
                  ))}
                  <span className="sep" aria-hidden="true" />
                  {FAN_INS.map((k) => (
                    <button key={String(k)} aria-pressed={fanIn === k} onClick={() => setFanIn(k)}
                      title={k === 'any' ? 'No limit on gate inputs' : `Gates may have at most ${k} inputs`}>
                      {k === 'any' ? 'Any' : `${k}-input`}
                    </button>
                  ))}
                  <button className="ghost" onClick={exportSvg}>Export SVG</button>
                </div>
              </div>
              <div className="panel-bd">
                {nets && nets[basis] ? (
                  <>
                    <div className="svg-scroll">
                      <Schematic net={nets[basis]!.net} t={t} svgRef={svgRef} />
                    </div>
                    <div className="stats">
                      <span>{fanIn === 'any' ? 'no limit on gate inputs' : `every gate has at most ${fanIn} inputs`}</span>
                      {BASES.map(([b]) => nets[b] && (
                        <span key={b} style={basis === b ? { color: t.amber } : undefined}>
                          {b === 'mixed' ? 'and/or/not' : b === 'both' ? 'nand+nor' : b}: <b style={basis === b ? { color: t.amber } : undefined}>{nets[b]!.stats.gates}</b> gates,
                          depth <b style={basis === b ? { color: t.amber } : undefined}>{nets[b]!.stats.depth}</b>
                        </span>
                      ))}
                    </div>
                  </>
                ) : <p className="hint" style={{ margin: 0 }}>Waiting on a valid input.</p>}
              </div>
            </section>
          </div>
        </div>

        <p className="hint" style={{ marginTop: 24, textAlign: 'center' }}>
          Combinational logic only — no flip-flops, clocks, or timing. Two to six variables.
          Everything runs in your browser.
        </p>
      </div>
    </div>
  );
}
