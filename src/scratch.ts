export const SCRATCH_SIZE = 1024;
const SCRATCH = new Uint8Array(SCRATCH_SIZE);

/**
 * A buffer of at least `size` bytes for the bytes of one step. The next call can return the same memory, thus a caller
 * uses it with no `await` and no other call of `scratch` between.
 *
 * V8 keeps a typed array above 64 bytes outside its heap. To allocate one costs about as much as the hash of a key.
 */
// Stryker disable next-line ConditionalExpression,EqualityOperator: a new buffer gives the same bytes, and only costs time
export const scratch = (size: number): Uint8Array => (size <= SCRATCH_SIZE ? SCRATCH : new Uint8Array(size));
