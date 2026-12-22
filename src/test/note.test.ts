import { afterEach, describe, expect, test } from "bun:test";

import { ed25519Signer, openNote, parsePolicy, parseVkey, signNote, vkey } from "../index.ts";
import { expectRejection } from "./errors.ts";
import { testSigner, vectors } from "./fixtures.ts";
import { fromBase64, toBase64 } from "./vectors.ts";

const EXAMPLE_KEY = parseVkey("example.com/foo+530d903a+AekyeRrm56hApGFkyQR4ZCbV54Id2LKaANYcrnKv3U2k");
const EXAMPLE_NOTE =
    "This is an example message.\n\n— example.com/foo Uw2QOkn8srV1yJGh2VYRlL1Tnagv1YEq6TfXppzi2ONncAlTgK7Ztg1ERYNZXsYjOBH3mFXmRKuwHjG1Yu72IneyaQM=\n";

const TEXT = "one\n\ntwo\n";
const a = await testSigner("a.example", 1);
const b = await testSigner("b.example", 2);
const both = await signNote(TEXT, [a.signer, b.signer]);
const onlyA = await signNote(TEXT, [a.signer]);
const lineOf = (note: string, i: number): string => `${note.split("\n").at(i) ?? ""}\n`;
const lineA = lineOf(onlyA, -2);

/** The same line with one changed bit in the signature. */
function broken(line: string): string {
    const [dash = "", name = "", text = ""] = line.trimEnd().split(" ");
    const bytes = fromBase64(text);
    bytes.set([(bytes[20] ?? 0) ^ 1], 20);
    return `${dash} ${name} ${toBase64(bytes)}\n`;
}

describe("the write of a note", () => {
    test("each signature is a line in the order of the signers", async () => {
        expect(both).toStartWith(`${TEXT}\n— a.example `);
        expect(both.split("\n").map((line) => line.split(" ")[1])).toEqual([undefined, undefined, undefined, undefined, "a.example", "b.example", undefined]);
        expect(await openNote(both, [a.key, b.key])).toEqual({ text: TEXT, verified: [a.key, b.key], unknown: 0 });
    });

    test("Scenario: Text without a final newline", async () => {
        for (const text of ["", "text", "a\tb\n", "a\r\n", "\ud83d\n", "\u0000\n"]) await expectRejection(signNote(text, [a.signer]), "NOTE_MALFORMED");
    });

    test("Scenario: More signers than a reader accepts", async () => {
        const signers = Array.from({ length: 101 }, (_, i) => ({ ...a.signer, name: `signer${String(i)}.example` }));
        const largest = await signNote(TEXT, signers.slice(1));
        expect((await openNote(largest, [vkey("signer1.example", a.key.publicKey)])).unknown).toBe(99);
        await expectRejection(signNote(TEXT, signers), "NOTE_MALFORMED");
    });

    test("Scenario: Signature of a wrong size", async () => {
        for (const size of [0, 63, 65])
            await expectRejection(signNote(TEXT, [{ ...a.signer, sign: async () => Promise.resolve(new Uint8Array(size)) }]), "SIGNATURE_INVALID");
    });

    test("a note with no signer, two signers of one key, or a malformed signer is refused", async () => {
        await expectRejection(signNote(TEXT, []), "NOTE_MALFORMED");
        await expectRejection(signNote(TEXT, [a.signer, a.signer]), "SIGNATURE_DUPLICATE");
        await expectRejection(signNote(TEXT, [{ ...a.signer, name: "a b" }]), "KEY_MALFORMED");
        await expectRejection(signNote(TEXT, [{ ...a.signer, publicKey: new Uint8Array(31) }]), "KEY_MALFORMED");
    });

    test("one name with two keys, and one key with two names, are different signers", async () => {
        const sameName = await testSigner("a.example", 2);
        const sameKey = await testSigner("c.example", 1);
        const note = await signNote(TEXT, [a.signer, sameName.signer, sameKey.signer]);
        expect((await openNote(note, [a.key, sameName.key, sameKey.key])).verified).toEqual([a.key, sameName.key, sameKey.key]);
    });

    test("Scenario: Key pair of a different algorithm", async () => {
        const keys = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]);
        await expectRejection(ed25519Signer("a", keys), "KEY_UNSUPPORTED");
        await expectRejection(testSigner("a b", 1), "KEY_MALFORMED");
    });
});

describe("the open of a note", () => {
    for (const ed25519 of ["auto", "webcrypto", "noble"] as const) {
        test(`the example of the specification opens with ${ed25519}`, async () => {
            expect(await openNote(EXAMPLE_NOTE, [EXAMPLE_KEY], { ed25519 })).toEqual({
                text: "This is an example message.\n",
                verified: [EXAMPLE_KEY],
                unknown: 0,
            });
            await expectRejection(openNote(EXAMPLE_NOTE.replace("This", "That"), [EXAMPLE_KEY], { ed25519 }), "SIGNATURE_INVALID");
        });

        test(`a signature that does not have 64 bytes does not verify with ${ed25519}`, async () => {
            const bytes = fromBase64(lineA.split(" ")[2] ?? "");
            for (const wrong of [bytes.slice(0, 5), bytes.slice(0, -1), new Uint8Array([...bytes, 0])]) {
                await expectRejection(openNote(`${TEXT}\n— a.example ${toBase64(wrong)}\n`, [a.key], { ed25519 }), "SIGNATURE_INVALID");
            }
        });
    }

    test("Scenario: Known and unknown signatures", async () => {
        expect(await openNote(both, [a.key])).toEqual({ text: TEXT, verified: [a.key], unknown: 1 });
        expect(await openNote(`${onlyA}${broken(lineOf(both, -2))}`, [a.key])).toEqual({ text: TEXT, verified: [a.key], unknown: 1 });
        await expectRejection(openNote(both, []), "SIGNATURE_MISSING");
    });

    test("Scenario: Bad signature after a good one", async () => {
        await expectRejection(openNote(`${onlyA}${broken(lineOf(both, -2))}`, [a.key, b.key]), "SIGNATURE_INVALID");
    });

    test("Scenario: Two lines of one key", async () => {
        for (const second of [lineA, broken(lineA)]) await expectRejection(openNote(`${onlyA}${second}`, [a.key]), "SIGNATURE_DUPLICATE");
        expect((await openNote(`${both}${lineA}`, [b.key])).unknown).toBe(2);
    });

    test("Scenario: Same name, different key ID", async () => {
        const other = await testSigner("a.example", 9);
        const note = await signNote(TEXT, [a.signer, other.signer]);
        expect(await openNote(note, [a.key])).toEqual({ text: TEXT, verified: [a.key], unknown: 1 });
        await expectRejection(openNote(onlyA, [other.key]), "SIGNATURE_MISSING");
    });

    test("Scenario: Control character", async () => {
        for (const wrong of ["\t", "\r", "\u0000", "\ud83d"]) {
            await expectRejection(openNote(onlyA.replace("one", `one${wrong}`), [a.key]), "NOTE_MALFORMED");
        }
    });

    test("a note that breaks the format is refused", async () => {
        const [sign = ""] = lineA.trimEnd().split(" ").slice(2);
        const lines = [
            "",
            `- a.example ${sign}\n`,
            `—a.example ${sign}\n`,
            `— a.example\n`,
            `— ${sign}\n`,
            `—  ${sign}\n`,
            `— a+b ${sign}\n`,
            `— a\u00a0b ${sign}\n`,
            "\n",
        ];
        for (const line of lines) await expectRejection(openNote(`${TEXT}\n${line}`, [a.key]), "NOTE_MALFORMED");
        for (const note of ["", "\n", "\n\n", TEXT, onlyA.slice(0, -1), `${onlyA}${lineA.slice(0, -1)}`, "one\n— a AAAAAAA=\n", `x${lineA}`]) {
            await expectRejection(openNote(note, [a.key]), "NOTE_MALFORMED");
        }
        await expectRejection(openNote(`${TEXT}\n— a.example ${toBase64(fromBase64(sign).slice(0, 4))}\n`, [a.key]), "NOTE_MALFORMED");
        await expectRejection(openNote(`${TEXT}\n— a.example ${sign} \n`, [a.key]), "BASE64_MALFORMED");
        await expectRejection(openNote(`${TEXT}\n— a.example  ${sign}\n`, [a.key]), "BASE64_MALFORMED");
    });

    test("an unknown signature with set unused bits is refused, although Go accepts the text", async () => {
        await expectRejection(openNote(`${onlyA}— w.example AAAAAAB=\n`, [a.key]), "BASE64_MALFORMED");
        expect((await openNote(`${onlyA}— w.example AAAAAAA=\n`, [a.key])).unknown).toBe(1);
    });

    test("a note has at most 100 signature lines", async () => {
        const unknown = (count: number): string => "— w.example AAAAAAA=\n".repeat(count);
        expect((await openNote(`${onlyA}${unknown(99)}`, [a.key])).unknown).toBe(99);
        await expectRejection(openNote(`${onlyA}${unknown(100)}`, [a.key]), "NOTE_MALFORMED");
    });

    test("a known key whose ID is not the hash of its content is refused", async () => {
        await expectRejection(openNote(onlyA, [{ ...a.key, publicKey: b.key.publicKey }]), "KEY_ID_MISMATCH");
    });

    test("Scenario: Two known keys with one name and key ID", async () => {
        const [first, second] = [
            parseVkey("log.example+b07550d1+AbCfBiLuqiJ/KF6C3ftqauZdRnMPDefwMO1n4/gLVzVk"),
            parseVkey("log.example+b07550d1+AVSBirVomHKuFxS/J8boAoMkKLZO4f6Yf1fXd6i1IaM7"),
        ];
        const line = `— log.example ${toBase64(new Uint8Array([0xb0, 0x75, 0x50, 0xd1, ...new Uint8Array(64)]))}\n`;
        for (const keys of [
            [first, second],
            [second, first],
        ]) {
            await expectRejection(openNote(`${onlyA}${line}`, [a.key, ...keys]), "KEY_UNSUPPORTED");
            expect((await openNote(onlyA, [a.key, ...keys])).verified).toEqual([a.key]);
        }
        await expectRejection(openNote(onlyA, [a.key, a.key]), "KEY_UNSUPPORTED");
    });

    test("a cosignature key does not verify a plain signature", async () => {
        const { witnesses } = parsePolicy(vectors.policy);
        const { key } = witnesses.get("X1") ?? { key: a.key };
        // The key of this witness has the seed 10, so only the signature type refuses the plain signature.
        const { signer } = await testSigner(key.name, 10);
        expect(signer.publicKey).toEqual(key.publicKey);
        const signature = await signer.sign(new TextEncoder().encode(TEXT));
        const id = new Uint8Array(4);
        new DataView(id.buffer).setUint32(0, key.id);
        await expectRejection(openNote(`${TEXT}\n— ${key.name} ${toBase64(new Uint8Array([...id, ...signature]))}\n`, [key]), "KEY_ID_MISMATCH");
    });
});

describe("a runtime with no Ed25519 in WebCrypto", () => {
    const real = globalThis.crypto;
    const setCrypto = (value: object): void => {
        Object.defineProperty(globalThis, "crypto", { value, configurable: true, writable: true });
    };
    const refusing = (error: Error): object => ({ subtle: { importKey: () => Promise.reject(error) } });
    afterEach(() => {
        setCrypto(real);
    });

    const without = { "a page that is not a secure context": {}, "an old engine": refusing(new DOMException("Unrecognized name.", "NotSupportedError")) };
    for (const [name, value] of Object.entries(without)) {
        test(`Scenario: No WebCrypto Ed25519, in ${name}`, async () => {
            setCrypto(value);
            expect((await openNote(onlyA, [a.key])).verified).toEqual([a.key]);
            await expectRejection(openNote(`${TEXT}\n${broken(lineA)}`, [a.key]), "SIGNATURE_INVALID");
            await expectRejection(openNote(onlyA, [a.key], { ed25519: "webcrypto" }), "ED25519_UNSUPPORTED");
        });
    }

    test("each other error of WebCrypto goes to the caller, with no fallback", async () => {
        for (const error of [new DOMException("bad", "DataError"), new TypeError("bad"), Object.assign(new Error("bad"), { name: "NotSupportedError" })]) {
            setCrypto(refusing(error));
            expect(await openNote(onlyA, [a.key]).catch((thrown: unknown) => thrown)).toBe(error);
        }
    });

    test("a signature that WebCrypto refuses gets no second check, and `noble` does not call WebCrypto", async () => {
        setCrypto({ subtle: { importKey: async () => Promise.resolve({}), verify: async () => Promise.resolve(false) } });
        await expectRejection(openNote(onlyA, [a.key]), "SIGNATURE_INVALID");
        expect((await openNote(onlyA, [a.key], { ed25519: "noble" })).verified).toEqual([a.key]);
    });
});

test("@noble/curves obeys RFC 8032, and not ZIP 215", async () => {
    // ZIP 215 accepts this signature for each message: the key is the identity, and so is R, with S = 0.
    const identity = new Uint8Array(32).fill(1, 0, 1);
    const key = vkey("small.example", identity);
    const id = new Uint8Array(4);
    new DataView(id.buffer).setUint32(0, key.id);
    const note = `${TEXT}\n— small.example ${toBase64(new Uint8Array([...id, ...identity, ...new Uint8Array(32)]))}\n`;
    await expectRejection(openNote(note, [key], { ed25519: "noble" }), "SIGNATURE_INVALID");
});
