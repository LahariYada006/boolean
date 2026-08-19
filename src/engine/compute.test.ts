import { describe, expect, it } from 'vitest';
import {
  type Bit, type Bits,
  addBits, subBits, mulBits, compareBits, muxSelect, demuxRoute,
  toBits, toInt, bitsToString, twosComplement, onesComplement, atColumn,
} from './index';

/**
 * Every trace is checked against ordinary integer arithmetic, exhaustively
 * where the input space allows. A worked solution that reads plausibly but
 * computes the wrong thing is worse than no worked solution at all.
 */

describe('bit conversions', () => {
  it('round-trips through toBits and toInt', () => {
    for (let w = 1; w <= 8; w++) {
      for (let n = 0; n < (1 << w); n++) expect(toInt(toBits(n, w))).toBe(n);
    }
  });

  it('stores MSB first and indexes columns from the LSB', () => {
    const b = toBits(0b1011, 4);
    expect(bitsToString(b)).toBe('1011');
    expect(atColumn(b, 0)).toBe(1);      // LSB
    expect(atColumn(b, 3)).toBe(1);      // MSB
    expect(atColumn(b, 2)).toBe(0);
  });

  it("computes ones' and two's complement", () => {
    expect(bitsToString(onesComplement(toBits(0b0110, 4)))).toBe('1001');
    expect(bitsToString(twosComplement(toBits(0b0110, 4)))).toBe('1010');
    expect(bitsToString(twosComplement(toBits(0, 4)))).toBe('0000');   // wraps
  });
});

describe('adder', () => {
  it('matches integer addition for every 4-bit pair and carry', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        for (const cin of [0, 1] as Bit[]) {
          const r = addBits(toBits(a, 4), toBits(b, 4), cin);
          const total = a + b + cin;
          expect(toInt(r.full), `${a}+${b}+${cin}`).toBe(total);
          expect(toInt(r.sum)).toBe(total & 15);
          expect(r.carryOut).toBe(total >= 16 ? 1 : 0);
          expect(r.check.result).toBe(total);
        }
      }
    }
  });

  it('records one column per bit, LSB first, with the carry rippling', () => {
    const r = addBits(toBits(0b0111, 4), toBits(0b0011, 4));
    expect(r.columns).toHaveLength(4);
    expect(r.columns.map((c) => c.index)).toEqual([0, 1, 2, 3]);
    // each column's carry out is the next column's carry in
    for (let i = 0; i < r.columns.length - 1; i++) {
      expect(r.columns[i]!.carryOut).toBe(r.columns[i + 1]!.carryIn);
    }
    expect(bitsToString(r.sum)).toBe('1010');     // 7 + 3 = 10
    expect(r.carryOut).toBe(0);
  });

  it('every column obeys the full adder equations', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        for (const c of addBits(toBits(a, 4), toBits(b, 4)).columns) {
          expect(c.out).toBe((c.a ^ c.b ^ c.carryIn) as Bit);
          const maj = (c.a & c.b) | (c.a & c.carryIn) | (c.b & c.carryIn);
          expect(c.carryOut).toBe(maj as Bit);
        }
      }
    }
  });

  it('flags overflow past the operand width', () => {
    const r = addBits(toBits(0b1111, 4), toBits(0b0001, 4));
    expect(r.overflow).toBe(true);
    expect(r.carryOut).toBe(1);
    expect(bitsToString(r.sum)).toBe('0000');
    expect(bitsToString(r.full)).toBe('10000');
    expect(r.steps.some((s) => /overflow/i.test(s.title))).toBe(true);
  });
});

describe('subtractor', () => {
  it('matches integer subtraction for every 4-bit pair', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        const r = subBits(toBits(a, 4), toBits(b, 4));
        expect(toInt(r.difference), `${a}-${b}`).toBe(((a - b) % 16 + 16) % 16);
        expect(r.borrowOut).toBe(a < b ? 1 : 0);
        expect(r.negative).toBe(a < b);
        expect(r.check.result).toBe(a - b);
      }
    }
  });

  it('every column obeys the full subtractor equations', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        for (const c of subBits(toBits(a, 4), toBits(b, 4)).columns) {
          expect(c.out).toBe((c.a ^ c.b ^ c.carryIn) as Bit);
          const notA = (c.a ? 0 : 1) as Bit;
          const bout = (notA & c.b) | (notA & c.carryIn) | (c.b & c.carryIn);
          expect(c.carryOut).toBe(bout as Bit);
        }
      }
    }
  });

  it("the two's complement route gives the same bits as the borrow route", () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        const r = subBits(toBits(a, 4), toBits(b, 4));
        expect(bitsToString(r.viaComplement.addition.sum), `${a}-${b}`)
          .toBe(bitsToString(r.difference));
        // The carry out of the complement addition is the inverse of the
        // borrow — except when B = 0, where two's complement wraps to zero and
        // no carry is produced. The module flags that case explicitly.
        if (b === 0) {
          expect(r.viaComplement.carryRuleException).toBe(true);
          expect(r.viaComplement.addition.carryOut).toBe(0);
        } else {
          expect(r.viaComplement.carryRuleException).toBe(false);
          expect(r.viaComplement.addition.carryOut).toBe(r.borrowOut ? 0 : 1);
        }
      }
    }
  });

  it('borrows ripple leftward', () => {
    const r = subBits(toBits(0b1000, 4), toBits(0b0001, 4));    // 8 - 1 = 7
    expect(bitsToString(r.difference)).toBe('0111');
    expect(r.borrowOut).toBe(0);
    for (let i = 0; i < r.columns.length - 1; i++) {
      expect(r.columns[i]!.carryOut).toBe(r.columns[i + 1]!.carryIn);
    }
    // the low three columns each needed a borrow
    expect(r.columns.slice(0, 3).every((c) => c.carryOut === 1)).toBe(true);
  });

  it("flags the B = 0 case where the carry-out rule breaks down", () => {
    const r = subBits(toBits(9, 4), toBits(0, 4));
    expect(r.viaComplement.carryRuleException).toBe(true);
    expect(bitsToString(r.difference)).toBe('1001');          // still correct
    expect(r.borrowOut).toBe(0);
    expect(r.viaComplement.note).toMatch(/breaks down/);
  });

  it('reports A < B rather than silently wrapping', () => {
    const r = subBits(toBits(3, 4), toBits(5, 4));
    expect(r.negative).toBe(true);
    expect(r.check.result).toBe(-2);
    expect(toInt(r.difference)).toBe(14);            // 2's complement of -2
    expect(r.steps.some((s) => /borrow escapes/i.test(s.title))).toBe(true);
  });
});

describe('multiplier', () => {
  it('matches integer multiplication for every 4-bit pair', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        const r = mulBits(toBits(a, 4), toBits(b, 4));
        expect(toInt(r.product), `${a}*${b}`).toBe(a * b);
        expect(r.check.result).toBe(a * b);
      }
    }
  });

  it('produces one partial product per multiplier bit, correctly shifted', () => {
    const r = mulBits(toBits(0b1011, 4), toBits(0b0110, 4));   // 11 * 6 = 66
    expect(r.partials).toHaveLength(4);
    expect(toInt(r.product)).toBe(66);
    r.partials.forEach((p, j) => {
      expect(p.index).toBe(j);
      expect(toInt(p.row)).toBe(p.multiplierBit ? 11 << j : 0);
    });
  });

  it('the partial products sum to the product', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        const r = mulBits(toBits(a, 4), toBits(b, 4));
        const sum = r.partials.reduce((acc, p) => acc + toInt(p.row), 0);
        expect(sum, `${a}*${b}`).toBe(a * b);
        // the running accumulation ends at the product
        expect(toInt(r.accumulation[r.accumulation.length - 1]!.total)).toBe(a * b);
      }
    }
  });

  it('a zero multiplier bit gives a zero row', () => {
    const r = mulBits(toBits(0b1111, 4), toBits(0b0101, 4));
    expect(toInt(r.partials[1]!.row)).toBe(0);
    expect(r.partials[1]!.note).toMatch(/zero|0/);
  });
});

describe('multiplexer', () => {
  it('routes the selected input for every select value and data pattern', () => {
    for (let sw = 1; sw <= 3; sw++) {
      const n = 1 << sw;
      for (let sel = 0; sel < n; sel++) {
        for (let pattern = 0; pattern < (1 << n); pattern++) {
          const data = Array.from({ length: n },
            (_, i) => ((pattern >> i) & 1) as Bit) as Bits;
          const r = muxSelect(toBits(sel, sw), data);
          expect(r.output, `sel=${sel} data=${pattern}`).toBe(data[sel]);
          expect(r.selectValue).toBe(sel);
          expect(r.rows.filter((x) => x.selected)).toHaveLength(1);
          expect(r.rows[sel]!.selected).toBe(true);
        }
      }
    }
  });

  it('ignores every input but the selected one', () => {
    const a = muxSelect(toBits(1, 2), [0, 1, 0, 0] as Bits);
    const b = muxSelect(toBits(1, 2), [1, 1, 1, 1] as Bits);
    expect(a.output).toBe(b.output);      // only I1 matters, and it is 1 in both
  });
});

describe('demultiplexer', () => {
  it('routes the data line to exactly the selected output', () => {
    for (let sw = 1; sw <= 3; sw++) {
      const n = 1 << sw;
      for (let sel = 0; sel < n; sel++) {
        for (const d of [0, 1] as Bit[]) {
          const r = demuxRoute(toBits(sel, sw), d);
          expect(r.outputs).toHaveLength(n);
          expect(r.outputs[sel], `sel=${sel} d=${d}`).toBe(d);
          const high = r.outputs.filter((x) => x === 1).length;
          expect(high).toBe(d === 1 ? 1 : 0);
        }
      }
    }
  });

  it('with the data line high it is a decoder', () => {
    for (let sel = 0; sel < 4; sel++) {
      const r = demuxRoute(toBits(sel, 2), 1);
      expect(r.outputs.map((v, i) => (v ? i : -1)).filter((i) => i >= 0)).toEqual([sel]);
    }
    expect(demuxRoute(toBits(0, 2), 1).steps.some((s) => /decoder/i.test(s.detail))).toBe(true);
  });
});

describe('worked solutions are complete', () => {
  it('every operation produces steps, and traces cite carries or borrows', () => {
    const a = toBits(0b1011, 4), b = toBits(0b0110, 4);
    const results = [
      addBits(a, b), subBits(a, b), mulBits(a, b),
      muxSelect(toBits(2, 2), [1, 0, 1, 0] as Bits), demuxRoute(toBits(2, 2), 1),
    ];
    for (const r of results) {
      expect(r.steps.length, r.kind).toBeGreaterThanOrEqual(4);
      for (const s of r.steps) {
        expect(s.title.length, r.kind).toBeGreaterThan(0);
        expect(s.detail.length, r.kind).toBeGreaterThan(20);
      }
    }
    expect(addBits(a, b).columns.every((c) => /carr/i.test(c.note) || /sum bit/.test(c.note))).toBe(true);
    expect(subBits(a, b).columns.every((c) => /borrow|−/.test(c.note))).toBe(true);
  });
});

describe('comparator', () => {
  it('matches numeric comparison for every 4-bit pair', () => {
    for (let a = 0; a < 16; a++) {
      for (let b = 0; b < 16; b++) {
        const r = compareBits(toBits(a, 4), toBits(b, 4));
        expect(r.greater, `${a}>${b}`).toBe(a > b ? 1 : 0);
        expect(r.equal).toBe(a === b ? 1 : 0);
        expect(r.less).toBe(a < b ? 1 : 0);
        expect(r.greater + r.equal + r.less).toBe(1);   // mutually exclusive
      }
    }
  });

  it('decides at the first differing bit, most significant first', () => {
    const r = compareBits(toBits(0b1011, 4), toBits(0b1101, 4));   // 11 vs 13
    expect(r.check.relation).toBe('<');
    const decisive = r.columns.filter((c) => c.decisive);
    expect(decisive).toHaveLength(1);
    expect(decisive[0]!.index).toBe(2);            // bit 3 ties, bit 2 decides
    expect(r.columns[0]!.verdict).toBe('tie');
    // columns below the decision are marked as not reached
    expect(r.columns[3]!.note).toMatch(/already decided/);
  });

  it('needs every column only when the numbers are equal', () => {
    const r = compareBits(toBits(0b0110, 4), toBits(0b0110, 4));
    expect(r.equal).toBe(1);
    expect(r.columns.every((c) => c.verdict === 'tie')).toBe(true);
    expect(r.columns.some((c) => c.decisive)).toBe(false);
  });
});
