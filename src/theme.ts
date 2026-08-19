/**
 * theme.ts — the design tokens, and the stylesheet generated from them so the
 * two can never drift apart.
 */

export type ThemeName = 'dark' | 'light';

export interface Theme {
  bg: string; panel: string; panel2: string; inset: string;
  rule: string; ruleSoft: string; ink: string; dim: string; faint: string;
  amber: string; amberSoft: string; red: string; teal: string; grid: string;
}

export const THEMES: Record<ThemeName, Theme> = {
  dark: {
    bg: '#080D18', panel: '#0F1524', panel2: '#131B2E', inset: '#0A101E',
    rule: '#22304C', ruleSoft: '#1A2338', ink: '#E4EAF5', dim: '#8494B0',
    faint: '#55627D', amber: '#FFB84D', amberSoft: '#3A2C12', red: '#FF7A7A',
    teal: '#5AD7C8', grid: '#16203A',
  },
  light: {
    bg: '#EAEEF5', panel: '#FFFFFF', panel2: '#F5F8FC', inset: '#F0F3F9',
    rule: '#C3CEDF', ruleSoft: '#DDE4EE', ink: '#0C1526', dim: '#54617A',
    faint: '#8894AA', amber: '#A05E00', amberSoft: '#FBEBCF', red: '#BE2F28',
    teal: '#0C8375', grid: '#DCE3EE',
  },
};

export const GROUP_COLORS: string[] = ['#FF8A5B', '#4FA8FF', '#8BD450', '#C77DFF', '#FFC93C', '#3DD6C0', '#FF6FAE', '#9AA7FF'];

const cssFor = (name: string, t: Theme): string => `
.blv.${name}{--bg:${t.bg};--panel:${t.panel};--panel2:${t.panel2};--inset:${t.inset};
  --rule:${t.rule};--rule-soft:${t.ruleSoft};--ink:${t.ink};--dim:${t.dim};--faint:${t.faint};
  --amber:${t.amber};--amber-soft:${t.amberSoft};--red:${t.red};--teal:${t.teal};--grid:${t.grid};}`;

export const CSS = `
${cssFor('dark', THEMES.dark)}
${cssFor('light', THEMES.light)}
.blv{--mono:ui-monospace,"SF Mono","JetBrains Mono","Cascadia Mono",Menlo,Consolas,monospace;
  --sans:ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;
  background:var(--bg);color:var(--ink);font-family:var(--sans);min-height:100vh;
  font-size:14px;line-height:1.5;}
.blv *{box-sizing:border-box}
.blv button{font:inherit;color:inherit;background:none;border:none;cursor:pointer}
.blv :focus-visible{outline:2px solid var(--amber);outline-offset:2px;border-radius:2px}
.mono{font-family:var(--mono)}
.eyebrow{font-family:var(--mono);font-size:10px;letter-spacing:.18em;text-transform:uppercase;color:var(--faint)}
.wrap{max-width:1440px;margin:0 auto;padding:0 20px 64px}

/* masthead */
.mast{display:flex;align-items:flex-end;justify-content:space-between;gap:24px;
  padding:26px 0 16px;border-bottom:1px solid var(--rule);flex-wrap:wrap}
.mast h1{font-family:var(--mono);font-size:15px;letter-spacing:.26em;text-transform:uppercase;
  margin:0;font-weight:600}
.pipe{font-family:var(--mono);font-size:10.5px;color:var(--faint);letter-spacing:.08em;margin-top:7px}
.pipe b{color:var(--dim);font-weight:500}
.mast-actions{display:flex;gap:8px;align-items:center}
.ghost{border:1px solid var(--rule);padding:6px 11px;border-radius:3px;font-family:var(--mono);
  font-size:11px;letter-spacing:.08em;color:var(--dim);text-transform:uppercase}
.ghost:hover{border-color:var(--amber);color:var(--amber)}

/* panels */
.cols{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:18px;margin-top:18px;align-items:start}
@media (max-width:1080px){.cols{grid-template-columns:minmax(0,1fr)}}
.stack{display:flex;flex-direction:column;gap:18px;min-width:0}
.panel{background:var(--panel);border:1px solid var(--rule);border-radius:4px;min-width:0}
.panel-hd{display:flex;align-items:center;justify-content:space-between;gap:12px;
  padding:11px 14px;border-bottom:1px solid var(--rule-soft);flex-wrap:wrap}
.panel-bd{padding:14px}
.stale{opacity:.32;filter:saturate(.25)}

/* tabs */
.tabs{display:flex;gap:2px}
.tab{padding:5px 11px;border-radius:3px;font-family:var(--mono);font-size:11px;
  letter-spacing:.1em;text-transform:uppercase;color:var(--faint);border:1px solid transparent}
.tab:hover{color:var(--dim)}
.tab[aria-selected=true]{color:var(--bg);background:var(--amber);border-color:var(--amber)}

/* text input */
.field{width:100%;background:var(--inset);border:1px solid var(--rule);border-radius:3px;
  padding:12px 13px;font-family:var(--mono);font-size:16px;color:var(--ink);resize:vertical;
  letter-spacing:.02em}
.field:focus{outline:none;border-color:var(--amber)}
.echo{font-family:var(--mono);font-size:16px;letter-spacing:.02em;white-space:pre;overflow-x:auto;
  padding:2px 13px 0;color:transparent;user-select:none}
.echo u{text-decoration:underline wavy var(--red);text-underline-offset:5px;text-decoration-thickness:1.5px}
.errline{display:flex;gap:8px;align-items:baseline;color:var(--red);font-size:12.5px;margin-top:6px}
.errline .mono{font-size:11px;opacity:.75;white-space:nowrap}
.hint{color:var(--faint);font-size:12px;margin-top:10px;line-height:1.65}
.hint code{font-family:var(--mono);color:var(--dim);background:var(--inset);padding:1px 4px;border-radius:2px}
.chips{display:flex;flex-wrap:wrap;gap:6px;margin-top:11px}
.chip{border:1px solid var(--rule-soft);border-radius:3px;padding:4px 8px;font-family:var(--mono);
  font-size:11.5px;color:var(--dim)}
.chip:hover{border-color:var(--amber);color:var(--amber)}

/* truth table */
.tt-scroll{max-height:400px;overflow:auto;border:1px solid var(--rule-soft);border-radius:3px}
table.tt{border-collapse:collapse;width:100%;font-family:var(--mono);font-size:12.5px}
table.tt th{position:sticky;top:0;background:var(--panel2);color:var(--faint);font-weight:500;
  font-size:10px;letter-spacing:.14em;text-transform:uppercase;padding:7px 6px;border-bottom:1px solid var(--rule)}
table.tt td{padding:0;text-align:center;border-bottom:1px solid var(--rule-soft);color:var(--dim)}
table.tt td.idx{color:var(--faint);font-size:11px;width:38px}
table.tt tr:hover td{background:var(--panel2)}
.cellbtn{width:100%;padding:5px 0;font-family:var(--mono);font-size:13px;color:var(--ink)}
.cellbtn.v1{color:var(--amber);font-weight:600}
.cellbtn.vX{color:var(--teal)}
.namein{width:100%;background:transparent;border:none;border-bottom:1px dashed var(--rule);
  color:var(--dim);font-family:var(--mono);font-size:11px;text-align:center;padding:2px 0;
  letter-spacing:.12em;text-transform:uppercase}
.namein:focus{outline:none;border-bottom-color:var(--amber);color:var(--amber)}
.row-tools{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin-bottom:11px}
.step{border:1px solid var(--rule);border-radius:3px;display:flex;overflow:hidden}
.step button{padding:4px 10px;font-family:var(--mono);font-size:12px;color:var(--dim)}
.step button:hover{background:var(--panel2);color:var(--amber)}
.step span{padding:4px 10px;font-family:var(--mono);font-size:12px;border-left:1px solid var(--rule);
  border-right:1px solid var(--rule)}

/* expression */
.exprow{padding:11px 0;border-bottom:1px solid var(--rule-soft)}
.exprow:last-child{border-bottom:none}
.exprow .lab{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:6px}
.expr{font-family:var(--mono);font-size:17px;line-height:1.9;word-break:break-word}
.term{border-radius:3px;padding:2px 3px;margin:0 -1px;cursor:default;transition:background .12s}
.term.lit{background:var(--amber-soft);box-shadow:inset 0 0 0 1px var(--amber)}
.count{font-family:var(--mono);font-size:11px;color:var(--faint);letter-spacing:.06em;white-space:nowrap}
details.steps{margin-top:12px;border-top:1px solid var(--rule-soft);padding-top:10px}
details.steps summary{font-family:var(--mono);font-size:11px;letter-spacing:.12em;text-transform:uppercase;
  color:var(--faint);cursor:pointer;list-style:none}
details.steps summary::-webkit-details-marker{display:none}
details.steps summary:before{content:'+ ';color:var(--amber)}
details.steps[open] summary:before{content:'− '}
details.steps summary:hover{color:var(--amber)}
.substep{margin-top:12px}
.substep h4{font-family:var(--mono);font-size:10px;letter-spacing:.14em;text-transform:uppercase;
  color:var(--faint);margin:0 0 7px;font-weight:500}
table.chart{border-collapse:collapse;font-family:var(--mono);font-size:11.5px}
table.chart th,table.chart td{border:1px solid var(--rule-soft);padding:3px 7px;text-align:center;color:var(--dim)}
table.chart th{color:var(--faint);font-weight:500}
table.chart td.pi{text-align:left;white-space:nowrap;color:var(--ink)}
table.chart td.hit{color:var(--amber)}
table.chart tr.ess td{background:var(--panel2)}
.cube{font-family:var(--mono);font-size:11.5px;color:var(--dim);display:inline-block;
  border:1px solid var(--rule-soft);border-radius:2px;padding:2px 6px;margin:0 4px 4px 0}
.cube.used{opacity:.42}
.cube.prime{border-color:var(--amber);color:var(--amber)}

/* kmap */
.sheet{margin-bottom:16px}
.sheet-lab{font-family:var(--mono);font-size:11px;color:var(--faint);margin-bottom:6px;letter-spacing:.1em}
.kwrap{display:inline-flex;position:relative}
.kcorner{width:52px;display:flex;flex-direction:column;justify-content:flex-end;padding-bottom:4px}
.kcorner span{font-family:var(--mono);font-size:10.5px;color:var(--faint);letter-spacing:.1em}
.kgrid-out{position:relative}
.khead{display:flex;margin-left:52px}
.khead div,.kside div{font-family:var(--mono);font-size:10.5px;color:var(--faint);
  display:flex;align-items:center;justify-content:center}
.khead div{width:52px;height:20px}
.kside div{width:52px;height:52px}
.kbody{display:flex}
.kcells{display:grid;border-top:1px solid var(--rule);border-left:1px solid var(--rule);position:relative}
.kcell{width:52px;height:52px;border-right:1px solid var(--rule);border-bottom:1px solid var(--rule);
  font-family:var(--mono);font-size:15px;color:var(--dim);background:var(--inset);position:relative}
.kcell .m{position:absolute;top:3px;left:5px;font-size:9px;color:var(--faint);opacity:.8}
.kcell.one{color:var(--ink);font-weight:600}
.kcell.dc{color:var(--teal)}
.kcell:hover{background:var(--panel2)}
.kov{position:absolute;inset:0;pointer-events:none;overflow:visible}
.legend{margin-top:10px;display:flex;flex-direction:column;gap:5px}
.leg{display:flex;align-items:center;gap:9px;font-family:var(--mono);font-size:12px;color:var(--dim);
  padding:3px 5px;border-radius:3px;text-align:left;width:100%}
.leg:hover,.leg.lit{background:var(--panel2);color:var(--ink)}
.swatch{width:11px;height:11px;border-radius:2px;flex:none}
.leg .mm{margin-left:auto;font-size:10.5px;color:var(--faint)}

/* circuit */
.basis{display:flex;flex-wrap:wrap;gap:2px}
.basis button{padding:5px 10px;font-family:var(--mono);font-size:11px;letter-spacing:.08em;
  text-transform:uppercase;color:var(--faint);border:1px solid var(--rule-soft);border-radius:3px}
.basis button:hover{color:var(--dim);border-color:var(--rule)}
.basis button[aria-pressed=true]{color:var(--bg);background:var(--amber);border-color:var(--amber)}
.stats{display:flex;gap:16px;flex-wrap:wrap;font-family:var(--mono);font-size:11px;color:var(--faint);
  border-top:1px solid var(--rule-soft);margin-top:12px;padding-top:10px;letter-spacing:.06em}
.stats b{color:var(--ink);font-weight:600}
.svg-scroll{overflow:auto;background:var(--inset);border:1px solid var(--rule-soft);border-radius:3px;padding:4px}

/* diagram editor */
.palette{display:flex;flex-wrap:wrap;gap:5px;margin-bottom:10px}
.pal{border:1px solid var(--rule-soft);border-radius:3px;padding:4px 9px;font-family:var(--mono);
  font-size:11px;color:var(--dim);letter-spacing:.06em}
.pal:hover{border-color:var(--amber);color:var(--amber)}
.canvas{background:var(--inset);border:1px solid var(--rule-soft);border-radius:3px;
  touch-action:none;display:block}
.diag-msg{font-family:var(--mono);font-size:12px;margin-top:9px;display:flex;gap:7px;align-items:baseline}
.diag-msg.e{color:var(--red)}
.diag-msg.w{color:var(--teal)}



.calc-focus{display:flex;align-items:center;gap:12px;flex-wrap:wrap;margin-bottom:8px}
.calc-ops{display:flex;flex-wrap:wrap;gap:4px;margin-bottom:14px}
.calc-op{border:1px solid var(--rule);border-radius:3px;padding:6px 13px;font-family:var(--mono);
  font-size:11.5px;letter-spacing:.06em;color:var(--dim)}
.calc-op:hover{border-color:var(--amber);color:var(--amber)}
.calc-op[aria-pressed=true]{background:var(--amber);border-color:var(--amber);color:var(--bg);font-weight:600}
.calc-inputs{border:1px solid var(--rule-soft);border-radius:4px;padding:12px 13px;background:var(--inset)}
.bitrow{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:9px}
.bitrow:first-child{margin-top:0}
.bitlabel{color:var(--amber);font-size:13px;font-weight:600;min-width:26px}
.bits{display:flex;gap:3px}
.bit{width:30px;height:32px;border:1px solid var(--rule);border-radius:3px;background:var(--panel);
  font-family:var(--mono);font-size:15px;color:var(--faint)}
.bit:hover{border-color:var(--amber)}
.bit.on{background:var(--amber-soft);border-color:var(--amber);color:var(--amber);font-weight:600}
.bitval{font-size:12.5px;color:var(--dim)}
.bithint{font-size:11.5px;color:var(--faint)}
.calc-answer{margin-top:14px;border-top:1px solid var(--rule-soft);padding-top:11px}
.answer{font-size:16px;color:var(--dim);margin:6px 0 0;line-height:1.7}
.answer b{color:var(--amber);font-size:19px;letter-spacing:.04em}
.answer-dec,.answer-flag{display:block;font-size:11.5px;color:var(--faint);letter-spacing:.04em;margin-top:4px}
.answer-flag.hot{color:var(--teal)}
.calc-cols{border-collapse:collapse;width:100%;font-family:var(--mono);font-size:12px;margin-top:2px}
.calc-cols th{text-align:left;padding:5px 9px 5px 0;font-size:9.5px;letter-spacing:.12em;
  text-transform:uppercase;color:var(--faint);font-weight:500;border-bottom:1px solid var(--rule)}
.calc-cols td{padding:5px 9px 5px 0;color:var(--dim);border-bottom:1px solid var(--rule-soft)}
.calc-cols td.dim{color:var(--faint)}
.calc-cols td.hot{color:var(--teal);font-weight:600}
.calc-cols td.out{color:var(--ink);font-weight:600}
.calc-cols td.note{font-family:var(--sans);font-size:12px;color:var(--faint);width:99%}
.calc-cols tr.total td{border-top:1px solid var(--rule);border-bottom:none;color:var(--amber)}
.calc-steps{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:11px}
.calc-steps li{font-size:13px;color:var(--dim);line-height:1.6}
.calc-steps li::marker{color:var(--amber);font-family:var(--mono);font-size:11px}
.calc-steps strong{color:var(--ink);font-weight:600;font-size:13px}
.calc-steps p{margin:3px 0 0;max-width:70ch}
.figure{font-family:var(--mono);font-size:12.5px;line-height:1.55;background:var(--inset);
  border:1px solid var(--rule-soft);border-radius:3px;padding:10px 12px;margin:8px 0 0;
  overflow-x:auto;color:var(--dim);white-space:pre}
.calc-note{font-size:13px;color:var(--dim);line-height:1.65;margin:0 0 4px;max-width:68ch}
.basis .sep{width:1px;align-self:stretch;background:var(--rule);margin:0 5px}
.callout{border:1px solid var(--amber);background:var(--amber-soft);border-radius:4px;
  padding:12px 13px;margin-top:11px;display:flex;gap:12px;align-items:center;flex-wrap:wrap;
  justify-content:space-between}
.callout p{margin:0;font-size:13px;color:var(--ink);max-width:46ch}
.primary{background:var(--amber);color:var(--bg);border-radius:3px;padding:7px 14px;
  font-family:var(--mono);font-size:12px;letter-spacing:.08em;text-transform:uppercase;
  font-weight:600;white-space:nowrap}
.primary:hover{filter:brightness(1.08)}
.primary:disabled{opacity:.55;cursor:default}
.field.cond{font-size:14px;line-height:1.65}
.built{margin-top:11px;display:flex;gap:10px;align-items:baseline;flex-wrap:wrap;
  border-top:1px solid var(--rule-soft);padding-top:10px}
.built .mono{font-size:15px;color:var(--amber)}
@media (prefers-reduced-motion:reduce){.blv *{transition:none!important;animation:none!important}}
`;
