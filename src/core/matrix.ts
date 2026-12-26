/** Dense real matrix, stored row by row. */
export interface Matrix {
  readonly rows: number;
  readonly cols: number;
  readonly data: Float64Array;
}

export class SingularMatrixError extends Error {
  constructor() {
    super('The matrix is singular: some spreading codes are linearly dependent.');
    this.name = 'SingularMatrixError';
  }
}

export function zeros(rows: number, cols: number): Matrix {
  return { rows, cols, data: new Float64Array(rows * cols) };
}

export function identity(size: number): Matrix {
  const m = zeros(size, size);
  for (let i = 0; i < size; i++) m.data[i * size + i] = 1;
  return m;
}

export function fromRows(rows: readonly (readonly number[])[]): Matrix {
  const cols = rows[0]?.length ?? 0;
  if (rows.some((row) => row.length !== cols)) throw new Error('Rows have different lengths');
  return { rows: rows.length, cols, data: Float64Array.from(rows.flat()) };
}

export function at(m: Matrix, row: number, col: number): number {
  return m.data[row * m.cols + col];
}

/**
 * Inverse by Gauss-Jordan elimination with partial pivoting.
 *
 * Throws SingularMatrixError when a pivot vanishes relative to the largest
 * entry. A correlation matrix is singular exactly when the codes are linearly
 * dependent (always so for K > N), and then the decorrelator does not exist.
 */
export function inverse(m: Matrix): Matrix {
  const n = m.rows;
  if (m.cols !== n) throw new Error('Only a square matrix has an inverse');
  const work = Float64Array.from(m.data);
  const result = identity(n);
  const inv = result.data;
  let scale = 0;
  for (const x of work) scale = Math.max(scale, Math.abs(x));
  const tolerance = n * scale * 1e-13;

  for (let col = 0; col < n; col++) {
    let pivotRow = col;
    for (let row = col + 1; row < n; row++) {
      if (Math.abs(work[row * n + col]) > Math.abs(work[pivotRow * n + col])) pivotRow = row;
    }
    if (!(Math.abs(work[pivotRow * n + col]) > tolerance)) throw new SingularMatrixError();
    if (pivotRow !== col) {
      swapRows(work, n, pivotRow, col);
      swapRows(inv, n, pivotRow, col);
    }
    const pivot = work[col * n + col];
    for (let j = 0; j < n; j++) {
      work[col * n + j] /= pivot;
      inv[col * n + j] /= pivot;
    }
    for (let row = 0; row < n; row++) {
      if (row === col) continue;
      const factor = work[row * n + col];
      if (factor === 0) continue;
      for (let j = 0; j < n; j++) {
        work[row * n + j] -= factor * work[col * n + j];
        inv[row * n + j] -= factor * inv[col * n + j];
      }
    }
  }
  return result;
}

function swapRows(data: Float64Array, n: number, a: number, b: number): void {
  for (let j = 0; j < n; j++) {
    const tmp = data[a * n + j];
    data[a * n + j] = data[b * n + j];
    data[b * n + j] = tmp;
  }
}
