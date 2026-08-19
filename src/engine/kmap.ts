/**
 * kmap.ts
 */
import { type Cube, type Implicant, covers } from './quineMcCluskey';

export interface KMapShape {
  sheetVars: string[];
  rowVars: string[];
  colVars: string[];
  rowCodes: number[];
  colCodes: number[];
  sheetCodes: number[];
  rowBits: number;
  colBits: number;
  sheetBitCount: number;
}

export interface KMapCell { sheet: number; row: number; col: number; m: number }

export interface KMapGroup {
  implicant: Implicant;
  cells: KMapCell[];
  wrapsHorizontally: boolean;
  wrapsVertically: boolean;
  colorIndex: number;
}

export const GRAY: Record<number, number[]> = { 1: [0, 1], 2: [0, 1, 3, 2] };

export function kmapShape(vars: string[]): KMapShape {
  const n = vars.length;
  if (n < 2 || n > 6) throw new Error('K-map supports 2 to 6 variables');
  const sheetBitCount = n <= 4 ? 0 : n - 4;
  const rest = n - sheetBitCount;                 // 2, 3 or 4
  const colBits = rest >= 3 ? 2 : 1;
  const rowBits = rest - colBits;
  const sheetVars = vars.slice(0, sheetBitCount);
  const rowVars = vars.slice(sheetBitCount, sheetBitCount + rowBits);
  const colVars = vars.slice(sheetBitCount + rowBits);
  const rowCodes = GRAY[rowBits]!, colCodes = GRAY[colBits]!;
  const sheetCodes = sheetBitCount === 0 ? [0] : GRAY[sheetBitCount]!;
  return { sheetVars, rowVars, colVars, rowCodes, colCodes, sheetCodes, rowBits, colBits, sheetBitCount };
}

export const kmapMinterm = (shape: KMapShape, sheet: number, row: number, col: number): number =>
  (shape.sheetCodes[sheet]! << (shape.rowBits + shape.colBits)) |
  (shape.rowCodes[row]! << shape.colBits) | shape.colCodes[col]!;

/** Display coordinates for every cell of an implicant, per sheet. */
export function kmapCellsOf(shape: KMapShape, imp: Cube): KMapCell[] {
  const cells: KMapCell[] = [];
  for (let s = 0; s < shape.sheetCodes.length; s++)
    for (let r = 0; r < shape.rowCodes.length; r++)
      for (let c = 0; c < shape.colCodes.length; c++) {
        const m = kmapMinterm(shape, s, r, c);
        if (covers(imp, m)) cells.push({ sheet: s, row: r, col: c, m });
      }
  return cells;
}

export function kmapGroups(shape: KMapShape, cover: Implicant[]): KMapGroup[] {
  return cover.map((implicant, colorIndex) => {
    const cells = kmapCellsOf(shape, implicant);
    const cols = new Set(cells.map((c) => c.col));
    const rows = new Set(cells.map((c) => c.row));
    const nc = shape.colCodes.length, nr = shape.rowCodes.length;
    return {
      implicant,
      cells,
      wrapsHorizontally: nc > 2 && cols.has(0) && cols.has(nc - 1) && cols.size < nc,
      wrapsVertically: nr > 2 && rows.has(0) && rows.has(nr - 1) && rows.size < nr,
      colorIndex,
    };
  });
}
