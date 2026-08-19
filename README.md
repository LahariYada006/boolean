# Boolean Logic Visualizer

Type a word problem, a Boolean expression, a truth table or a circuit. Get the
minimal SOP and POS, a Karnaugh map with the groups drawn on it, and a schematic
in whichever gate basis you pick — all four kept in sync.

It is a **checker**. It shows the merge table and the prime-implicant chart so you
can compare each step against your own working, which is the point: EE1202
Assignment 1 wants handwritten solutions, so use this to find out *where* a
hand-worked answer went wrong, not to replace the working.

---

## Run it

```bash
npm install
npm run dev            # http://localhost:5173
```

Other scripts:

```bash
npm test               # 32 tests, including all 256 three-variable functions
npm run typecheck      # tsc --noEmit, strict + noUncheckedIndexedAccess
npm run build          # type-checks, then builds to dist/
```

Open the folder in VS Code and it just works. Recommended extensions: **ESLint**,
**Prettier**, **Tailwind CSS IntelliSense**.

## Put it on the internet

The app is fully client-side, so any static host will do. Vercel is the easiest
because it also runs the optional drafting endpoint.

**Option A — from your machine (fastest):**

```bash
npm i -g vercel
vercel            # answer the prompts; accept the detected Vite settings
vercel --prod     # prints the public link, e.g. boolean-logic-visualizer.vercel.app
```

**Option B — from GitHub (better, redeploys on every push):**

```bash
git init && git add -A && git commit -m "Boolean logic visualizer"
git branch -M main
git remote add origin https://github.com/<you>/boolean-logic-visualizer.git
git push -u origin main
```

Then go to vercel.com → **Add New… → Project** → import the repo. Framework
preset **Vite**, build command `npm run build`, output directory `dist`. Deploy.
The link it gives you is public — send it to anyone.

Either way you can add a custom domain later under Project → Settings → Domains.

**GitHub Pages instead?** Works too, minus the drafting endpoint. Set
`base: '/<repo-name>/'` in `vite.config.ts`, run `npm run build`, and publish
`dist/`.

## Paste a question, get the answer

The **Conditions** tab takes the question text straight off the assignment
sheet. Paste it, and the app notices it is prose rather than logic and offers a
**Translate this question** button. Pressing it turns the paragraph into
condition lines, which you can read and edit, and the expression, K-map and
schematic all update from there. *Show the question again* brings the original
back.

The model only transcribes English into the condition format — it never computes
anything. The truth table, the minimisation, the K-map and the gate counts are
all still produced by the engine, from the transcription. So the transcription
is the one thing worth checking, and it is right there in the editor. The
*Reads as* line under it shows the exact expression the engine built.

You can also skip the model entirely and write the condition lines yourself; the
format is documented below.

### Turning translation on

It needs a Gemini API key, free at <https://aistudio.google.com/apikey>.

**On your laptop:** copy `.env.example` to `.env`, paste the key after the `=`,
and restart `npm run dev`. The dev server serves `/api/translate` itself, so it
behaves exactly like the deployed version. `.env` is gitignored.

**On Vercel:** Project → Settings → Environment Variables → add `GEMINI_API_KEY`
→ Save → redeploy. The key stays in the function's environment and is never
bundled into the browser.

Without a key the button says so plainly and nothing else is affected.

---

## The conditions language

One rule per line. This is how the assignment questions are phrased, so the
translation is usually mechanical.

```
# Laboratory access controller
vars: A B C D
A = valid identity card
B = correct PIN
C = faculty authorization
D = emergency mode

on: A and B
on: A and C
on: D and (B or C)
```

| Line | Meaning |
| --- | --- |
| `# ...` or `// ...` | comment |
| `vars: A B C D` | fixes the bit order — `A` is the MSB. Always set this. |
| `A = valid identity card` | declares a variable and its plain-English label |
| `on: <expr>` | a term that drives the output to 1 (a bare line means the same) |
| `only if: <expr>` | ANDed onto the whole function |
| `never: <expr>` | an override — the function is ANDed with NOT of this |
| `minterms: 12, 16, 18` | give the function as a minterm list instead |
| `dontcare: 13, 17` | don't-care minterms |

The assembled function is

```
F = (OR of every "on") AND (every "only if") AND NOT(OR of every "never")
```

Expressions use `and`, `or`, `not` and parentheses, plus counting forms that
expand before parsing:

```
at least 2 of (T, P, S)      majority of (T, P, S)
at most 1 of (A, B, C)       exactly 1 of (A, B, C)
any of (...)   all of (...)  none of (...)
```

**A caution about "suppressed" wording.** "Maintenance mode suppresses the
temperature and pressure alarms, but smoke and gas still fire" is *not*
`never: R` — that would kill the smoke and gas paths too. Write the cases out:

```
on: not R and at least 2 of (T, P, S)
on: not R and G
on: R and S
on: R and G
```

Always read the *Reads as* line under the editor before trusting the answer. It
is the exact expression the engine built.

## The expression tab

`!A ~A ¬A A' NOT A` for NOT; `A·B A*B A&B A&&B AB` for AND; `A+B A|B A||B` for
OR; plus `XOR NAND NOR XNOR`. Postfix `'` binds tightest, so `AB'C` is A·B'·C.

A bare run of letters is separate single-letter variables. For a multi-character
name include a digit or underscore: `x1`, `q_a`. Start with `vars: A F H M D` to
pin the bit order, otherwise variables are sorted alphabetically — which for
`E(A,F,H,M,D)` would give you the wrong bit positions.

---

## How it is put together

There are no pairwise converters. Every input lowers to **one** canonical form —
the truth table — and every output is derived from it.

```
conditions ─assemble─┐
statement  ──parse───┤→ Expr ──eval──→ TruthTable ──QM──→ Implicant[] ─→ K-map groups
diagram    ──trace───┘                      │                 │
grid       ─────────────────────────────────┘                 └─→ minimal Expr ─→ Netlist ─→ SVG
```

```
src/
  engine/            pure: no React, no DOM, no dependencies
    ast.ts           Expr, constructors, structural equality, rendering
    tokenizer.ts     every accepted notation
    parser.ts        recursive descent, structured errors with position + length
    evaluate.ts
    truthTable.ts    the canonical form; states the minterm convention
    quineMcCluskey.ts  prime implicants, PI chart, cover selection
    petrick.ts       exact minimum cover
    kmap.ts          Gray-code geometry, 2–6 variables
    netlist.ts       Expr → Netlist, evaluation, gate count and depth
    gateBasis.ts     NAND-only, NOR-only, mixed NAND+NOR, XOR factoring
    layout.ts        levels, barycentre ordering, orthogonal wire routing
    conditions.ts    the word-problem language
    compute.ts       worked solutions for actual bit values
    circuits.ts      live circuits annotated with signal values
    solve.ts         table in, everything out
  components/        GateSymbol, Schematic, KMap, DiagramEditor
  App.tsx
api/translate.ts     Vercel edge function (optional)
```

`engine/` imports nothing from React and runs in plain Node. If a file in there
ever imports from React, something has gone wrong.

### Why Petrick and not a greedy fill

Take `F(A,B,C,D) = Σm(0,1,2,5,6,7,8,9,10,14)`. It has six prime implicants.
Picking the essentials and then greedily filling the rest gives a four-term
cover. The true minimum is three terms, `B'C' + CD' + A'BD`. A tool used to check
homework has to get that right, so cover selection runs the essential implicants
first and then Petrick's method over what remains, ranking by fewest terms, then
fewest literals, then a sorted-minterm signature so the same input always yields
the same output even when the minimum cover is not unique.

## Limits

Combinational logic only — no flip-flops, clocks, propagation delay or hazard
analysis. Two to six variables. Everything runs client-side.
