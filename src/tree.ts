import { sha256 } from "@noble/hashes/sha2.js";

import { TlogError } from "./error.ts";
import { scratch, SCRATCH_SIZE } from "./scratch.ts";

export type Hash = Uint8Array;

/** Returns the hash at each stored-hash index, in the order of the indexes. */
export type HashReader = (indexes: number[]) => Hash[];

const HASH_SIZE = 32;

export const EMPTY_ROOT: Hash = sha256(new Uint8Array(0));

const LEAF_PREFIX = new Uint8Array([0]);

/** RFC 6962 section 2.1: the hash of a leaf is `SHA-256(0x00 || entry)`. */
export function leafHash(entry: Uint8Array): Hash {
    const size = entry.length + 1;
    // Stryker disable next-line ConditionalExpression,EqualityOperator: the two ways give one hash, and this one saves the copy of a large entry
    if (size > SCRATCH_SIZE) return sha256.create().update(LEAF_PREFIX).update(entry).digest();
    const input = scratch(size);
    input[0] = 0;
    input.set(entry, 1);
    return sha256(input.subarray(0, size));
}

// One buffer for each node: a hash is synchronous and keeps no reference to its input.
const nodeInput = new Uint8Array(1 + 2 * HASH_SIZE);
nodeInput[0] = 1;

/** RFC 6962 section 2.1: the hash of a node is `SHA-256(0x01 || left || right)`. */
export function nodeHash(left: Hash, right: Hash): Hash {
    assertHash(left);
    assertHash(right);
    nodeInput.set(left, 1);
    nodeInput.set(right, 1 + HASH_SIZE);
    return sha256(nodeInput);
}

export function assertHash(hash: Hash): void {
    if (hash.length !== HASH_SIZE) throw new TlogError("HASH_MALFORMED", `a hash has ${String(HASH_SIZE)} bytes, not ${String(hash.length)}`);
}

function equalHashes(a: Hash, b: Hash): boolean {
    // Stryker disable next-line EqualityOperator: the place after the end is absent in the two hashes
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
}

export const isCount = (n: number): boolean => Number.isSafeInteger(n) && n >= 0;

function assertRange(holds: boolean, rule: string): void {
    if (!holds) throw new TlogError("RANGE_INVALID", `the inputs do not obey: ${rule}`);
}

const assertIndex = (size: number, index: number): void => assertRange(isCount(size) && isCount(index) && index < size, "0 <= index < size <= 2^53 - 1");

const assertSizes = (oldSize: number, newSize: number): void =>
    assertRange(isCount(oldSize) && isCount(newSize) && oldSize >= 1 && oldSize <= newSize, "1 <= oldSize <= newSize <= 2^53 - 1");

// A bit operator cuts its operand to 32 bits, thus a number up to 2^53 - 1 goes through it in two halves.
const high = (n: number): number => Math.floor(n / 2 ** 32);

function ones(word: number): number {
    word -= (word >>> 1) & 0x55555555;
    word = (word & 0x33333333) + ((word >>> 2) & 0x33333333);
    word = (word + (word >>> 4)) & 0x0f0f0f0f;
    return Math.imul(word, 0x01010101) >>> 24;
}

// `2 ** n` is a call of the C library in V8, and costs more than the rest of an index.
const POWERS = Array.from({ length: 54 }, (_, n) => 2 ** n);
/** The power of two for an exponent up to 53, and `NaN` above it. */
const powerOf2 = (n: number): number => POWERS[n] ?? Number.NaN;

/** The exponent of the largest power of two that is at most `n`, for `n` of 1 and more. */
const floorLog2 = (n: number): number => (n < 2 ** 32 ? 31 - Math.clz32(n) : 63 - Math.clz32(high(n)));

/**
 * The index of the hash of node `n` at `level` in the layout of `golang.org/x/mod/sumdb/tlog`.
 *
 * The layout appends each hash as soon as its subtree is complete. The last leaf of the node is `last`, thus
 * `floor(last / 2^i)` nodes of each level `i` are before that leaf. Their sum is `2 * last - ones(last)`, and the node
 * comes `level` places after the leaf.
 */
export function storedHashIndex(level: number, n: number): number {
    assertRange(isCount(level) && isCount(n), "0 <= level, 0 <= n");
    const last = (n + 1) * powerOf2(level) - 1;
    // One subtraction, thus one rounding: a sum above 2^53 - 1 cannot round to a safe integer.
    const index = 2 * last - (ones(last) + ones(high(last)) - level);
    if (!Number.isSafeInteger(index)) throw new TlogError("SIZE_UNSUPPORTED", "the stored-hash index is above 2^53 - 1");
    return index;
}

function readHashes(indexes: number[], read: HashReader): Hash[] {
    if (indexes.length === 0) return [];
    const count = indexes.length;
    const hashes = read(indexes);
    if (hashes.length !== count) throw new TlogError("HASH_READER_INVALID", "the reader did not return one hash for each index");
    for (const hash of hashes) assertHash(hash);
    return hashes;
}

/** The hashes to store at `storedHashIndex(0, n)` and after it when leaf `n` comes into the tree. */
export function storedHashes(n: number, leaf: Hash, read: HashReader): Hash[] {
    assertRange(isCount(n), "0 <= n");
    assertHash(leaf);
    const indexes: number[] = [];
    let level = 0;
    let node = n;
    for (; node % 2 === 1; level++, node = (node - 1) / 2) indexes.push(storedHashIndex(level, node - 1));
    // The last new hash has the largest index. The caller must be able to store it.
    storedHashIndex(level, node);
    const stored = [leaf];
    let hash = leaf;
    for (const left of readHashes(indexes, read)) {
        hash = nodeHash(left, hash);
        stored.push(hash);
    }
    return stored;
}

/** The stored hashes to read for a list of leaf ranges. `ends` holds the end of each range in `indexes`. */
type Reads = { indexes: number[]; ends: number[] };

/** Adds the leaves from `lo` to before `hi`: a list of complete subtrees, each narrower than the one before it. */
function addRange(reads: Reads, lo: number, hi: number): void {
    while (lo < hi) {
        const level = floorLog2(hi - lo);
        const width = powerOf2(level);
        reads.indexes.push(storedHashIndex(level, lo / width));
        lo += width;
    }
    reads.ends.push(reads.indexes.length);
}

/** The hash of each range, from the last range to the first. The hash of one range is a fold from the right. */
function rangeHashes({ indexes, ends }: Reads, read: HashReader): Hash[] {
    const hashes = readHashes(indexes, read);
    const ranged: Hash[] = [];
    let range = ends.length - 1;
    let hash: Hash | undefined;
    for (let i = hashes.length - 1; i >= 0; i--) {
        const left = hashes[i] ?? EMPTY_ROOT;
        hash = hash === undefined ? left : nodeHash(left, hash);
        if (i === (range === 0 ? 0 : ends[range - 1])) {
            ranged.push(hash);
            hash = undefined;
            range--;
        }
    }
    return ranged;
}

export function treeHash(size: number, read: HashReader): Hash {
    assertRange(isCount(size), "0 <= size <= 2^53 - 1");
    const reads: Reads = { indexes: [], ends: [] };
    addRange(reads, 0, size);
    const [root = EMPTY_ROOT.slice()] = rangeHashes(reads, read);
    return root;
}

/** The split of RFC 6962 section 2.1: the largest power of two that is smaller than the width. */
const split = (lo: number, hi: number): number => lo + powerOf2(floorLog2(hi - lo - 1));

/** RFC 6962 section 2.1.1. The walk goes from the root to the leaf, and `rangeHashes` turns the order. */
export function proveInclusion(size: number, index: number, read: HashReader): Hash[] {
    assertIndex(size, index);
    const reads: Reads = { indexes: [], ends: [] };
    let lo = 0;
    let hi = size;
    while (hi - lo > 1) {
        const middle = split(lo, hi);
        if (index < middle) {
            addRange(reads, middle, hi);
            hi = middle;
        } else {
            addRange(reads, lo, middle);
            lo = middle;
        }
    }
    return rangeHashes(reads, read);
}

/** RFC 6962 section 2.1.2. The walk goes from the root to the last subtree of the old tree. */
export function proveConsistency(oldSize: number, newSize: number, read: HashReader): Hash[] {
    assertSizes(oldSize, newSize);
    const reads: Reads = { indexes: [], ends: [] };
    let lo = 0;
    let hi = newSize;
    while (hi !== oldSize) {
        const middle = split(lo, hi);
        if (oldSize <= middle) {
            addRange(reads, middle, hi);
            hi = middle;
        } else {
            addRange(reads, lo, middle);
            lo = middle;
        }
    }
    // A verifier has the root of the old tree. Thus the proof omits it when the old tree is this last subtree.
    if (lo > 0) addRange(reads, lo, hi);
    return rangeHashes(reads, read);
}

/**
 * Folds an audit path from the leaf side, as RFC 9162 sections 2.1.3.2 and 2.1.4.2 do it: `node` is the place of the
 * hash in its level, and `last` is the last place of that level. Returns `false` when the path has the wrong length.
 */
function foldPath(node: number, last: number, siblings: Hash[], onLeft: (hash: Hash) => void, onRight: (hash: Hash) => void): boolean {
    for (const sibling of siblings) {
        // The last node of a level has no sibling when its place is even, thus it goes up with no change.
        while (node === last && node % 2 === 0 && node > 0) {
            node /= 2;
            last /= 2;
        }
        if (last === 0) return false;
        if (node % 2 === 1) onLeft(sibling);
        else onRight(sibling);
        node = Math.floor(node / 2);
        last = Math.floor(last / 2);
    }
    return last === 0;
}

export function verifyInclusion(p: { index: number; size: number; leaf: Hash; proof: Hash[]; root: Hash }): void {
    assertIndex(p.size, p.index);
    assertHash(p.leaf);
    assertHash(p.root);
    let hash = p.leaf;
    const complete = foldPath(
        p.index,
        p.size - 1,
        p.proof,
        (left) => (hash = nodeHash(left, hash)),
        (right) => (hash = nodeHash(hash, right)),
    );
    if (!complete || !equalHashes(hash, p.root)) throw new TlogError("INCLUSION_INVALID", "the proof does not connect the leaf to the root");
}

export function verifyConsistency(p: { oldSize: number; newSize: number; oldRoot: Hash; newRoot: Hash; proof: Hash[] }): void {
    assertSizes(p.oldSize, p.newSize);
    assertHash(p.oldRoot);
    assertHash(p.newRoot);
    if (!connectsRoots(p)) throw new TlogError("CONSISTENCY_INVALID", "the proof does not connect the two roots");
}

function connectsRoots({ oldSize, newSize, oldRoot, newRoot, proof }: Parameters<typeof verifyConsistency>[0]): boolean {
    if (oldSize === newSize) return proof.length === 0 && equalHashes(oldRoot, newRoot);
    let node = oldSize - 1;
    let last = newSize - 1;
    while (node % 2 === 1) {
        node = (node - 1) / 2;
        last = Math.floor(last / 2);
    }
    // When the old tree is a complete subtree of the new tree, the proof does not hold its root.
    const isComplete = node === 0;
    const seed = isComplete ? oldRoot : proof[0];
    // Stryker disable next-line ConditionalExpression: `foldPath` also refuses an empty proof here, and the type needs this check
    if (seed === undefined) return false;
    let oldHash = seed;
    let newHash = seed;
    const reachesRoot = foldPath(
        node,
        last,
        isComplete ? proof : proof.slice(1),
        (left) => {
            oldHash = nodeHash(left, oldHash);
            newHash = nodeHash(left, newHash);
        },
        (right) => (newHash = nodeHash(newHash, right)),
    );
    return reachesRoot && equalHashes(oldHash, oldRoot) && equalHashes(newHash, newRoot);
}
