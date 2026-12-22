import { describe, expect, test } from "bun:test";

import { type Checkpoint, formatCheckpoint, openCheckpoint, parseCheckpoint, signNote } from "../index.ts";
import { expectCode, expectRejection } from "./errors.ts";
import { testSigner } from "./fixtures.ts";
import { toBase64 } from "./vectors.ts";

const root = new Uint8Array(32).fill(7);
const ROOT = toBase64(root);
const checkpoint: Checkpoint = { origin: "a.example", size: 12, root, extensions: ["first extension", "second — extension"] };
const a = await testSigner("a.example", 1);
const b = await testSigner("b.example", 2);

describe("the text of a checkpoint", () => {
    test("Scenario: Round trip", () => {
        const text = `a.example\n12\n${ROOT}\nfirst extension\nsecond — extension\n`;
        expect(formatCheckpoint(checkpoint)).toBe(text);
        expect(parseCheckpoint(text)).toEqual(checkpoint);
        const plain = { ...checkpoint, size: 0, extensions: [] };
        expect(formatCheckpoint(plain)).toBe(`a.example\n0\n${ROOT}\n`);
        expect(parseCheckpoint(formatCheckpoint(plain))).toEqual(plain);
    });

    test("Scenario: Size limit", () => {
        const text = (size: string): string => `a.example\n${size}\n${ROOT}\n`;
        expect(parseCheckpoint(text("9007199254740991")).size).toBe(Number.MAX_SAFE_INTEGER);
        expectCode(() => parseCheckpoint(text("9007199254740992")), "SIZE_UNSUPPORTED");
        for (const size of [-1, 0.5, Number.NaN, 2 ** 53]) expectCode(() => formatCheckpoint({ ...checkpoint, size }), "RANGE_INVALID");
    });

    test("Scenario: Line injection", () => {
        expectCode(() => formatCheckpoint({ ...checkpoint, origin: "a.example\n13" }), "CHECKPOINT_MALFORMED");
        for (const line of ["", "a\n", "a\nb", "\n", "a\tb", "a\r", "\ud83d"]) {
            expectCode(() => formatCheckpoint({ ...checkpoint, extensions: ["first", line] }), "CHECKPOINT_MALFORMED");
        }
    });

    test("Scenario: Size with a leading zero", () => {
        for (const size of ["01", "+1", "1.0", "", " 1"]) expectCode(() => parseCheckpoint(`a.example\n${size}\n${ROOT}\n`), "CHECKPOINT_MALFORMED");
    });

    test("an origin has 1 to 255 bytes of UTF-8, and no space or plus", () => {
        for (const origin of ["a".repeat(255), "é".repeat(127), "日".repeat(85), "a"]) {
            expect(parseCheckpoint(formatCheckpoint({ ...checkpoint, origin })).origin).toBe(origin);
        }
        for (const origin of ["", "a".repeat(256), "é".repeat(128), "日".repeat(86), "a b", "a+b", "a\u00a0b", "a\u0000"]) {
            expectCode(() => formatCheckpoint({ ...checkpoint, origin }), "CHECKPOINT_MALFORMED");
            expectCode(() => parseCheckpoint(`${origin}\n12\n${ROOT}\n`), "CHECKPOINT_MALFORMED");
        }
    });

    test("a text that breaks the format is refused", () => {
        const wrong = ["", "\n", "a.example", "a.example\n", "a.example\n12", "a.example\n12\n", `a.example\n12\n${ROOT}`, `a.example\n12\n${ROOT}\next`];
        for (const text of [...wrong, `a.example\n12\n${ROOT}\n\n`, `a.example\n12\n${ROOT}\n\next\n`, `a.example\n12\n${ROOT}\na\tb\n`]) {
            expectCode(() => parseCheckpoint(text), "CHECKPOINT_MALFORMED");
        }
    });

    test("a root hash is canonical base64 of 32 bytes", () => {
        expectCode(() => parseCheckpoint(`a.example\n12\n${ROOT.replace("c=", "d=")}\n`), "BASE64_MALFORMED");
        for (const size of [0, 31, 33]) {
            const wrong = new Uint8Array(size);
            expectCode(() => parseCheckpoint(`a.example\n12\n${toBase64(wrong)}\n`), "HASH_MALFORMED");
            expectCode(() => formatCheckpoint({ ...checkpoint, root: wrong }), "HASH_MALFORMED");
        }
    });
});

describe("the open of a signed checkpoint", () => {
    const text = formatCheckpoint(checkpoint);

    test("a checkpoint opens under the key of its origin, also with other signatures", async () => {
        expect(await openCheckpoint(await signNote(text, [a.signer]), [b.key, a.key])).toEqual(checkpoint);
        expect(await openCheckpoint(await signNote(text, [b.signer, a.signer]), [b.key, a.key])).toEqual(checkpoint);
        expect(await openCheckpoint(await signNote(text, [b.signer, a.signer]), [a.key], { ed25519: "noble" })).toEqual(checkpoint);
    });

    test("Scenario: Key of a different log", async () => {
        const note = await signNote(text, [b.signer]);
        await expectRejection(openCheckpoint(note, [a.key, b.key]), "ORIGIN_MISMATCH");
        await expectRejection(openCheckpoint(note, [a.key]), "SIGNATURE_MISSING");
        // The line of the log is there, but its key is not a known key.
        await expectRejection(openCheckpoint(await signNote(text, [a.signer, b.signer]), [b.key]), "ORIGIN_MISMATCH");
    });

    test("Scenario: Two lines of an unknown key", async () => {
        const note = await signNote(text, [a.signer, b.signer]);
        const [last = ""] = note.split("\n").slice(-2);
        await expectRejection(openCheckpoint(`${note}${last}\n`, [a.key]), "SIGNATURE_DUPLICATE");
    });

    test("a signed text that is not a checkpoint, and a checkpoint with a changed size, are refused", async () => {
        await expectRejection(openCheckpoint(await signNote("a.example\n", [a.signer]), [a.key]), "CHECKPOINT_MALFORMED");
        await expectRejection(openCheckpoint((await signNote(text, [a.signer])).replace("\n12\n", "\n13\n"), [a.key]), "SIGNATURE_INVALID");
    });

    test("the option for the implementation reaches the verification", async () => {
        const note = await signNote(text, [a.signer]);
        const real = globalThis.crypto;
        Object.defineProperty(globalThis, "crypto", { value: {}, configurable: true, writable: true });
        try {
            await expectRejection(openCheckpoint(note, [a.key], { ed25519: "webcrypto" }), "ED25519_UNSUPPORTED");
        } finally {
            Object.defineProperty(globalThis, "crypto", { value: real, configurable: true, writable: true });
        }
    });
});
