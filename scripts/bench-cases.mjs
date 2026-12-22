/* oxlint-disable no-await-in-loop -- a benchmark runs one call at a time */
// The cases of the benchmark. They run in Node, in Bun, and in a page, thus this file uses Web APIs only.
// The names and the inputs of the cases are the same as in `interop/bench.go`.

import { sha256 } from "@noble/hashes/sha2.js";

const ORIGIN = "example.com/log";
const LARGE = 100_000;
/** The input sizes of SHA-256 in the cases, each with a different count of blocks. */
export const SHA256_SIZES = [49, 65, 1025, 65537];
const utf8 = new TextEncoder();

const leafData = (i) => utf8.encode(i === 0 ? "" : `leaf ${i} ${"x".repeat(i % 50)}`);

// The PKCS #8 form of an Ed25519 seed (RFC 8410) is a fixed prefix and the seed.
const PKCS8 = [0x30, 0x2e, 0x02, 0x01, 0x00, 0x30, 0x05, 0x06, 0x03, 0x2b, 0x65, 0x70, 0x04, 0x22, 0x04, 0x20];

async function keyPair(seedByte) {
    const privateKey = await crypto.subtle.importKey("pkcs8", new Uint8Array([...PKCS8, ...new Uint8Array(32).fill(seedByte)]), "Ed25519", true, ["sign"]);
    const { x } = await crypto.subtle.exportKey("jwk", privateKey);
    const publicKey = await crypto.subtle.importKey("jwk", { kty: "OKP", crv: "Ed25519", x }, "Ed25519", true, ["verify"]);
    return { privateKey, publicKey };
}

/** The time of one call in nanoseconds. */
export async function timeOf(call, milliseconds) {
    const isAsync = call(0) instanceof Promise;
    let calls = 0;
    let elapsed = 0;
    let sink;
    const start = performance.now();
    while (elapsed < milliseconds) {
        if (isAsync) for (let i = 0; i < 8; i++) sink = await call(calls++);
        else for (let i = 0; i < 64; i++) sink = call(calls++);
        elapsed = performance.now() - start;
    }
    if (sink === start) throw new Error("the result of a call is in use, thus an engine cannot remove the call");
    return (elapsed * 1e6) / calls;
}

/** The time of one call with no work in WebCrypto: each function returns an answer that the package accepts. */
export async function timeWithoutWebCrypto(call, milliseconds) {
    const answers = { importKey: {}, verify: true, sign: new ArrayBuffer(64) };
    for (const [name, answer] of Object.entries(answers)) crypto.subtle[name] = async () => answer;
    try {
        return await timeOf(call, milliseconds);
    } finally {
        for (const name of Object.keys(answers)) delete crypto.subtle[name];
    }
}

/** The call of each case by its name. The argument of a call is a count, which selects the input. */
export async function benchCases(tlog, witnessPolicy) {
    const cases = {};
    const add = (name, call) => (cases[name] = call);

    // SHA-256 at the sizes that the cases use: a key ID, a node, and the leaves. Then Ed25519 as the package calls it,
    // with the import of the key.
    for (const size of SHA256_SIZES) {
        const data = new Uint8Array(size);
        add(`primitive/sha256-${size}`, () => sha256(data));
    }
    const signer = await tlog.ed25519Signer(ORIGIN, await keyPair(3));
    const { privateKey } = await keyPair(3);
    const message = new Uint8Array(68);
    const signature = await crypto.subtle.sign("Ed25519", privateKey, message);
    add("primitive/sign", async () => crypto.subtle.sign("Ed25519", privateKey, message));
    add("primitive/verify", async () => {
        const publicKey = await crypto.subtle.importKey("raw", signer.publicKey, "Ed25519", false, ["verify"]);
        return crypto.subtle.verify("Ed25519", publicKey, signature, message);
    });

    const hashes = [];
    const read = (indexes) => indexes.map((i) => hashes[i]);
    for (let n = 0; n < LARGE; n++) hashes.push(...tlog.storedHashes(n, tlog.leafHash(leafData(n)), read));

    for (const size of [64, 1024, 65536]) {
        const data = new Uint8Array(size);
        add(`leafHash/${size}`, () => tlog.leafHash(data));
    }
    let left = hashes[0];
    add("nodeHash", () => (left = tlog.nodeHash(left, hashes[1])));
    add("storedHashIndex", (i) => tlog.storedHashIndex(i % 8, (i * 7919) % LARGE));
    add("storedHashes", (i) => tlog.storedHashes((i * 7919) % LARGE, left, read));

    const key = tlog.vkey(ORIGIN, signer.publicKey);
    const vkeyText = tlog.formatVkey(key);
    const policyText = `log ${vkeyText}\nquorum none\n`;
    const policy = tlog.parsePolicy(policyText);
    const first64 = (make) => Array.from({ length: 64 }, (_, i) => make(i));

    for (const size of [100, LARGE]) {
        const index = (i) => (i * 7919) % size;
        const leaf = (i) => hashes[tlog.storedHashIndex(0, index(i))];
        add(`treeHash/${size}`, () => tlog.treeHash(size, read));
        add(`proveInclusion/${size}`, (i) => tlog.proveInclusion(size, index(i), read));
        add(`proveConsistency/${size}`, (i) => tlog.proveConsistency(index(i) + 1, size, read));
        const root = tlog.treeHash(size, read);
        const inclusions = first64((i) => ({ index: index(i), size, leaf: leaf(i), proof: tlog.proveInclusion(size, index(i), read), root }));
        add(`verifyInclusion/${size}`, (i) => tlog.verifyInclusion(inclusions[i % 64]));
        const consistencies = first64((i) => ({
            oldSize: index(i) + 1,
            newSize: size,
            oldRoot: tlog.treeHash(index(i) + 1, read),
            newRoot: root,
            proof: tlog.proveConsistency(index(i) + 1, size, read),
        }));
        add(`verifyConsistency/${size}`, (i) => tlog.verifyConsistency(consistencies[i % 64]));

        const text = tlog.formatCheckpoint({ origin: ORIGIN, size, root, extensions: [] });
        const signed = await tlog.signNote(text, [signer]);
        const proofs = inclusions.map(({ index: at, proof }) => ({ index: at, proof, checkpoint: signed }));
        const texts = proofs.map((proof) => tlog.formatTlogProof(proof));
        add(`formatTlogProof/${size}`, (i) => tlog.formatTlogProof(proofs[i % 64]));
        add(`parseTlogProof/${size}`, (i) => tlog.parseTlogProof(texts[i % 64]));
        add(`verifyTlogProof/${size}`, (i) => tlog.verifyTlogProof(tlog.parseTlogProof(texts[i % 64]), inclusions[i % 64].leaf, policy));
        if (size !== LARGE) continue;

        const checkpoint = tlog.parseCheckpoint(text);
        add("formatCheckpoint", () => tlog.formatCheckpoint(checkpoint));
        add("parseCheckpoint", () => tlog.parseCheckpoint(text));
        add("openCheckpoint", () => tlog.openCheckpoint(signed, [key]));
        add("signNote", () => tlog.signNote(text, [signer]));
        add("openNote/1", () => tlog.openNote(signed, [key]));
        const unknown = first64((i) => `— witness.example/w${i} ${btoa(String.fromCharCode(i).repeat(76))}\n`).slice(0, 15);
        const many = signed + unknown.join("");
        add("openNote/16", () => tlog.openNote(many, [key]));
    }
    add("formatVkey", () => tlog.formatVkey(key));
    add("parseVkey", () => tlog.parseVkey(vkeyText));
    add("parsePolicy/log", () => tlog.parsePolicy(policyText));
    add("parsePolicy/witnesses", () => tlog.parsePolicy(witnessPolicy));
    add("tilePath", (i) => tlog.tilePath({ level: 1, index: 1234067 + (i % 8), width: 256 }));
    const paths = first64((i) => tlog.tilePath({ level: 1, index: 1234067 + i, width: 256 }));
    add("parseTilePath", (i) => tlog.parseTilePath(paths[i % 8]));
    const bundle = Array.from({ length: 256 }, (_, i) => leafData(i)).flatMap((entry) => [entry.length >> 8, entry.length & 255, ...entry]);
    const bytes = new Uint8Array(bundle);
    add("readEntryBundle", () => tlog.readEntryBundle(bytes));
    return cases;
}
