import { describe, expect, test } from "bun:test";

import * as fc from "fast-check";

import {
    EMPTY_ROOT,
    type Hash,
    leafHash,
    nodeHash,
    proveConsistency,
    proveInclusion,
    storedHashes,
    storedHashIndex,
    treeHash,
    verifyConsistency,
    verifyInclusion,
} from "../index.ts";
import { expectCode } from "./errors.ts";
import { leafData, makeTree } from "./vectors.ts";
import * as tlog from "../index.ts";

const LARGEST = 2 ** 52 + 1;
const SIZE = 40;
const { read } = makeTree(tlog, SIZE);
const leaves = Array.from({ length: SIZE }, (_, i) => leafHash(leafData(i)));
const hash = (byte: number): Hash => new Uint8Array(32).fill(byte);
const noRead = (): Hash[] => {
    throw new Error("the reader got a call");
};
const anyHash = (indexes: number[]): Hash[] => indexes.map(() => hash(1));

// The definitions of RFC 6962 section 2.1, as plain recursion.
const half = (n: number): number => {
    let k = 1;
    while (k * 2 < n) k *= 2;
    return k;
};
function mth(d: Hash[]): Hash {
    const [only = EMPTY_ROOT] = d;
    return d.length <= 1 ? only : nodeHash(mth(d.slice(0, half(d.length))), mth(d.slice(half(d.length))));
}
function path(m: number, d: Hash[]): Hash[] {
    if (d.length === 1) return [];
    const k = half(d.length);
    return m < k ? [...path(m, d.slice(0, k)), mth(d.slice(k))] : [...path(m - k, d.slice(k)), mth(d.slice(0, k))];
}
function subproof(m: number, d: Hash[], whole: boolean): Hash[] {
    if (m === d.length) return whole ? [] : [mth(d)];
    const k = half(d.length);
    return m <= k ? [...subproof(m, d.slice(0, k), whole), mth(d.slice(k))] : [...subproof(m - k, d.slice(k), false), mth(d.slice(0, k))];
}

describe("hashes", () => {
    test("a node and a leaf of the same bytes differ, and a leaf does not keep the bytes of the call before it", () => {
        expect(leafHash(new Uint8Array([...hash(1), ...hash(2)]))).not.toEqual(nodeHash(hash(1), hash(2)));
        const empty = leafHash(new Uint8Array(0));
        leafHash(new Uint8Array(1000).fill(9));
        nodeHash(hash(3), hash(4));
        expect(leafHash(new Uint8Array(0))).toEqual(empty);
    });

    test("an entry on each side of the shared buffer has the hash of its bytes", async () => {
        for (const size of [1022, 1023, 1024, 65_536]) {
            const entry = new Uint8Array(size).fill(5);
            const expected = await crypto.subtle.digest("SHA-256", new Uint8Array([0, ...entry]));
            expect(leafHash(entry)).toEqual(new Uint8Array(expected));
        }
    });

    test("a hash that does not have 32 bytes is refused", () => {
        for (const wrong of [new Uint8Array(31), new Uint8Array(33), new Uint8Array(0)]) {
            expectCode(() => nodeHash(wrong, hash(1)), "HASH_MALFORMED");
            expectCode(() => nodeHash(hash(1), wrong), "HASH_MALFORMED");
            expectCode(() => storedHashes(0, wrong, noRead), "HASH_MALFORMED");
            expectCode(() => treeHash(1, () => [wrong]), "HASH_MALFORMED");
            expectCode(() => verifyInclusion({ index: 0, size: 1, leaf: wrong, proof: [], root: hash(1) }), "HASH_MALFORMED");
            expectCode(() => verifyInclusion({ index: 0, size: 1, leaf: hash(1), proof: [], root: wrong }), "HASH_MALFORMED");
            expectCode(() => verifyConsistency({ oldSize: 3, newSize: 3, oldRoot: wrong, newRoot: hash(1), proof: [] }), "HASH_MALFORMED");
            expectCode(() => verifyConsistency({ oldSize: 3, newSize: 3, oldRoot: hash(1), newRoot: wrong, proof: [] }), "HASH_MALFORMED");
            const seed = { oldSize: 3, newSize: 4, oldRoot: hash(1), newRoot: hash(1), proof: [wrong, hash(1), hash(1)] };
            expectCode(() => verifyConsistency(seed), "HASH_MALFORMED");
        }
    });

    test("the root of the empty tree is a new copy for each call", () => {
        // SHA-256 of no bytes.
        const expected = Uint8Array.fromHex("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855");
        expect(EMPTY_ROOT).toEqual(expected);
        treeHash(0, noRead).fill(0);
        expect(treeHash(0, noRead)).toEqual(expected);
    });
});

describe("the stored-hash layout", () => {
    test("each hash is at its index", () => {
        const expected: number[] = [];
        for (let n = 0; n < 300; n++) {
            for (let level = 0; (n + 1) % 2 ** level === 0; level++) expected.push(storedHashIndex(level, (n + 1) / 2 ** level - 1));
        }
        expect(expected).toEqual(Array.from(expected, (_, i) => i));
    });

    test("an index is exact up to 2^53 - 1, and refused above it", () => {
        expect(storedHashIndex(0, 2 ** 52)).toBe(2 ** 53 - 1);
        expectCode(() => storedHashIndex(0, 2 ** 52 + 1), "SIZE_UNSUPPORTED");
        expect(storedHashIndex(52, 0)).toBe(2 ** 53 - 2);
        expectCode(() => storedHashIndex(53, 0), "SIZE_UNSUPPORTED");
        expectCode(() => storedHashIndex(2000, 1), "SIZE_UNSUPPORTED");
    });

    test("the reader gets one call, and must return one hash for each index", () => {
        let calls = 0;
        const counted = (indexes: number[]): Hash[] => {
            calls++;
            return read(indexes);
        };
        proveInclusion(SIZE - 1, 5, counted);
        expect(calls).toBe(1);
        const emptied = (indexes: number[]): Hash[] => {
            indexes.length = 0;
            return [];
        };
        for (const wrong of [(): Hash[] => [], emptied, (indexes: number[]): Hash[] => [...anyHash(indexes), hash(1)]]) {
            expectCode(() => treeHash(3, wrong), "HASH_READER_INVALID");
            expectCode(() => storedHashes(1, hash(1), wrong), "HASH_READER_INVALID");
        }
    });

    test("no read occurs when no stored hash is necessary", () => {
        expect(storedHashes(4, hash(1), noRead)).toEqual([hash(1)]);
        expect(proveInclusion(1, 0, noRead)).toEqual([]);
        expect(proveConsistency(7, 7, noRead)).toEqual([]);
    });
});

describe("the largest tree of the builders", () => {
    const build = {
        treeHash: (size: number, reader: typeof read) => treeHash(size, reader),
        proveInclusion: (size: number, reader: typeof read) => proveInclusion(size, 0, reader),
        proveConsistency: (size: number, reader: typeof read) => proveConsistency(1, size, reader),
        storedHashes: (size: number, reader: typeof read) => storedHashes(size - 1, hash(1), reader),
    };
    for (const [name, call] of Object.entries(build)) {
        test(`${name} works at 2^52 + 1 leaves, and refuses 2^52 + 2 before a read`, () => {
            expect(() => call(LARGEST, anyHash)).not.toThrow();
            expectCode(() => call(LARGEST + 1, noRead), "SIZE_UNSUPPORTED");
        });
    }

    test("a builder refuses 2^53 - 1 leaves before a read", () => {
        expectCode(() => treeHash(2 ** 53 - 1, noRead), "SIZE_UNSUPPORTED");
        expectCode(() => proveInclusion(2 ** 53 - 1, 0, noRead), "SIZE_UNSUPPORTED");
        expectCode(() => proveConsistency(1, 2 ** 53 - 1, noRead), "SIZE_UNSUPPORTED");
    });
});

describe("ranges", () => {
    test("the message names the rule that the input breaks", () => {
        const calls: [() => unknown, string][] = [
            [() => storedHashIndex(-1, 0), "0 <= level, 0 <= n"],
            [() => storedHashes(-1, hash(1), noRead), "0 <= n"],
            [() => treeHash(-1, noRead), "0 <= size <= 2^53 - 1"],
            [() => proveInclusion(5, 5, noRead), "0 <= index < size <= 2^53 - 1"],
            [() => proveConsistency(0, 5, noRead), "1 <= oldSize <= newSize <= 2^53 - 1"],
        ];
        for (const [call, rule] of calls) expect(call).toThrow(`the inputs do not obey: ${rule}`);
    });

    test("a size or an index outside its range is refused", () => {
        for (const wrong of [-1, 0.5, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
            expectCode(() => storedHashIndex(wrong, 0), "RANGE_INVALID");
            expectCode(() => storedHashIndex(0, wrong), "RANGE_INVALID");
            expectCode(() => storedHashes(wrong, hash(1), noRead), "RANGE_INVALID");
            expectCode(() => treeHash(wrong, noRead), "RANGE_INVALID");
            expectCode(() => proveInclusion(wrong, 0, noRead), "RANGE_INVALID");
            expectCode(() => proveInclusion(5, wrong, noRead), "RANGE_INVALID");
            expectCode(() => proveConsistency(wrong, 5, noRead), "RANGE_INVALID");
            expectCode(() => proveConsistency(1, wrong, noRead), "RANGE_INVALID");
        }
        const root = hash(1);
        for (const [index, size] of [
            [0, 0],
            [5, 5],
            [6, 5],
        ] as const) {
            expectCode(() => proveInclusion(size, index, noRead), "RANGE_INVALID");
            expectCode(() => verifyInclusion({ index, size, leaf: root, proof: [], root }), "RANGE_INVALID");
        }
        for (const [oldSize, newSize] of [
            [0, 0],
            [0, 5],
            [6, 5],
        ] as const) {
            expectCode(() => proveConsistency(oldSize, newSize, noRead), "RANGE_INVALID");
            expectCode(() => verifyConsistency({ oldSize, newSize, oldRoot: root, newRoot: root, proof: [] }), "RANGE_INVALID");
        }
    });
});

/** The proof with one more hash at each end, with each hash changed, and with each hash absent. */
const changed = (proof: Hash[], more: Hash): Hash[][] => [
    [...proof, more],
    [more, ...proof],
    ...proof.map((_, i) => proof.with(i, hash(1))),
    ...proof.map((_, i) => proof.toSpliced(i, 1)),
];

describe("proofs", () => {
    test("each inclusion proof is that of RFC 6962, and only for its index, leaf, and root", () => {
        for (let size = 1; size <= SIZE; size++) {
            const tree = leaves.slice(0, size);
            const root = mth(tree);
            expect(treeHash(size, read)).toEqual(root);
            for (const [index, leaf] of tree.entries()) {
                const proof = proveInclusion(size, index, read);
                expect(proof).toEqual(path(index, tree));
                const valid = { index, size, leaf, proof, root };
                verifyInclusion(valid);
                const wrong = [
                    { ...valid, root: hash(1) },
                    { ...valid, leaf: hash(1) },
                    ...changed(proof, root).map((other) => ({ ...valid, proof: other })),
                    ...tree.flatMap((_, other) => (other === index ? [] : [{ ...valid, index: other }])),
                ];
                for (const p of wrong) expectCode(() => verifyInclusion(p), "INCLUSION_INVALID");
            }
        }
    });

    test("each consistency proof is that of RFC 6962, and only for its roots", () => {
        for (let newSize = 1; newSize <= SIZE; newSize++) {
            const tree = leaves.slice(0, newSize);
            const newRoot = mth(tree);
            for (let oldSize = 1; oldSize <= newSize; oldSize++) {
                const oldRoot = mth(leaves.slice(0, oldSize));
                const proof = proveConsistency(oldSize, newSize, read);
                expect(proof).toEqual(subproof(oldSize, tree, true));
                const valid = { oldSize, newSize, oldRoot, newRoot, proof };
                verifyConsistency(valid);
                const wrong = [
                    { ...valid, oldRoot: hash(1) },
                    { ...valid, newRoot: hash(1) },
                    ...changed(proof, newRoot).map((other) => ({ ...valid, proof: other })),
                ];
                for (const p of wrong) expectCode(() => verifyConsistency(p), "CONSISTENCY_INVALID");
            }
        }
    });

    test("equal sizes that are not a power of two have an empty proof", () => {
        const root = mth(leaves.slice(0, 3));
        verifyConsistency({ oldSize: 3, newSize: 3, oldRoot: root, newRoot: root, proof: [] });
        expectCode(() => verifyConsistency({ oldSize: 3, newSize: 3, oldRoot: root, newRoot: hash(1), proof: [] }), "CONSISTENCY_INVALID");
        expectCode(() => verifyConsistency({ oldSize: 3, newSize: 3, oldRoot: root, newRoot: root, proof: [root] }), "CONSISTENCY_INVALID");
    });

    test("no random proof verifies", () => {
        const hashes = fc.array(fc.uint8Array({ minLength: 32, maxLength: 32 }), { maxLength: 60 });
        const sizes = fc.tuple(fc.maxSafeInteger(), fc.maxSafeInteger()).map(([a, b]) => [Math.abs(a), Math.abs(b)].sort((x, y) => x - y));
        fc.assert(
            fc.property(sizes, hashes, ([small = 0, large = 0], proof) => {
                fc.pre(small > 0 && small < large);
                expectCode(() => verifyInclusion({ index: small, size: large, leaf: hash(1), proof, root: hash(2) }), "INCLUSION_INVALID");
                expectCode(() => verifyConsistency({ oldSize: small, newSize: large, oldRoot: hash(1), newRoot: hash(2), proof }), "CONSISTENCY_INVALID");
            }),
            { seed: 1, numRuns: 200 },
        );
    });
});
