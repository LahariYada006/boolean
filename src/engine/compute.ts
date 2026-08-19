/**
 * compute.ts — worked solutions for actual input values.
 *
 * The rest of the engine answers "what is the general expression for this
 * block". This module answers "given A = 1011 and B = 0110, what happens,
 * column by column, and why". Every carry and borrow is recorded, so the trace
 * can be read the way the working would be written out by hand.
 *
 * Pure: no React, no DOM. Every trace is checked against ordinary integer
 * arithmetic in the tests, so a wrong trace cannot pass silently.
 *
 * BIT ORDER. A `Bits` array is stored MSB first, matching how a number is
 * written and how `vars` works everywhere else. Column indices in the traces
 * count from the LSB (column 0 is the rightmost, least significant), because
 * that is the order addition and subtraction actually proceed in.
 */

export type Bit = 0 | 1;
export type Bits = Bit[];              // MSB first

/* -------------------------------------------------------------- conversions */

/** Unsigned value of a bit pattern. */
export const toInt = (bits: Bits): number =>
  bits.reduce<number>((acc, b) => acc * 2 + b, 0);

/** `n` as `width` bits, MSB first. Values that do not fit are truncated. */
export const toBits = (n: number, width: number): Bits =>
  Array.from({ length: width }, (_, i) => ((n >> (width - 1 - i)) & 1) as Bit);

export const bitsToString = (bits: Bits): string => bits.join('');

/** Column c counted from the LSB, for a pattern stored MSB first. */
export const atColumn = (bits: Bits, c: number): Bit => bits[bits.length - 1 - c] ?? 0;

/** Two's complement of a pattern, at the same width. */
export const twosComplement = (bits: Bits): Bits => {
  const width = bits.length;
  return toBits((~toInt(bits) + 1) & ((1 << width) - 1), width);
};

export const onesComplement = (bits: Bits): Bits =>
  bits.map((b) => (b ? 0 : 1)) as Bits;

/* ------------------------------------------------------------------- shared */

/** One column of a ripple operation, as it would be written out by hand. */
export interface Column {
  /** 0 is the least significant column. */
  index: number;
  a: Bit;
  b: Bit;
  /** carry in for addition, borrow in for subtraction */
  carryIn: Bit;
  /** sum bit or difference bit */
  out: Bit;
  /** carry out for addition, borrow out for subtraction */
  carryOut: Bit;
  /** The line of reasoning for this column. */
  note: string;
}

export interface WorkedStep {
  title: string;
  detail: string;
  /** Optional monospaced figure — a column layout, partial products, etc. */
  figure?: string;
}

/* ------------------------------------------------------------------ addition */

export interface AddResult {
  kind: 'add';
  width: number;
  a: Bits;
  b: Bits;
  carryIn: Bit;
  /** Sum at the operand width. */
  sum: Bits;
  /** Carry out of the most significant column. */
  carryOut: Bit;
  /** Sum including the carry, so it is always exact. */
  full: Bits;
  columns: Column[];
  /** Carries as they would be written above the columns, MSB first. */
  carryRow: Bits;
  overflow: boolean;
  steps: WorkedStep[];
  check: { a: number; b: number; carryIn: number; result: number };
}

/**
 * Ripple-carry addition. Each column is one full adder:
 *   S = A ⊕ B ⊕ Cin,  Cout = A·B + A·Cin + B·Cin
 * The carry out of a column is the carry in of the next, which is exactly what
 * makes the delay of a ripple-carry adder grow with the width.
 */
export function addBits(a: Bits, b: Bits, carryIn: Bit = 0): AddResult {
  const width = Math.max(a.length, b.length);
  const A = toBits(toInt(a), width);
  const B = toBits(toInt(b), width);
  const columns: Column[] = [];
  const sumBits: Bit[] = [];
  const carries: Bit[] = [];

  let carry: Bit = carryIn;
  for (let c = 0; c < width; c++) {
    const x = atColumn(A, c), y = atColumn(B, c), cin = carry;
    const total = x + y + cin;
    const out = (total & 1) as Bit;
    const cout = (total >= 2 ? 1 : 0) as Bit;
    columns.push({
      index: c, a: x, b: y, carryIn: cin, out, carryOut: cout,
      note: `${x} + ${y} + ${cin} = ${total}, so the sum bit is ${out}` +
        (cout ? ` and 1 carries into column ${c + 1}` : ' with no carry out'),
    });
    sumBits.unshift(out);
    carries.unshift(cin);
    carry = cout;
  }

  const sum = sumBits as Bits;
  const carryOut = carry;
  const full = [carryOut, ...sum] as Bits;
  const aVal = toInt(A), bVal = toInt(B), result = aVal + bVal + carryIn;

  const pad = (s: string) => s.padStart(width + 1, ' ');
  const figure = [
    `carry  ${pad([carryOut, ...carries].slice(1).join(''))}${carryOut ? '' : ''}`,
    `       ${pad(bitsToString(A))}`,
    `   +   ${pad(bitsToString(B))}`,
    `       ${'-'.repeat(width + 1)}`,
    `       ${pad((carryOut ? '1' : ' ') + bitsToString(sum))}`,
  ].join('\n');

  return {
    kind: 'add', width, a: A, b: B, carryIn, sum, carryOut, full, columns,
    carryRow: carries as Bits,
    overflow: carryOut === 1,
    check: { a: aVal, b: bVal, carryIn, result },
    steps: [
      {
        title: 'Line the operands up by column',
        detail: `${bitsToString(A)} is ${aVal}, ${bitsToString(B)} is ${bVal}. Addition proceeds from the least significant column on the right.`,
        figure,
      },
      {
        title: 'Add each column with a full adder',
        detail: `Every column takes three inputs — the two operand bits and the carry in — and produces a sum bit and a carry out. That is exactly the full adder: S = A ⊕ B ⊕ Cin and Cout = A·B + A·Cin + B·Cin.`,
      },
      {
        title: 'Ripple the carry',
        detail: `The carry out of each column becomes the carry in of the next, so column ${width - 1} cannot settle until every column below it has. This is why ripple-carry delay grows with the width.`,
      },
      {
        title: carryOut ? 'The result overflows the operand width' : 'Read off the result',
        detail: carryOut
          ? `The most significant column carries out, so ${aVal} + ${bVal}${carryIn ? ' + 1' : ''} = ${result} needs ${width + 1} bits: ${bitsToString(full)}. At ${width} bits the answer wraps to ${toInt(sum)}.`
          : `${aVal} + ${bVal}${carryIn ? ' + 1' : ''} = ${result}, which is ${bitsToString(sum)} — it fits in ${width} bits with no carry out.`,
      },
    ],
  };
}

/* ---------------------------------------------------------------- subtraction */

export interface SubResult {
  kind: 'sub';
  width: number;
  a: Bits;
  b: Bits;
  borrowIn: Bit;
  difference: Bits;
  /** 1 means the subtraction needed a borrow beyond the MSB, so A < B. */
  borrowOut: Bit;
  columns: Column[];
  borrowRow: Bits;
  negative: boolean;
  /** The same subtraction done as A + two's complement of B. */
  viaComplement: {
    onesComplement: Bits;
    twosComplement: Bits;
    addition: AddResult;
    note: string;
    /**
     * True when B = 0, where the carry-out rule breaks down: the two's
     * complement of zero is zero at any width, so no carry is generated even
     * though the result is non-negative. The difference bits are still right.
     */
    carryRuleException: boolean;
  };
  steps: WorkedStep[];
  check: { a: number; b: number; result: number };
}

/**
 * Borrow-method subtraction. Each column is one full subtractor:
 *   D = A ⊕ B ⊕ Bin,  Bout = A'·B + A'·Bin + B·Bin
 * Note the asymmetry with the adder: the difference bit is the same XOR, but
 * the borrow expression uses A complemented, because a borrow is generated when
 * the top bit is the smaller one.
 *
 * The same result is also produced as A + (two's complement of B), and both are
 * shown — the complement method is what real hardware does, since it reuses the
 * adder instead of needing separate subtractor logic.
 */
export function subBits(a: Bits, b: Bits, borrowIn: Bit = 0): SubResult {
  const width = Math.max(a.length, b.length);
  const A = toBits(toInt(a), width);
  const B = toBits(toInt(b), width);
  const columns: Column[] = [];
  const diffBits: Bit[] = [];
  const borrows: Bit[] = [];

  let borrow: Bit = borrowIn;
  for (let c = 0; c < width; c++) {
    const x = atColumn(A, c), y = atColumn(B, c), bin = borrow;
    const total = x - y - bin;
    const out = (total & 1) as Bit;
    const bout = (total < 0 ? 1 : 0) as Bit;
    columns.push({
      index: c, a: x, b: y, carryIn: bin, out, carryOut: bout,
      note: bout
        ? `${x} − ${y} − ${bin} is negative, so borrow 1 from column ${c + 1}: 2 + ${x} − ${y} − ${bin} = ${out}`
        : `${x} − ${y} − ${bin} = ${out}, no borrow needed`,
    });
    diffBits.unshift(out);
    borrows.unshift(bin);
    borrow = bout;
  }

  const difference = diffBits as Bits;
  const borrowOut = borrow;
  const aVal = toInt(A), bVal = toInt(B), result = aVal - bVal - borrowIn;

  const ones = onesComplement(B);
  const twos = twosComplement(B);
  const viaAdd = addBits(A, twos, 0);

  const pad = (s: string) => s.padStart(width + 1, ' ');
  const figure = [
    `borrow ${pad(borrows.join(''))}`,
    `       ${pad(bitsToString(A))}`,
    `   −   ${pad(bitsToString(B))}`,
    `       ${'-'.repeat(width + 1)}`,
    `       ${pad(bitsToString(difference))}`,
  ].join('\n');

  return {
    kind: 'sub', width, a: A, b: B, borrowIn, difference, borrowOut, columns,
    borrowRow: borrows as Bits,
    negative: borrowOut === 1,
    viaComplement: {
      onesComplement: ones,
      twosComplement: twos,
      addition: viaAdd,
      carryRuleException: bVal === 0,
      note: bVal === 0
        ? `Subtracting zero is the one case where the carry-out rule breaks down. The two's complement of 0 is 0 at any width — negating it needs 2^${width}, which does not fit — so the addition generates no carry even though the result is non-negative. The difference bits ${bitsToString(viaAdd.sum)} = ${result} are still correct; only the carry signal is misleading, which is why hardware detects A ≥ B this way only when B ≠ 0, or handles zero separately.`
        : borrowOut
          ? `The addition produces no carry out, which signals that the result is negative. ${bitsToString(viaAdd.sum)} is the two's complement representation of ${result}.`
          : `The addition carries out of the most significant column, which signals a non-negative result. Discard that carry and the answer is ${bitsToString(viaAdd.sum)} = ${result}.`,
    },
    check: { a: aVal, b: bVal, result },
    steps: [
      {
        title: 'Line the operands up by column',
        detail: `${bitsToString(A)} is ${aVal}, ${bitsToString(B)} is ${bVal}. Subtraction proceeds from the least significant column, borrowing leftward when a column would go negative.`,
        figure,
      },
      {
        title: 'Subtract each column with a full subtractor',
        detail: `Each column takes the two operand bits and a borrow in, producing a difference bit and a borrow out: D = A ⊕ B ⊕ Bin and Bout = A′·B + A′·Bin + B·Bin. The difference is the same XOR as the adder's sum, but the borrow uses A complemented — a borrow is generated when the top bit is the smaller one.`,
      },
      {
        title: borrowOut ? 'A borrow escapes the most significant column' : 'No borrow escapes',
        detail: borrowOut
          ? `The final borrow out is 1, which means A < B. The bits ${bitsToString(difference)} are the result modulo 2^${width}; the true answer is ${result}.`
          : `The final borrow out is 0, so A ≥ B and ${bitsToString(difference)} = ${result} is the answer directly.`,
      },
      {
        title: 'The same subtraction by two\'s complement',
        detail: `Real hardware subtracts by adding. Complement every bit of B to get ${bitsToString(ones)}, add 1 to get ${bitsToString(twos)}, then add that to A. ${bVal === 0 ? 'Note the exception: the two\'s complement of zero is zero, so no carry is produced here even though the result is non-negative.' : borrowOut ? 'No carry out means the result is negative.' : 'A carry out means the result is non-negative, and the carry is discarded.'} This is why one adder plus a row of XOR gates can do both operations.`,
        figure: [
          `      ${bitsToString(B)}   B`,
          `      ${bitsToString(ones)}   ones' complement`,
          `    + ${'1'.padStart(width, ' ')}   add one`,
          `      ${'-'.repeat(width)}`,
          `      ${bitsToString(twos)}   two's complement`,
          ``,
          `      ${bitsToString(A)}   A`,
          `    + ${bitsToString(twos)}`,
          `      ${'-'.repeat(width)}`,
          `    ${viaAdd.carryOut}·${bitsToString(viaAdd.sum)}   ${viaAdd.carryOut ? 'carry out discarded' : 'no carry out'}`,
        ].join('\n'),
      },
    ],
  };
}

/* -------------------------------------------------------------- multiplication */

export interface PartialProduct {
  /** Which bit of the multiplier produced this row. */
  index: number;
  multiplierBit: Bit;
  /** The row as written in the long multiplication, already shifted. */
  row: Bits;
  note: string;
}

export interface MulResult {
  kind: 'mul';
  width: number;
  a: Bits;
  b: Bits;
  product: Bits;
  partials: PartialProduct[];
  /** Running totals as the partial products are accumulated. */
  accumulation: { after: number; total: Bits; addition?: AddResult }[];
  steps: WorkedStep[];
  check: { a: number; b: number; result: number };
}

/**
 * Long multiplication, the shift-and-add way.
 *
 * Multiplying two single bits is exactly AND, so each partial product row is
 * the multiplicand ANDed with one multiplier bit, shifted left by that bit's
 * position. Summing the rows gives the product. An array multiplier is this
 * picture built directly in hardware: n² AND gates feeding a triangle of adders.
 */
export function mulBits(a: Bits, b: Bits): MulResult {
  const width = Math.max(a.length, b.length);
  const outWidth = width * 2;
  const A = toBits(toInt(a), width);
  const B = toBits(toInt(b), width);
  const aVal = toInt(A), bVal = toInt(B);

  const partials: PartialProduct[] = [];
  for (let j = 0; j < width; j++) {
    const bit = atColumn(B, j);
    const row = toBits(bit ? (aVal << j) : 0, outWidth);
    partials.push({
      index: j,
      multiplierBit: bit,
      row,
      note: bit
        ? `B bit ${j} is 1, so this row is A shifted left ${j} place${j === 1 ? '' : 's'}: ${bitsToString(row)}`
        : `B bit ${j} is 0, so this row is all zeros — an AND with 0`,
    });
  }

  const accumulation: MulResult['accumulation'] = [];
  let running = toBits(0, outWidth);
  for (const p of partials) {
    const addition = addBits(running, p.row, 0);
    running = addition.sum;
    accumulation.push({ after: p.index, total: running, addition });
  }

  const product = toBits(aVal * bVal, outWidth);

  const figure = [
    `${bitsToString(A).padStart(outWidth, ' ')}   A = ${aVal}`,
    `${('×  ' + bitsToString(B)).padStart(outWidth + 3, ' ')}   B = ${bVal}`,
    `${'-'.repeat(outWidth + 3)}`,
    ...partials.map((p) => `${bitsToString(p.row)}   ${p.multiplierBit ? `A << ${p.index}` : 'zero row'}`),
    `${'-'.repeat(outWidth + 3)}`,
    `${bitsToString(product)}   = ${aVal * bVal}`,
  ].join('\n');

  return {
    kind: 'mul', width, a: A, b: B, product, partials, accumulation,
    check: { a: aVal, b: bVal, result: aVal * bVal },
    steps: [
      {
        title: 'Write out the long multiplication',
        detail: `${bitsToString(A)} is ${aVal} and ${bitsToString(B)} is ${bVal}. One row per bit of B, each shifted to line up with that bit's column.`,
        figure,
      },
      {
        title: 'Each partial product is a single AND',
        detail: `Multiplying two single bits is the AND function, so row j is A ANDed with bit j of B. Where the multiplier bit is 0 the whole row is zero and contributes nothing. That is why an n×n array multiplier needs exactly n² AND gates.`,
      },
      {
        title: 'Add the rows',
        detail: `The shifted rows are summed with ordinary binary addition, carrying between columns as usual. In hardware this is the triangular array of half and full adders below the AND gates.`,
      },
      {
        title: 'Read the product',
        detail: `${aVal} × ${bVal} = ${aVal * bVal}, which is ${bitsToString(product)}. Two ${width}-bit operands always fit in ${outWidth} bits, since the largest possible product is (2^${width} − 1)² < 2^${outWidth}.`,
      },
    ],
  };
}

/* ------------------------------------------------------------------ compare */

export interface CompareResult {
  kind: 'cmp';
  width: number;
  a: Bits;
  b: Bits;
  greater: Bit;
  equal: Bit;
  less: Bit;
  /** Columns from the MOST significant down, which is the order comparison goes. */
  columns: {
    index: number;
    a: Bit;
    b: Bit;
    /** 'decides' when this column settles the answer, 'tie' when it passes on. */
    verdict: 'greater' | 'less' | 'tie';
    decisive: boolean;
    note: string;
  }[];
  steps: WorkedStep[];
  check: { a: number; b: number; relation: '>' | '=' | '<' };
}

/**
 * Magnitude comparison, most significant bit first.
 *
 * Comparison is not a ripple like addition — it short-circuits. The first
 * column where the bits differ decides the whole answer, and every column below
 * it is irrelevant. Only if every column ties are the numbers equal. That is
 * why a comparator cascades as "equal so far AND this column decides".
 */
export function compareBits(a: Bits, b: Bits): CompareResult {
  const width = Math.max(a.length, b.length);
  const A = toBits(toInt(a), width);
  const B = toBits(toInt(b), width);
  const aVal = toInt(A), bVal = toInt(B);

  const columns: CompareResult['columns'] = [];
  let decided = false;
  for (let i = 0; i < width; i++) {
    const pos = width - 1 - i;              // bit position, MSB first
    const x = A[i]!, y = B[i]!;
    const verdict = x === y ? 'tie' : x > y ? 'greater' : 'less';
    const decisive = !decided && verdict !== 'tie';
    columns.push({
      index: pos, a: x, b: y, verdict, decisive,
      note: decided
        ? 'not reached — the answer was already decided in a higher column'
        : verdict === 'tie'
          ? `bit ${pos} matches, so the comparison passes down to bit ${pos - 1}`
          : `bit ${pos} is the first difference: A has ${x} and B has ${y}, so A ${verdict === 'greater' ? '>' : '<'} B and no lower bit matters`,
    });
    if (decisive) decided = true;
  }

  const greater = (aVal > bVal ? 1 : 0) as Bit;
  const equal = (aVal === bVal ? 1 : 0) as Bit;
  const less = (aVal < bVal ? 1 : 0) as Bit;
  const relation = aVal > bVal ? '>' : aVal === bVal ? '=' : '<';
  const decider = columns.find((c) => c.decisive);

  return {
    kind: 'cmp', width, a: A, b: B, greater, equal, less, columns,
    check: { a: aVal, b: bVal, relation },
    steps: [
      {
        title: 'Start from the most significant bit',
        detail: `${bitsToString(A)} is ${aVal}, ${bitsToString(B)} is ${bVal}. Unlike addition, comparison works from the left: the highest bit carries the most weight, so it is decided first.`,
        figure: [
          `bit    ${Array.from({ length: width }, (_, i) => width - 1 - i).join('')}`,
          `A      ${bitsToString(A)}`,
          `B      ${bitsToString(B)}`,
          `       ${columns.map((c) => (c.decisive ? '^' : c.verdict === 'tie' ? '=' : '.')).join('')}`,
        ].join('\n'),
      },
      {
        title: 'Walk down until the bits differ',
        detail: decider
          ? `Bits ${width - 1} down to ${decider.index + 1} all match. At bit ${decider.index} they differ — A has ${decider.a}, B has ${decider.b} — and that settles it. Every bit below is irrelevant, which is why comparison short-circuits instead of rippling.`
          : `Every bit matches, so the numbers are equal. Equality is the only relation that needs all ${width} columns checked.`,
      },
      {
        title: 'How the gates express this',
        detail: `Equality is the AND of the bitwise XNORs: all ${width} positions must match. The inequality outputs use the recursive form — A > B if the top bits give A > B, or if the top bits are equal and the rest gives A > B. Each term is "equal in every higher bit" ANDed with "this bit decides".`,
        figure: width === 1
          ? "A>B = A·B'\nA=B = A ⊙ B\nA<B = A'·B"
          : `A=B = ${Array.from({ length: width }, (_, i) => `(A${width - 1 - i} ⊙ B${width - 1 - i})`).join('·')}\nA>B = ${Array.from({ length: width }, (_, i) => {
              const p = width - 1 - i;
              const higher = Array.from({ length: i }, (_, k) => `(A${width - 1 - k} ⊙ B${width - 1 - k})`).join('·');
              return (higher ? higher + '·' : '') + `A${p}·B${p}′`;
            }).join(' + ')}`,
      },
      {
        title: 'Read the flags',
        detail: `A ${relation} B, so the outputs are A>B = ${greater}, A=B = ${equal}, A<B = ${less}. Exactly one is high in every case — the three relations are mutually exclusive and cover everything, so their OR is always 1. That is a useful check on any comparator table.`,
      },
    ],
  };
}

/* ------------------------------------------------------------------ mux/demux */

export interface MuxResult {
  kind: 'mux';
  selectWidth: number;
  select: Bits;
  selectValue: number;
  data: Bits;
  output: Bit;
  rows: { index: number; value: Bit; selected: boolean; note: string }[];
  steps: WorkedStep[];
}

/**
 * Multiplexer. `data` is given with input 0 first, which is the order the
 * inputs are labelled; the select value indexes it directly.
 */
export function muxSelect(select: Bits, data: Bits): MuxResult {
  const selectWidth = select.length;
  const n = 1 << selectWidth;
  const padded = Array.from({ length: n }, (_, i) => data[i] ?? 0) as Bits;
  const selectValue = toInt(select);
  const output = padded[selectValue] ?? 0;

  const rows = padded.map((value, index) => ({
    index,
    value,
    selected: index === selectValue,
    note: index === selectValue
      ? `selected — its value ${value} passes to the output`
      : `blocked, because the select condition for I${index} is 0`,
  }));

  const term = (i: number): string =>
    Array.from({ length: selectWidth }, (_, k) => {
      const bit = (i >> (selectWidth - 1 - k)) & 1;
      return `S${selectWidth - 1 - k}${bit ? '' : '′'}`;
    }).join('·');

  return {
    kind: 'mux', selectWidth, select, selectValue, data: padded, output, rows,
    steps: [
      {
        title: 'Decode the select lines',
        detail: `The select input is ${bitsToString(select)}, which is ${selectValue} in decimal. That picks data input I${selectValue}.`,
      },
      {
        title: 'Only one AND gate is enabled',
        detail: `Each data input has one AND gate gated by its own select condition. Here only ${term(selectValue)} is true, so only the I${selectValue} gate can pass a value; every other gate outputs 0 regardless of its data input.`,
      },
      {
        title: 'The OR gate collects the result',
        detail: `All the gated terms are ORed together. Since every term but one is 0, the output is simply the value of I${selectValue}, which is ${output}.`,
        figure: `Y = ${Array.from({ length: n }, (_, i) => `${term(i)}·I${i}`).join(' + ')}`,
      },
      {
        title: 'Read the output',
        detail: `Y = ${output}. Changing any input other than I${selectValue} would leave the output unchanged while the select lines hold ${bitsToString(select)}.`,
      },
    ],
  };
}

export interface DemuxResult {
  kind: 'demux';
  selectWidth: number;
  select: Bits;
  selectValue: number;
  data: Bit;
  outputs: Bits;
  rows: { index: number; value: Bit; selected: boolean; note: string }[];
  steps: WorkedStep[];
}

/** Demultiplexer. Outputs are returned with Y0 first. */
export function demuxRoute(select: Bits, data: Bit): DemuxResult {
  const selectWidth = select.length;
  const n = 1 << selectWidth;
  const selectValue = toInt(select);
  const outputs = Array.from({ length: n },
    (_, i) => (i === selectValue ? data : 0)) as Bits;

  const rows = outputs.map((value, index) => ({
    index,
    value,
    selected: index === selectValue,
    note: index === selectValue
      ? `active — the data input ${data} is routed here`
      : 'held at 0, because its select condition is false',
  }));

  const term = (i: number): string =>
    Array.from({ length: selectWidth }, (_, k) => {
      const bit = (i >> (selectWidth - 1 - k)) & 1;
      return `S${selectWidth - 1 - k}${bit ? '' : '′'}`;
    }).join('·');

  return {
    kind: 'demux', selectWidth, select, selectValue, data, outputs, rows,
    steps: [
      {
        title: 'Decode the select lines',
        detail: `The select input is ${bitsToString(select)}, which is ${selectValue}. That chooses output Y${selectValue}.`,
      },
      {
        title: 'One AND gate per output',
        detail: `Each output is the data line ANDed with that output's select condition. Only ${term(selectValue)} is true here, so only Y${selectValue} can go high.`,
        figure: Array.from({ length: n }, (_, i) => `Y${i} = ${term(i)}·D`).join('\n'),
      },
      {
        title: 'Route the data',
        detail: data
          ? `D is 1, so Y${selectValue} goes to 1 and every other output stays at 0.`
          : `D is 0, so every output is 0 — including the selected one. A demultiplexer can only route the value it is given.`,
      },
      {
        title: 'Note the relationship to a decoder',
        detail: `Tie D high and the outputs become the four minterms of the select lines — that is a ${selectWidth}-to-${n} decoder. The same silicon is sold as both, with D acting as the enable.`,
      },
    ],
  };
}

/* --------------------------------------------------------------------- index */

export type ComputeOp = 'add' | 'sub' | 'mul' | 'cmp' | 'mux' | 'demux';

export const COMPUTE_OPS: { op: ComputeOp; label: string; blurb: string }[] = [
  { op: 'add', label: 'Adder', blurb: 'A + B with the carry chain shown column by column' },
  { op: 'sub', label: 'Subtractor', blurb: 'A − B by borrows, and again by two\'s complement' },
  { op: 'mul', label: 'Multiplier', blurb: 'A × B as shifted partial products, then summed' },
  { op: 'cmp', label: 'Comparator', blurb: 'A against B, most significant bit first' },
  { op: 'mux', label: 'Multiplexer', blurb: 'One of 2ⁿ data inputs chosen by the select lines' },
  { op: 'demux', label: 'Demultiplexer', blurb: 'One data line routed to one of 2ⁿ outputs' },
];
