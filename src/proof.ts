import { openCheckpoint, type Checkpoint } from "./checkpoint.ts";
import type { Ed25519Opts } from "./ed25519.ts";
import { decodeBase64, encodeBase64, encodeBase64Lines, parseDecimal } from "./encoding.ts";
import { TlogError } from "./error.ts";
import type { Policy } from "./policy.ts";
import { assertHash, type Hash, isCount, verifyInclusion } from "./tree.ts";

/** A proof of tlog-proof. No signature covers `extra`, and `checkpoint` is a note that nobody opened yet. */
export type TlogProof = {
    extra?: Uint8Array;
    index: number;
    proof: Hash[];
    checkpoint: string;
};

const HEADER = "c2sp.org/tlog-proof@v1";
const EXTRA = "extra ";
const INDEX = "index ";

const malformed = (reason: string): TlogError => new TlogError("PROOF_MALFORMED", reason);

export function formatTlogProof(p: TlogProof): string {
    if (!isCount(p.index)) throw new TlogError("RANGE_INVALID", "an index is an integer from 0 to 2^53 - 1");
    for (const item of p.proof) assertHash(item);
    const extra = p.extra === undefined ? "" : `${EXTRA}${encodeBase64(p.extra)}\n`;
    return `${HEADER}\n${extra}${INDEX}${String(p.index)}\n${encodeBase64Lines(p.proof)}\n${p.checkpoint}`;
}

export function parseTlogProof(text: string): TlogProof {
    const end = text.indexOf("\n\n");
    if (end === -1) throw malformed("no empty line is before the checkpoint");
    const lines = text.slice(0, end).split("\n");
    if (lines.shift() !== HEADER) throw malformed(`the first line is not ${HEADER}`);
    const extraLine = lines[0]?.startsWith(EXTRA) === true ? lines.shift() : undefined;
    const indexLine = lines.shift();
    const index = indexLine?.startsWith(INDEX) === true ? parseDecimal(indexLine.slice(INDEX.length)) : undefined;
    if (index === undefined) throw malformed("the index line is not `index <n>`");
    const proof = lines.map(decodeBase64);
    for (const item of proof) assertHash(item);
    const parsed: TlogProof = { index, proof, checkpoint: text.slice(end + 2) };
    if (extraLine !== undefined) parsed.extra = decodeBase64(extraLine.slice(EXTRA.length));
    return parsed;
}

export async function verifyTlogProof(p: TlogProof, leaf: Hash, policy: Policy, opts: Ed25519Opts = {}): Promise<Checkpoint> {
    if (policy.quorum !== "none") throw new TlogError("QUORUM_UNSUPPORTED", "this package does not verify a witness cosignature");
    const keys = policy.logs.map(({ key }) => key);
    const checkpoint = await openCheckpoint(p.checkpoint, keys, opts);
    verifyInclusion({ index: p.index, size: checkpoint.size, leaf, proof: p.proof, root: checkpoint.root });
    return checkpoint;
}
