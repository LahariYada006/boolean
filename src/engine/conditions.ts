/**
 * conditions.ts — the "word problem" input.
 *
 * Assignment questions are written as a variable list plus a handful of
 * English conditions ("the door opens when the card and PIN are valid",
 * "emergency shutdown overrides every other condition"). This module turns
 * that shape into an Expr *deterministically* - no model, no guessing.
 *
 * The line grammar, all case-insensitive:
 *
 *   # comment                     ignored (also //)
 *   vars: A B C D                 fixes the variable ORDER (A is the MSB)
 *   A = valid identity card       declares a variable and its plain-English label
 *   on: A and B                   a term that drives the output to 1
 *   A and B                       same thing - a bare line is an "on" term
 *   only if: not D                ANDed onto the whole function
 *   never: E                      the function is ANDed with NOT of this
 *   minterms: 12, 16, 18          give the function as a minterm list instead
 *   dontcare: 13, 17              don't-care minterms
 *
 * Counting quantifiers expand textually before parsing, so they work anywhere
 * an expression is allowed:
 *
 *   at least 2 of (T, P, S)   at most 1 of (...)   exactly 2 of (...)
 *   majority of (...)         any of (...)   all of (...)   none of (...)
 *
 * The assembled function is
 *     F = (OR of every "on") AND (every "only if") AND NOT(OR of every "never")
 * which is exactly how the assignment questions are phrased.
 */
import { type Expr, cst, fold, nt, render } from './ast';
import { parse } from './parser';
import { SyntaxErrorAt } from './tokenizer';

export interface VarDecl { name: string; label: string }
export interface ConditionIssue { line: number; message: string }

export interface ConditionsResult {
  vars: VarDecl[];
  /** null when the function was given as a raw minterm list instead. */
  expr: Expr | null;
  minterms: number[] | null;
  dontCares: number[];
  errors: ConditionIssue[];
  warnings: ConditionIssue[];
  /** The Boolean expression this produced, for the reader to check. */
  normalized: string;
}

/* ------------------------- counting quantifiers ------------------------- */

const COUNTER = /\b(at least|at most|exactly|majority|any|all|none)\s*(\d+)?\s*of\s*\(([^()]*)\)/i;

function combinations(n: number, k: number): number[][] {
  const out: number[][] = [];
  const pick: number[] = [];
  const walk = (start: number): void => {
    if (pick.length === k) { out.push([...pick]); return; }
    for (let i = start; i < n; i++) { pick.push(i); walk(i + 1); pick.pop(); }
  };
  walk(0);
  return out;
}

const andOf = (parts: string[]): string => (parts.length === 1 ? parts[0]! : '(' + parts.join(' and ') + ')');
const orOf = (parts: string[]): string => (parts.length === 1 ? parts[0]! : '(' + parts.join(' or ') + ')');

/** "at least k of n" is the OR of every k-subset. */
function atLeast(items: string[], k: number): string {
  if (k <= 0) return '1';
  if (k > items.length) return '0';
  return orOf(combinations(items.length, k).map((c) => andOf(c.map((i) => items[i]!))));
}

function exactly(items: string[], k: number): string {
  if (k < 0 || k > items.length) return '0';
  const terms = combinations(items.length, k).map((c) => {
    const set = new Set(c);
    return andOf(items.map((it, i) => (set.has(i) ? it : 'not ' + it)));
  });
  return terms.length ? orOf(terms) : '0';
}

/** Expands every counting quantifier in a line into plain and/or/not text. */
export function expandCounters(src: string): string {
  let s = src;
  for (let guard = 0; guard < 32; guard++) {
    const m = COUNTER.exec(s);
    if (!m) break;
    const word = m[1]!.toLowerCase();
    const items = m[3]!.split(',').map((x) => x.trim()).filter(Boolean);
    if (items.length === 0 || items.length > 8) break;
    const k = m[2] !== undefined ? Number(m[2]) : NaN;
    let out: string;
    switch (word) {
      case 'at least': out = atLeast(items, Number.isNaN(k) ? 1 : k); break;
      case 'at most': out = 'not ' + atLeast(items, (Number.isNaN(k) ? 0 : k) + 1); break;
      case 'exactly': out = exactly(items, Number.isNaN(k) ? 1 : k); break;
      case 'majority': out = atLeast(items, Math.floor(items.length / 2) + 1); break;
      case 'any': out = atLeast(items, 1); break;
      case 'all': out = atLeast(items, items.length); break;
      case 'none': out = 'not ' + atLeast(items, 1); break;
      default: out = '0';
    }
    s = s.slice(0, m.index) + '(' + out + ')' + s.slice(m.index + m[0].length);
  }
  return s;
}

/* ------------------------------ line kinds ------------------------------ */

type Kind = 'vars' | 'on' | 'never' | 'only' | 'minterms' | 'dontcare';

const FIRST_WORD: Record<string, Kind> = {
  vars: 'vars', variables: 'vars', order: 'vars', inputs: 'vars',
  never: 'never', override: 'never', overrides: 'never', overriding: 'never',
  disable: 'never', disables: 'never', disabled: 'never', block: 'never',
  blocked: 'never', blocks: 'never', suppress: 'never', suppressed: 'never',
  deny: 'never', denies: 'never', denied: 'never', inhibit: 'never', stop: 'never',
  only: 'only', require: 'only', requires: 'only', required: 'only',
  need: 'only', needs: 'only', must: 'only',
  minterms: 'minterms', minterm: 'minterms', m: 'minterms', sm: 'minterms', sigma: 'minterms',
  dontcare: 'dontcare', dontcares: 'dontcare', dont: 'dontcare', dc: 'dontcare',
  d: 'dontcare', x: 'dontcare',
};

const numbersIn = (s: string): number[] =>
  (s.match(/\d+/g) ?? []).map(Number);

/* -------------------------------- parser -------------------------------- */

export function parseConditions(src: string): ConditionsResult {
  const errors: ConditionIssue[] = [];
  const warnings: ConditionIssue[] = [];
  const decls: VarDecl[] = [];
  let order: string[] | null = null;
  const ons: Expr[] = [];
  const onlys: Expr[] = [];
  const nevers: Expr[] = [];
  let minterms: number[] | null = null;
  const dontCares: number[] = [];

  const addExpr = (body: string, line: number, into: Expr[]): void => {
    const text = expandCounters(body).trim();
    if (!text) { errors.push({ line, message: 'This rule has no condition after the colon.' }); return; }
    try {
      into.push(parse(text));
    } catch (e) {
      const msg = e instanceof SyntaxErrorAt ? e.message : 'I could not read this condition.';
      errors.push({ line, message: `${msg} (reading it as: ${text})` });
    }
  };

  src.split('\n').forEach((raw, i) => {
    const line = i + 1;
    const s = raw.trim();
    if (!s || s.startsWith('#') || s.startsWith('//')) return;

    const colon = s.indexOf(':');
    const eq = s.indexOf('=');

    // "A = valid identity card" — a declaration, when there is no earlier colon
    if (eq > 0 && (colon < 0 || eq < colon)) {
      const name = s.slice(0, eq).trim();
      const label = s.slice(eq + 1).trim();
      if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(name)) {
        errors.push({ line, message: `"${name}" is not a usable variable name.` });
        return;
      }
      if (name.length > 1 && !/\d|_/.test(name)) {
        warnings.push({ line, message: `"${name}" reads as ${name.split('').join('·')} in conditions. Use a single letter, or add a digit like ${name[0]}1.` });
      }
      if (decls.some((d) => d.name === name)) {
        warnings.push({ line, message: `"${name}" is declared more than once.` });
        return;
      }
      decls.push({ name, label });
      return;
    }

    const head = colon >= 0 ? s.slice(0, colon) : '';
    const body = colon >= 0 ? s.slice(colon + 1) : s;
    const norm = head.toLowerCase().replace(/[^a-z ]/g, ' ').trim();
    const first = norm.split(/\s+/)[0] ?? '';
    let kind: Kind = colon >= 0 ? (FIRST_WORD[first] ?? 'on') : 'on';
    // "must not be active" is a prohibition, not a requirement
    if (kind === 'only' && /\bnot\b/.test(norm)) kind = 'never';

    switch (kind) {
      case 'vars': {
        const names = body.split(/[\s,]+/).map((x) => x.trim()).filter(Boolean);
        if (!names.every((nm) => /^[A-Za-z][A-Za-z0-9_]*$/.test(nm))) {
          errors.push({ line, message: 'The variable list should be plain names, like: vars: A B C D' });
          return;
        }
        order = names;
        return;
      }
      case 'minterms': minterms = [...(minterms ?? []), ...numbersIn(body)]; return;
      case 'dontcare': dontCares.push(...numbersIn(body)); return;
      case 'never': addExpr(body, line, nevers); return;
      case 'only': addExpr(body, line, onlys); return;
      case 'on': addExpr(body, line, ons); return;
      default: { const _n: never = kind; throw new Error(String(_n)); }
    }
  });

  /* ------------------------------ assemble ------------------------------ */

  let expr: Expr | null = null;
  if (minterms === null) {
    if (ons.length === 0 && onlys.length === 0) {
      // don't pile this on top of a line that already failed to parse
      if (errors.length === 0) {
        errors.push({ line: 0, message: 'No conditions yet. Add a line like "on: A and B".' });
      }
    } else {
      const base = ons.length ? fold(ons, 'or') : cst(1);
      const withOnly = onlys.reduce<Expr>((acc, o) => ({ kind: 'and', a: acc, b: o }), base);
      expr = nevers.length
        ? { kind: 'and', a: withOnly, b: nt(fold(nevers, 'or')) }
        : withOnly;
    }
  } else if (order === null && decls.length === 0) {
    errors.push({ line: 0, message: 'A minterm list needs a variable list too, like "vars: C B K S E".' });
  }

  /* --------------------------- variable order --------------------------- */

  const declared = order ?? decls.map((d) => d.name);
  const used = new Set<string>();
  const walk = (e: Expr): void => {
    if (e.kind === 'var') used.add(e.name);
    else if (e.kind === 'not') walk(e.a);
    else if (e.kind !== 'const') { walk(e.a); walk(e.b); }
  };
  if (expr) walk(expr);

  const vars: VarDecl[] = declared.map((name) => ({
    name,
    label: decls.find((d) => d.name === name)?.label ?? '',
  }));
  for (const name of [...used].sort()) {
    if (!vars.some((v) => v.name === name)) {
      vars.push({ name, label: '' });
      warnings.push({ line: 0, message: `"${name}" is used but never declared, so it was appended last. Add it to "vars:" to control its bit position.` });
    }
  }
  for (const v of vars) {
    if (expr && !used.has(v.name)) {
      warnings.push({ line: 0, message: `"${v.name}" is declared but never used — the output does not depend on it.` });
    }
  }

  if (vars.length > 6) errors.push({ line: 0, message: `${vars.length} variables — six is the limit.` });

  const limit = 1 << vars.length;
  for (const m of [...(minterms ?? []), ...dontCares]) {
    if (m >= limit) errors.push({ line: 0, message: `Minterm ${m} does not exist with ${vars.length} variables (highest is ${limit - 1}).` });
  }

  return {
    vars,
    expr: errors.length ? null : expr,
    minterms,
    dontCares,
    errors,
    warnings,
    normalized: expr ? render(expr) : '',
  };
}

/** Question 1 of the EE1202 assignment, as a worked example of the format. */
export const CONDITIONS_EXAMPLE = `# Laboratory access controller
vars: A B C D
A = valid identity card
B = correct PIN
C = faculty authorization
D = emergency mode

on: A and B
on: A and C
on: D and (B or C)`;

/** Lines that are unmistakably part of the condition language. */
const DIRECTIVE = /^\s*(?:[#•*]|\/\/|vars?\b|inputs\b|on\b|only\b|never\b|override|minterms?\b|dont|don't|dc\b|d\s*[:(]|[A-Za-z][A-Za-z0-9_]*\s*=)/i;

const OPERATOR_WORDS = new Set(['and', 'or', 'not', 'nand', 'nor', 'xor', 'xnor', 'least', 'most', 'exactly', 'any', 'all', 'none', 'the', 'of']);

/**
 * Is this raw prose rather than condition lines?
 *
 * Condition lines are short and symbol-dense; a sentence out of a question is
 * long and word-dense. Anything with two or more sentence-like lines is treated
 * as a word problem, so it gets offered to the translator instead of being run
 * through the expression parser and buried in errors.
 */
export function looksLikeWordProblem(src: string): boolean {
  const proseLines = src.split('\n').map((l) => l.trim()).filter(Boolean).filter((l) => {
    if (DIRECTIVE.test(l)) return false;
    const words = l.split(/[\s,.;:()]+/).filter((w) => /^[A-Za-z]{3,}$/.test(w) && !OPERATOR_WORDS.has(w.toLowerCase()));
    return words.length >= 3;
  });
  return proseLines.length >= 2;
}
