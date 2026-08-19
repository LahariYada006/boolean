/**
 * petrick.ts
 */

function absorb(products: bigint[]): bigint[] {
  const out: bigint[] = [];
  outer: for (const p of products) {
    for (let k = 0; k < out.length; k++) {
      if ((out[k]! & p) === out[k]) continue outer;     // p is a superset -> drop
      if ((out[k]! & p) === p) { out.splice(k, 1); k--; } // out[k] superset -> drop it
    }
    out.push(p);
  }
  return out;
}

export function petrick(sums: number[][]): bigint[] {
  if (sums.length === 0) return [0n];
  let products: bigint[] = [0n];
  for (const sum of sums) {
    const next: bigint[] = [];
    for (const p of products) for (const idx of sum) next.push(p | (1n << BigInt(idx)));
    products = absorb(next);
    if (products.length > 20000) products = products.slice(0, 20000); // safety valve
  }
  return products;
}
