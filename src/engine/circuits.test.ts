import { describe, expect, it } from 'vitest';
import {
  type Bit, type Bits,
  comparatorCircuit, demuxCircuit, fullAdderCircuit, fullSubtractorCircuit,
  muxCircuit, rippleCascade, evalNetlistNodes, toBits, addBits, subBits,
} from './index';

/**
 * The circuits drawn in the calculator must compute the same thing as the
 * traces beside them. A diagram that disagrees with the working under it is
 * worse than no diagram, so every builder is checked against the arithmetic
 * over its whole input space.
 */

const outValue = (c: ReturnType<typeof fullAdderCircuit>, name: string): Bit => {
  const o = c.net.outputs.find((x) => x.name === name)!;
  return o.ref.k === 'node' ? c.values.get(o.ref.id)!
    : o.ref.k === 'in' ? (c.env[o.ref.name] as Bit) : o.ref.value;
};

describe('gate-level circuits carry the right values', () => {
  it('full adder: all eight input combinations', () => {
    for (const a of [0, 1] as Bit[]) {
      for (const b of [0, 1] as Bit[]) {
        for (const cin of [0, 1] as Bit[]) {
          const c = fullAdderCircuit(a, b, cin);
          const total = a + b + cin;
          expect(outValue(c, 'S'), `${a}${b}${cin}`).toBe(total & 1);
          expect(outValue(c, 'Cout'), `${a}${b}${cin}`).toBe(total >= 2 ? 1 : 0);
        }
      }
    }
  });

  it('full adder shares the A XOR B term between both outputs', () => {
    const c = fullAdderCircuit(1, 0, 1);
    const xors = c.net.nodes.filter((n) => n.type === 'XOR');
    expect(xors).toHaveLength(2);          // one shared half-adder XOR, one for S
    // the shared XOR feeds more than one place
    const uses = new Map<string, number>();
    for (const n of c.net.nodes) {
      for (const r of n.inputs) if (r.k === 'node') uses.set(r.id, (uses.get(r.id) ?? 0) + 1);
    }
    expect([...uses.values()].some((v) => v > 1)).toBe(true);
  });

  it('full subtractor: all eight input combinations', () => {
    for (const a of [0, 1] as Bit[]) {
      for (const b of [0, 1] as Bit[]) {
        for (const bin of [0, 1] as Bit[]) {
          const c = fullSubtractorCircuit(a, b, bin);
          const diff = a - b - bin;
          expect(outValue(c, 'D'), `${a}${b}${bin}`).toBe(diff & 1);
          expect(outValue(c, 'Bout'), `${a}${b}${bin}`).toBe(diff < 0 ? 1 : 0);
        }
      }
    }
  });

  it('comparator cell: exactly one flag high, and it is the right one', () => {
    for (const a of [0, 1] as Bit[]) {
      for (const b of [0, 1] as Bit[]) {
        const c = comparatorCircuit(a, b);
        expect(outValue(c, 'A>B')).toBe(a > b ? 1 : 0);
        expect(outValue(c, 'A=B')).toBe(a === b ? 1 : 0);
        expect(outValue(c, 'A<B')).toBe(a < b ? 1 : 0);
        const hot = ['A>B', 'A=B', 'A<B'].filter((n) => outValue(c, n) === 1);
        expect(hot).toHaveLength(1);
      }
    }
  });

  it('multiplexer circuit routes the selected input', () => {
    for (let sw = 1; sw <= 2; sw++) {
      const n = 1 << sw;
      for (let sel = 0; sel < n; sel++) {
        for (let pattern = 0; pattern < (1 << n); pattern++) {
          const data = Array.from({ length: n },
            (_, i) => ((pattern >> i) & 1) as Bit) as Bits;
          const c = muxCircuit(toBits(sel, sw), data);
          expect(outValue(c, 'Y'), `sel=${sel} data=${pattern}`).toBe(data[sel]);
        }
      }
    }
  });

  it('demultiplexer circuit drives exactly the selected output', () => {
    for (let sw = 1; sw <= 2; sw++) {
      const n = 1 << sw;
      for (let sel = 0; sel < n; sel++) {
        for (const d of [0, 1] as Bit[]) {
          const c = demuxCircuit(toBits(sel, sw), d);
          for (let i = 0; i < n; i++) {
            expect(outValue(c, 'Y' + i), `sel=${sel} d=${d} Y${i}`).toBe(i === sel ? d : 0);
          }
        }
      }
    }
  });

  it('every node has a value, so nothing is drawn unlabelled', () => {
    const circuits = [
      fullAdderCircuit(1, 1, 1), fullSubtractorCircuit(0, 1, 1),
      comparatorCircuit(1, 0), muxCircuit(toBits(2, 2), [1, 0, 1, 1] as Bits),
      demuxCircuit(toBits(1, 2), 1),
    ];
    for (const c of circuits) {
      for (const n of c.net.nodes) expect(c.values.has(n.id), c.caption).toBe(true);
      expect(c.net.outputs.length).toBeGreaterThan(0);
    }
  });

  it('evalNetlistNodes agrees with the annotated values', () => {
    const c = fullAdderCircuit(1, 0, 1);
    const again = evalNetlistNodes(c.net, c.env);
    for (const [id, v] of c.values) expect(again.get(id)).toBe(v);
  });
});

describe('ripple cascades match the column traces', () => {
  it('adder cascade stages equal the adder trace columns', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        for (const cin of [0, 1] as Bit[]) {
          const cas = rippleCascade('add', toBits(a, 4), toBits(b, 4), cin);
          const trace = addBits(toBits(a, 4), toBits(b, 4), cin);
          expect(cas.stages).toHaveLength(4);
          cas.stages.forEach((s, i) => {
            const t = trace.columns[i]!;
            expect(s.out, `${a}+${b} col${i}`).toBe(t.out);
            expect(s.carryIn).toBe(t.carryIn);
            expect(s.carryOut).toBe(t.carryOut);
          });
          expect(cas.finalCarry).toBe(trace.carryOut);
        }
      }
    }
  });

  it('subtractor cascade stages equal the subtractor trace columns', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        const cas = rippleCascade('sub', toBits(a, 4), toBits(b, 4), 0);
        const trace = subBits(toBits(a, 4), toBits(b, 4));
        cas.stages.forEach((s, i) => {
          const t = trace.columns[i]!;
          expect(s.out, `${a}-${b} col${i}`).toBe(t.out);
          expect(s.carryOut).toBe(t.carryOut);
        });
        expect(cas.finalCarry).toBe(trace.borrowOut);
      }
    }
  });

  it('each stage circuit reproduces its cascade stage', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        const cas = rippleCascade('add', toBits(a, 4), toBits(b, 4), 0);
        for (const s of cas.stages) {
          const c = fullAdderCircuit(s.a, s.b, s.carryIn);
          expect(outValue(c, 'S'), `${a}+${b} stage ${s.index}`).toBe(s.out);
          expect(outValue(c, 'Cout')).toBe(s.carryOut);
        }
      }
    }
  });
});
