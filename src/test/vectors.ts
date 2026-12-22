/* oxlint-disable no-await-in-loop -- one case at a time: the first difference stops the check and names its vector */
// The checks of the package against the Go vectors. `bun test`, Node, and a page run them, thus this file uses Web APIs
// only and gets the package as an argument.
import type * as Tlog from "../index.ts";

type Package = typeof Tlog;
type Ed25519 = NonNullable<Tlog.Ed25519Opts["ed25519"]>;

type Inclusion = { size: number; index: number; proof: string[] };
type Consistency = { oldSize: number; newSize: number; proof: string[] };

/** The file `vectors.json`, which `interop/` makes. Each hash and each byte string is base64. */
export type Vectors = {
    rootsSha256: string;
    storedSha256: string;
    inclusion: Inclusion[];
    consistency: Consistency[];
    builtRoots: { size: number; hash: string }[];
    builtLeaves: { leaf: number; hashes: string[] }[];
    builtInclusion: Inclusion[];
    builtConsistency: Consistency[];
    checkedInclusion: (Inclusion & { leaf: string; root: string })[];
    checkedConsistency: (Consistency & { oldRoot: string; newRoot: string })[];
    seed: string;
    vkey: string;
    checkpoints: { origin: string; size: number; root: string; extensions: string[]; text: string; note: string }[];
    notes: { name: string; note: string; vkeys: string[]; accept: boolean }[];
    proofFiles: { extra?: string; index: number; proof: string[]; checkpoint: string; leaf: string; text: string }[];
    tiles: { level: number | "entries"; index: number; width: number; path: string }[];
    bundle: string;
    bundleEntries: string[];
    policy: string;
};

export type VectorCase = { name: string; run: () => Promise<void> | void };

// C2SP refuses these notes, and Go accepts them.
const STRICTER = new Map<string, Tlog.TlogErrorCode>([
    ["valid line, then a bad line of the same key", "SIGNATURE_DUPLICATE"],
    ["valid line two times", "SIGNATURE_DUPLICATE"],
    ["signature with an unused bit", "BASE64_MALFORMED"],
    ["root hash with an unused bit", "BASE64_MALFORMED"],
]);

export const TREE_SIZE = 2048;

const utf8 = new TextEncoder();
export const leafData = (i: number): Uint8Array => utf8.encode(i === 0 ? "" : `leaf ${String(i)} ${"x".repeat(i % 50)}`);

export const toBase64 = (bytes: Uint8Array): string => btoa(Array.from(bytes, (byte) => String.fromCharCode(byte)).join(""));
export const fromBase64 = (text: string): Uint8Array => Uint8Array.from(atob(text), (unit) => unit.charCodeAt(0));

function same(actual: unknown, expected: unknown): void {
    const [a, b] = [JSON.stringify(actual), JSON.stringify(expected)];
    if (a !== b) throw new Error(`got ${a}, and the vector is ${b}`);
}

/** The code of the error that stopped `promise`, or `undefined` when nothing did. */
async function codeOf(tlog: Package, promise: Promise<unknown>): Promise<unknown> {
    try {
        await promise;
        return undefined;
    } catch (error) {
        return error instanceof tlog.TlogError ? error.code : error;
    }
}

/** The stored hashes of a tree with the leaves `leafData(0)` to `leafData(size - 1)`. */
export function makeTree(tlog: Package, size: number): { stored: Tlog.Hash[]; read: Tlog.HashReader } {
    const stored: Tlog.Hash[] = [];
    // A missing hash is a wrong index. An empty hash makes the package throw HASH_MALFORMED.
    const read: Tlog.HashReader = (indexes) => indexes.map((i) => stored[i] ?? new Uint8Array(0));
    for (let n = 0; n < size; n++) stored.push(...tlog.storedHashes(n, tlog.leafHash(leafData(n)), read));
    return { stored, read };
}

// The PKCS #8 form of an Ed25519 seed (RFC 8410) is a fixed prefix and the seed.
const PKCS8 = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];

export async function keyPair(seed: Uint8Array): Promise<CryptoKeyPair> {
    const privateKey = await crypto.subtle.importKey("pkcs8", new Uint8Array([...PKCS8, ...seed]), "Ed25519", true, ["sign"]);
    const { x = "" } = await crypto.subtle.exportKey("jwk", privateKey);
    const publicKey = await crypto.subtle.importKey("jwk", { kty: "OKP", crv: "Ed25519", x }, "Ed25519", true, ["verify"]);
    return { privateKey, publicKey };
}

async function digest(hashes: Tlog.Hash[]): Promise<string> {
    const bytes = new Uint8Array(hashes.length * 32);
    for (const [i, hash] of hashes.entries()) bytes.set(hash, i * 32);
    return toBase64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

function treeCases(tlog: Package, v: Vectors): VectorCase[] {
    const { stored, read } = makeTree(tlog, TREE_SIZE);
    const readByIndex: Tlog.HashReader = (indexes) => indexes.map((i) => tlog.leafHash(utf8.encode(`stored ${String(i)}`)));
    const checkBuilt = (inclusion: Inclusion[], consistency: Consistency[], reader: Tlog.HashReader): void => {
        for (const p of inclusion) same(tlog.proveInclusion(p.size, p.index, reader).map(toBase64), p.proof);
        for (const p of consistency) same(tlog.proveConsistency(p.oldSize, p.newSize, reader).map(toBase64), p.proof);
    };
    return [
        {
            name: "the roots and the stored hashes of each size",
            run: async () => {
                const roots = Array.from({ length: TREE_SIZE }, (_, i) => tlog.treeHash(i + 1, read));
                same([await digest(roots), await digest(stored)], [v.rootsSha256, v.storedSha256]);
            },
        },
        {
            name: "the proofs of small trees",
            run: () => {
                checkBuilt(v.inclusion, v.consistency, read);
                for (const { size, index, proof } of v.inclusion) {
                    tlog.verifyInclusion({ size, index, leaf: tlog.leafHash(leafData(index)), proof: proof.map(fromBase64), root: tlog.treeHash(size, read) });
                }
                for (const { oldSize, newSize, proof } of v.consistency) {
                    const [oldRoot, newRoot] = [tlog.treeHash(oldSize, read), tlog.treeHash(newSize, read)];
                    tlog.verifyConsistency({ oldSize, newSize, oldRoot, newRoot, proof: proof.map(fromBase64) });
                }
            },
        },
        {
            name: "the roots, the leaves, and the proofs that a builder makes at 2^31, 2^32, and 2^52",
            run: () => {
                checkBuilt(v.builtInclusion, v.builtConsistency, readByIndex);
                for (const { size, hash } of v.builtRoots) same(toBase64(tlog.treeHash(size, readByIndex)), hash);
                for (const { leaf, hashes } of v.builtLeaves) {
                    same(tlog.storedHashes(leaf, tlog.leafHash(new Uint8Array(0)), readByIndex).map(toBase64), hashes);
                }
            },
        },
        {
            name: "the checks of proofs at 2^31, 2^32, 2^52, and 2^53 - 1",
            run: () => {
                for (const { size, index, leaf, root, proof } of v.checkedInclusion) {
                    tlog.verifyInclusion({ size, index, leaf: fromBase64(leaf), root: fromBase64(root), proof: proof.map(fromBase64) });
                }
                for (const { oldSize, newSize, oldRoot, newRoot, proof } of v.checkedConsistency) {
                    tlog.verifyConsistency({ oldSize, newSize, oldRoot: fromBase64(oldRoot), newRoot: fromBase64(newRoot), proof: proof.map(fromBase64) });
                }
            },
        },
    ];
}

function textCases(tlog: Package, v: Vectors, ed25519: Ed25519): VectorCase[] {
    const key = tlog.parseVkey(v.vkey);
    return [
        {
            name: "the checkpoints, and the notes that the Go key signs",
            run: async () => {
                const signer = await tlog.ed25519Signer(key.name, await keyPair(fromBase64(v.seed)));
                same(tlog.formatVkey(tlog.vkey(signer.name, signer.publicKey)), v.vkey);
                for (const { text, note, origin, size, root, extensions } of v.checkpoints) {
                    same(tlog.formatCheckpoint({ origin, size, root: fromBase64(root), extensions }), text);
                    same(await tlog.signNote(text, [signer]), note);
                    const opened = await tlog.openCheckpoint(note, [key], { ed25519 });
                    same([opened.origin, opened.size, toBase64(opened.root), opened.extensions], [origin, size, root, extensions]);
                }
            },
        },
        ...v.notes.map(({ name, note, vkeys, accept }) => ({
            name: `the note: ${name}`,
            run: async () => {
                const code = await codeOf(tlog, tlog.openCheckpoint(note, vkeys.map(tlog.parseVkey), { ed25519 }));
                const stricter = STRICTER.get(name);
                if (stricter === undefined) same(typeof code, accept ? "undefined" : "string");
                else same([code, accept], [stricter, true]);
            },
        })),
        {
            name: "the proof files",
            run: async () => {
                const policy = tlog.parsePolicy(`log ${v.vkey}\nquorum none\n`);
                for (const { text, leaf, extra, proof, index, checkpoint } of v.proofFiles) {
                    const file: Tlog.TlogProof = { index, checkpoint, proof: proof.map(fromBase64) };
                    if (extra !== undefined) file.extra = fromBase64(extra);
                    same(tlog.formatTlogProof(file), text);
                    const parsed = tlog.parseTlogProof(text);
                    same(tlog.formatTlogProof(parsed), text);
                    await tlog.verifyTlogProof(parsed, fromBase64(leaf), policy, { ed25519 });
                }
            },
        },
    ];
}

function tileCases(tlog: Package, v: Vectors): VectorCase[] {
    return [
        {
            name: "the tile paths and the entry bundle",
            run: () => {
                for (const { path, ...tile } of v.tiles) {
                    same(tlog.tilePath(tile), path);
                    same(tlog.parseTilePath(path), tile);
                }
                same(tlog.readEntryBundle(fromBase64(v.bundle)).map(toBase64), v.bundleEntries);
            },
        },
        {
            name: "the policy",
            run: () => {
                const { logs, witnesses, groups, quorum } = tlog.parsePolicy(v.policy);
                same(
                    [logs.length, [...witnesses.keys()], [...groups], quorum],
                    [
                        1,
                        ["X1", "X2", "X3", "Y1", "Y2", "Y3"],
                        [
                            ["X", { threshold: 2, members: ["X1", "X2", "X3"] }],
                            ["Y", { threshold: 1, members: ["Y1", "Y2", "Y3"] }],
                            ["XY", { threshold: 2, members: ["X", "Y"] }],
                        ],
                        "XY",
                    ],
                );
            },
        },
    ];
}

/** Each check of the vectors, with one implementation of Ed25519. */
export const vectorCases = (tlog: Package, v: Vectors, ed25519: Ed25519): VectorCase[] => [
    ...treeCases(tlog, v),
    ...textCases(tlog, v, ed25519),
    ...tileCases(tlog, v),
];
