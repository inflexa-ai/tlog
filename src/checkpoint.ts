import type { Ed25519Opts } from "./ed25519.ts";
import { decodeBase64, encodeBase64, isNoteText, parseDecimal, utf8Size } from "./encoding.ts";
import { TlogError } from "./error.ts";
import { parseNote, refuseDuplicateKeys, verifyNote } from "./note.ts";
import { assertHash, type Hash, isCount } from "./tree.ts";
import { isKeyName, type Vkey } from "./vkey.ts";

export type Checkpoint = {
    origin: string;
    size: number;
    root: Hash;
    extensions: string[];
};

const malformed = (reason: string): TlogError => new TlogError("CHECKPOINT_MALFORMED", reason);

const MAX_ORIGIN = 255;

/** tlog-cosignature: an origin obeys the rules of a key name, and has at most 255 bytes of UTF-8. */
function assertOrigin(origin: string): void {
    if (!isKeyName(origin) || utf8Size(origin) > MAX_ORIGIN) throw malformed("the first line is not an origin");
}

function assertExtension(line: string): void {
    if (line === "" || line.includes("\n") || !isNoteText(line)) throw malformed("an extension line is empty or is not note text");
}

export function formatCheckpoint(c: Checkpoint): string {
    assertOrigin(c.origin);
    if (!isCount(c.size)) throw new TlogError("RANGE_INVALID", "a size is an integer from 0 to 2^53 - 1");
    assertHash(c.root);
    for (const item of c.extensions) assertExtension(item);
    const extensions = c.extensions.map((line) => `${line}\n`).join("");
    return `${c.origin}\n${String(c.size)}\n${encodeBase64(c.root)}\n${extensions}`;
}

export function parseCheckpoint(text: string): Checkpoint {
    const first = text.indexOf("\n");
    const second = text.indexOf("\n", first + 1);
    const third = text.indexOf("\n", second + 1);
    if (third === -1 || !text.endsWith("\n")) throw malformed("a checkpoint has at least three lines, and each ends with a newline");
    const origin = text.slice(0, first);
    assertOrigin(origin);
    const size = parseDecimal(text.slice(first + 1, second));
    if (size === undefined) throw malformed("the second line is not a tree size");
    const root = decodeBase64(text.slice(second + 1, third));
    assertHash(root);
    const extensions = third === text.length - 1 ? [] : text.slice(third + 1, -1).split("\n");
    for (const line of extensions) assertExtension(line);
    return { origin, size, root, extensions };
}

/**
 * Opens a checkpoint that a key with the name of its origin signed.
 *
 * tlog-proof: the signature is from a key configured for that origin. Without this rule, the key of one log in `keys`
 * can sign a tree for the origin of a different log.
 */
export async function openCheckpoint(note: string, keys: Vkey[], opts: Ed25519Opts = {}): Promise<Checkpoint> {
    const parsed = parseNote(note);
    refuseDuplicateKeys(parsed.signatures);
    const checkpoint = parseCheckpoint(parsed.text);
    const { verified } = await verifyNote(parsed, keys, opts);
    if (!verified.some((key) => key.name === checkpoint.origin)) throw new TlogError("ORIGIN_MISMATCH", "no key of the origin signed the checkpoint");
    return checkpoint;
}
