import { describe, expect, test } from "bun:test";

import * as fc from "fast-check";

import {
    decodeBase64,
    decodeBase64Into,
    decodedSize,
    encodeBase64,
    encodeBase64Lines,
    encodeUtf8Into,
    isNoteText,
    parseDecimal,
    readUint32,
    writeUint32,
} from "../encoding.ts";
import { expectCode } from "./errors.ts";
import { toBase64 } from "./vectors.ts";

/** The bytes of a text that is the one canonical encoding of them, or `undefined`. `atob` accepts more texts than that. */
function canonical(text: string): string | undefined {
    try {
        const binary = atob(text);
        return btoa(binary) === text ? binary : undefined;
    } catch {
        return undefined;
    }
}

function expectSameAnswer(text: string): void {
    const expected = canonical(text);
    if (expected === undefined) expectCode(() => decodeBase64(text), "BASE64_MALFORMED");
    else expect(decodeBase64(text)).toEqual(Uint8Array.from(expected, (unit) => unit.charCodeAt(0)));
}

describe("base64", () => {
    test("each length writes the bytes of btoa and reads back", () => {
        for (const size of [...Array.from({ length: 70 }, (_, i) => i), 8191, 8192, 8193, 20_000]) {
            const bytes = Uint8Array.from({ length: size }, (_, i) => (i * 37 + 200) % 256);
            const text = encodeBase64(bytes);
            expect(text).toBe(toBase64(bytes));
            expect(decodeBase64(text)).toEqual(bytes);
        }
    });

    test("an extra of a megabyte does not pass the argument limit of the engine", () => {
        const bytes = new Uint8Array(1_000_000).fill(7);
        expect(decodeBase64(encodeBase64(bytes))).toEqual(bytes);
    });

    test("the lines of a list are the base64 of each item, with a newline after each", () => {
        const items = [3, 0, 32, 1, 2, 5000].map((size) => new Uint8Array(size).fill(size + 200));
        for (const list of [[], items.slice(0, 1), items.slice(0, 5), items])
            expect(encodeBase64Lines(list)).toBe(list.map((item) => `${toBase64(item)}\n`).join(""));
    });

    test("a decode of the end of a text into a larger buffer writes only its bytes", () => {
        for (const [text, bytes] of [
            ["AQ==", [1]],
            ["AQI=", [1, 2]],
            ["AQID", [1, 2, 3]],
        ] as const) {
            const target = new Uint8Array(6).fill(9);
            expect(decodedSize(`+${text}`, 1)).toBe(bytes.length);
            decodeBase64Into(`+${text}`, 1, target, 1);
            expect(Array.from(target)).toEqual([9, ...bytes, ...Array.from({ length: 5 - bytes.length }, () => 9)]);
        }
    });

    test("each last group is read only in its canonical form", () => {
        const symbols = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for (const a of symbols) {
            for (const text of [`${a}A==`, `A${a}==`, `${a}AA=`, `A${a}A=`, `AA${a}=`, `${a}AAA`, `A${a}AA`, `AA${a}A`, `AAA${a}`]) {
                expectSameAnswer(text);
                expectSameAnswer(`AAAA${text}`);
            }
        }
    });

    test("a text with absent or misplaced padding, white space, or a symbol of a different alphabet is refused", () => {
        const wrong = ["A", "AA", "AAA", "A=", "AA=", "A===", "=", "==", "===", "====", "AA=A", "AA==AAAA", "AAA=AAAA", "=AAA", "A=AA", "AAAA====", "AAAA="];
        const spaced = [" AAA", "AA A", "AAA\n", "AAAA\n", "AAAA\n\n\n\n", "AA==\n", "\tAAA"];
        const symbols = ["AA-A", "AA_A", "AA.A", "AAA~", "\u0000AAA", "AAAé", "AAA\u0141", "AAA\u{1f600}", "é===", "Aé==", "éA==", "éAA=", "AéA=", "AAé="];
        for (const text of [...wrong, ...spaced, ...symbols]) expectCode(() => decodeBase64(text), "BASE64_MALFORMED");
    });

    test("each text has the answer of decode, encode, and compare", () => {
        const text = fc.string({ unit: fc.constantFrom(...Array.from("ABQgwxyz0189+/=-_ \n")), maxLength: 12 });
        fc.assert(fc.property(text, expectSameAnswer), { seed: 1, numRuns: 5000 });
    });
});

describe("decimals", () => {
    test("a decimal without a leading zero is its value, up to 2^53 - 1", () => {
        for (const value of [0, 1, 9, 10, 1234567890, Number.MAX_SAFE_INTEGER]) expect(parseDecimal(String(value))).toBe(value);
    });

    test("each other text is not a decimal", () => {
        for (const text of ["", "00", "01", "-1", "+1", "1.0", "1e3", " 1", "1 ", "1\n", "0x1", "1/", "1:", "١", "９"])
            expect(parseDecimal(text)).toBeUndefined();
    });

    test("a value above 2^53 - 1 is refused, also one that no number can hold", () => {
        for (const text of ["9007199254740992", "9007199254740993", "18446744073709551616", "9".repeat(400)]) {
            expectCode(() => parseDecimal(text), "SIZE_UNSUPPORTED");
        }
    });
});

test("the UTF-8 form of a text goes to the start of the buffer, and only there", () => {
    for (const text of ["", "abc", "\u007f", "\u0080", "aé日\u{1f600}"]) {
        const bytes = new TextEncoder().encode(text);
        const target = new Uint8Array(20).fill(9);
        expect(encodeUtf8Into(text, target)).toBe(bytes.length);
        expect(target).toEqual(new Uint8Array([...bytes, ...new Uint8Array(20 - bytes.length).fill(9)]));
    }
});

test("note text holds each character except the ASCII controls and a lone surrogate", () => {
    for (let unit = 0; unit < 0x20; unit++) expect(isNoteText(`a${String.fromCharCode(unit)}b`)).toBe(unit === 0x0a);
    for (const text of ["", " ", "~", "\u007f", "\u0080", "—", "\uffff", "\u{1f600}"]) expect(isNoteText(text)).toBe(true);
    for (const text of ["\ud83d", "\ude00", "\ude00\ud83d"]) expect(isNoteText(text)).toBe(false);
});

test("a 32-bit integer is four big-endian bytes, and no byte after them changes", () => {
    for (const [value, bytes] of [
        [0x01020304, [1, 2, 3, 4]],
        [0xfffefdfc, [255, 254, 253, 252]],
    ] as const) {
        const target = new Uint8Array(5).fill(9);
        writeUint32(target, value);
        expect(Array.from(target)).toEqual([...bytes, 9]);
        expect(readUint32(target)).toBe(value);
    }
});
