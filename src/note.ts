import { type Ed25519Opts, SIGNATURE_SIZE, signEd25519, verifyEd25519, type WebCryptoKeyPair } from "./ed25519.ts";
import { decodeBase64, encodeBase64, encodeUtf8, isNoteText, readUint32, writeUint32 } from "./encoding.ts";
import { TlogError } from "./error.ts";
import { ED25519, isKeyName, typeOf, vkey, type Vkey } from "./vkey.ts";

export type NoteSigner = {
    name: string;
    publicKey: Uint8Array;
    sign(msg: Uint8Array): Promise<Uint8Array>;
};

type NoteSignature = {
    name: string;
    id: number;
    signature: Uint8Array<ArrayBuffer>;
};

type ParsedNote = {
    text: string;
    signatures: NoteSignature[];
};

const PREFIX = "— ";
const ID_SIZE = 4;

// signed-note: a verifier limits the signatures of a note, and accepts at least 16. This is the limit of `sumdb/note`.
const MAX_SIGNATURES = 100;

const malformed = (reason: string): TlogError => new TlogError("NOTE_MALFORMED", reason);

export async function ed25519Signer(name: string, keys: WebCryptoKeyPair): Promise<NoteSigner> {
    if (keys.publicKey.algorithm.name !== "Ed25519") throw new TlogError("KEY_UNSUPPORTED", "the key pair is not an Ed25519 key pair");
    const { publicKey } = vkey(name, new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey)));
    return { name, publicKey, sign: async (msg) => signEd25519(keys.privateKey, msg) };
}

// A key name holds no plus, thus two keys cannot have one label.
const label = (key: { name: string; id: number }): string => `${key.name}+${String(key.id)}`;

/** tlog-checkpoint: two signature lines must not have the same key name and the same key id. */
export function refuseDuplicateKeys(keys: { name: string; id: number }[]): void {
    // Stryker disable next-line ConditionalExpression,EqualityOperator: one key has no duplicate, and this check only saves the time of the set
    if (keys.length < 2) return;
    if (new Set(keys.map(label)).size !== keys.length) throw new TlogError("SIGNATURE_DUPLICATE", "two signature lines are from one key");
}

export async function signNote(text: string, signers: NoteSigner[]): Promise<string> {
    if (!isNoteText(text) || !text.endsWith("\n")) throw malformed("the text is not note text that ends with a newline");
    if (signers.length === 0) throw malformed("a note has at least one signature");
    if (signers.length > MAX_SIGNATURES) throw malformed(`a note has at most ${String(MAX_SIGNATURES)} signatures`);
    const labeled = signers.map((signer) => ({ signer, ...vkey(signer.name, signer.publicKey) }));
    refuseDuplicateKeys(labeled);
    const message = encodeUtf8(text);
    let note = `${text}\n`;
    for (const { signer, name, id } of labeled) {
        // oxlint-disable-next-line no-await-in-loop -- a note has few signers, and their lines keep the order
        const signature = await signer.sign(message);
        if (signature.length !== SIGNATURE_SIZE) throw new TlogError("SIGNATURE_INVALID", `the signer ${name} did not return ${String(SIGNATURE_SIZE)} bytes`);
        const bytes = new Uint8Array(ID_SIZE + signature.length);
        writeUint32(bytes, id);
        bytes.set(signature, ID_SIZE);
        note += `${PREFIX}${name} ${encodeBase64(bytes)}\n`;
    }
    return note;
}

function parseSignature(line: string): NoteSignature {
    const space = line.indexOf(" ", PREFIX.length);
    const name = line.slice(PREFIX.length, space);
    if (!line.startsWith(PREFIX) || space === -1 || !isKeyName(name)) throw malformed("a signature line is not `— <name> <signature>`");
    const bytes = decodeBase64(line.slice(space + 1));
    if (bytes.length <= ID_SIZE) throw malformed("a signature has a key id and at least one byte");
    return { name, id: readUint32(bytes), signature: bytes.subarray(ID_SIZE) };
}

export function parseNote(note: string): ParsedNote {
    if (!isNoteText(note)) throw malformed("a note has no control character other than newline, and no lone surrogate");
    const end = note.lastIndexOf("\n\n");
    if (end === -1 || !note.endsWith("\n")) throw malformed("a note is a text, an empty line, and signature lines");
    const lines = note.slice(end + 2, -1).split("\n");
    if (lines.length > MAX_SIGNATURES) throw malformed(`a note has at most ${String(MAX_SIGNATURES)} signatures`);
    return { text: note.slice(0, end + 1), signatures: lines.map(parseSignature) };
}

export async function verifyNote(
    { text, signatures }: ParsedNote,
    keys: Vkey[],
    opts: Ed25519Opts,
): Promise<{ text: string; verified: Vkey[]; unknown: number }> {
    const byLabel = new Map<string, Vkey[]>();
    for (const key of keys) {
        const same = byLabel.get(label(key));
        if (same === undefined) byLabel.set(label(key), [key]);
        else same.push(key);
    }
    const known = signatures.flatMap(({ name, id, signature }) => {
        const matches = byLabel.get(label({ name, id })) ?? [];
        // A key id has 32 bits, thus a search finds two keys with one id. Nothing shows which of them the line names.
        if (matches.length > 1) throw new TlogError("KEY_UNSUPPORTED", `two known keys have the name ${name} and one key id`);
        return matches.map((key) => ({ key, signature }));
    });
    const verified = known.map(({ key }) => key);
    if (known.length === 0) throw new TlogError("SIGNATURE_MISSING", "no signature is from a known key");
    refuseDuplicateKeys(verified);
    const message = encodeUtf8(text);
    for (const { key, signature } of known) {
        typeOf(key, [ED25519]);
        // oxlint-disable-next-line no-await-in-loop -- a note has few known signatures, and one bad signature stops the check
        const isValid = await verifyEd25519(key.publicKey, message, signature, opts);
        if (!isValid) throw new TlogError("SIGNATURE_INVALID", `a signature of ${key.name} does not verify`);
    }
    return { text, verified, unknown: signatures.length - known.length };
}

export async function openNote(note: string, keys: Vkey[], opts: Ed25519Opts = {}): Promise<{ text: string; verified: Vkey[]; unknown: number }> {
    return verifyNote(parseNote(note), keys, opts);
}
