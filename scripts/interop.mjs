/* oxlint-disable no-await-in-loop -- a script of some milliseconds, and the order of its output is fixed */
// Writes notes, policies, and proof files with the built package to the standard output. `interop/check.go` reads them
// with the Go libraries.
import * as tlog from "@inflexa-ai/tlog";

import vectors from "../src/test/vectors.json" with { type: "json" };
import { fromBase64, keyPair, leafData, makeTree, toBase64 } from "../src/test/vectors.ts";

const ORIGIN = "example.com/log";
const signer = await tlog.ed25519Signer(ORIGIN, await keyPair(fromBase64(vectors.seed)));
const others = await Promise.all(
    ["é.example/日本", "b.example"].map(async (name, i) => tlog.ed25519Signer(name, await keyPair(new Uint8Array(32).fill(50 + i)))),
);
const signers = [signer, ...others];
const vkeys = signers.map(({ name, publicKey }) => tlog.formatVkey(tlog.vkey(name, publicKey)));
const [logKey] = vkeys;

const texts = ["\n", "one\n", "one\n\n\ntwo\n", "\n\n", "— é \u{1f600}\u007f\n", ...vectors.checkpoints.map(({ text }) => text)];
const notes = [];
for (const text of texts) for (const list of [[signer], signers]) notes.push(await tlog.signNote(text, list));

const full = tlog.parsePolicy(vectors.policy);
const policies = [full, { ...full, logs: [] }, { ...full, quorum: "none" }, { ...full, quorum: "X1" }, tlog.parsePolicy("quorum none\n")].map(
    tlog.formatPolicy,
);

const SIZES = [1, 2, 3, 7, 8, 255, 256, 257, 1000];
const { read } = makeTree(tlog, 1000);
const proofFiles = [];
for (const size of SIZES) {
    for (const index of new Set([0, Math.floor(size / 2), size - 1])) {
        const extensions = index % 2 === 0 ? [] : ["an extension — line"];
        const text = tlog.formatCheckpoint({ origin: ORIGIN, size, root: tlog.treeHash(size, read), extensions });
        const proof = { index, proof: tlog.proveInclusion(size, index, read), checkpoint: await tlog.signNote(text, [signer]) };
        if (index > 0) proof.extra = leafData(index);
        proofFiles.push({ leaf: toBase64(leafData(index)), text: tlog.formatTlogProof(proof) });
    }
}

const policy = tlog.formatPolicy(tlog.parsePolicy(`log ${logKey}\nquorum none\n`));
process.stdout.write(JSON.stringify({ vkeys, notes, policy, policies, proofFiles }));
