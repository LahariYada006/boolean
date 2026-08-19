/**
 * evaluate.ts
 */
import { type Expr } from './ast';

/** A full assignment of every variable the expression mentions. */
export type Env = Record<string, 0 | 1>;

export function evaluate(e: Expr, env: Env): 0 | 1 {
  switch (e.kind) {
    case 'const': return e.value;
    case 'var': {
      const v = env[e.name];
      if (v === undefined) throw new Error('unbound variable ' + e.name);
      return v;
    }
    case 'not': return evaluate(e.a, env) ? 0 : 1;
    case 'and': return (evaluate(e.a, env) && evaluate(e.b, env)) ? 1 : 0;
    case 'or': return (evaluate(e.a, env) || evaluate(e.b, env)) ? 1 : 0;
    case 'xor': return (evaluate(e.a, env) ^ evaluate(e.b, env)) ? 1 : 0;
    case 'nand': return (evaluate(e.a, env) && evaluate(e.b, env)) ? 0 : 1;
    case 'nor': return (evaluate(e.a, env) || evaluate(e.b, env)) ? 0 : 1;
    case 'xnor': return (evaluate(e.a, env) ^ evaluate(e.b, env)) ? 0 : 1;
    default: { const _n: never = e; throw new Error('unhandled kind ' + String(_n)); }
  }
}
