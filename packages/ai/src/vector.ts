/** Vectors are stored L2-normalized as little-endian float32, so similarity is a dot product. */

export function normalize(values: readonly number[]): Float32Array {
  const out = new Float32Array(values.length);
  let sum = 0;
  for (const value of values) sum += value * value;
  const norm = Math.sqrt(sum) || 1;
  for (let i = 0; i < values.length; i++) out[i] = (values[i] ?? 0) / norm;
  return out;
}

export function toBlob(vector: Float32Array): Buffer {
  const buffer = Buffer.alloc(vector.length * 4);
  for (let i = 0; i < vector.length; i++) buffer.writeFloatLE(vector[i] ?? 0, i * 4);
  return buffer;
}

export function fromBlob(blob: Uint8Array): Float32Array {
  const view = new DataView(blob.buffer, blob.byteOffset, blob.byteLength);
  const out = new Float32Array(Math.floor(blob.byteLength / 4));
  for (let i = 0; i < out.length; i++) out[i] = view.getFloat32(i * 4, true);
  return out;
}

/**
 * All vectors of one model in one block (row i at i*dimensions), for fast scans: 10,000 × 768
 * dimensions take a few milliseconds.
 */
export class VectorMatrix {
  readonly ids: string[];
  readonly dimensions: number;
  private readonly data: Float32Array;
  private readonly rowOf: Map<string, number>;

  constructor(rows: { id: string; vector: Float32Array }[], dimensions: number) {
    const usable = rows.filter((row) => row.vector.length === dimensions);
    this.ids = usable.map((row) => row.id);
    this.dimensions = dimensions;
    this.data = new Float32Array(usable.length * dimensions);
    usable.forEach((row, i) => {
      this.data.set(row.vector, i * dimensions);
    });
    this.rowOf = new Map(this.ids.map((id, i) => [id, i]));
  }

  get size(): number {
    return this.ids.length;
  }

  vectorOf(id: string): Float32Array | null {
    const row = this.rowOf.get(id);
    if (row === undefined) return null;
    return this.data.subarray(row * this.dimensions, (row + 1) * this.dimensions);
  }

  /**
   * The `limit` most similar rows to `query` (normalized), best first, optionally only among
   * `allowed` ids and above `minScore`.
   */
  nearest(
    query: Float32Array,
    limit: number,
    options: { allowed?: Set<string>; exclude?: string; minScore?: number } = {},
  ): { id: string; score: number }[] {
    if (query.length !== this.dimensions || limit <= 0) return [];
    const d = this.dimensions;
    // Kept sorted best-first; a new hit is inserted at its place, the worst drops out.
    const best: { id: string; score: number }[] = [];
    const minScore = options.minScore ?? -Infinity;
    for (let row = 0; row < this.ids.length; row++) {
      const id = this.ids[row] ?? '';
      if (id === options.exclude || (options.allowed && !options.allowed.has(id))) continue;
      let score = 0;
      const offset = row * d;
      for (let i = 0; i < d; i++) score += (this.data[offset + i] ?? 0) * (query[i] ?? 0);
      if (score < minScore) continue;
      if (best.length === limit && score <= (best[limit - 1]?.score ?? -Infinity)) continue;
      let at = best.length;
      while (at > 0 && (best[at - 1]?.score ?? Infinity) < score) at--;
      best.splice(at, 0, { id, score });
      if (best.length > limit) best.pop();
    }
    return best;
  }
}

/**
 * Reciprocal rank fusion (k = 60): merges ranked id lists; ids high in several lists win.
 */
export function reciprocalRankFusion(lists: readonly (readonly string[])[], k = 60): string[] {
  const scores = new Map<string, number>();
  for (const list of lists) {
    list.forEach((id, rank) => {
      scores.set(id, (scores.get(id) ?? 0) + 1 / (k + rank + 1));
    });
  }
  return [...scores.entries()].sort((a, b) => b[1] - a[1]).map(([id]) => id);
}
