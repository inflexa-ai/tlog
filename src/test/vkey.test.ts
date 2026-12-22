import { describe, expect, test } from "bun:test";

import { formatVkey, parseVkey, vkey } from "../index.ts";
import { expectCode } from "./errors.ts";
import { fromBase64, toBase64 } from "./vectors.ts";

// The example of c2sp.org/signed-note.
const EXAMPLE = "example.com/foo+530d903a+AekyeRrm56hApGFkyQR4ZCbV54Id2LKaANYcrnKv3U2k";
const PUBLIC_KEY = parseVkey(EXAMPLE).publicKey;

const typed = (type: number, size: number): string => toBase64(new Uint8Array(1 + size).fill(type, 0, 1));

describe("verifier keys", () => {
    test("Scenario: Example of the specification", () => {
        const key = parseVkey(EXAMPLE);
        expect(key).toEqual({ name: "example.com/foo", id: 0x530d903a, publicKey: fromBase64("AekyeRrm56hApGFkyQR4ZCbV54Id2LKaANYcrnKv3U2k").slice(1) });
        expect(formatVkey(key)).toBe(EXAMPLE);
        expect(vkey(key.name, key.publicKey)).toEqual(key);
    });

    test("a key of each first ID digit reads back, also with a leading zero or an ID above 2^31", () => {
        const digits = new Set<string>();
        for (let i = 0; i < 200; i++) {
            const key = vkey(`log${String(i)}.example`, PUBLIC_KEY);
            const text = formatVkey(key);
            digits.add(text.split("+")[1]?.at(0) ?? "");
            expect(parseVkey(text)).toEqual(key);
            expect(text.split("+")[1]).toBe(key.id.toString(16).padStart(8, "0"));
        }
        expect(digits.size).toBe(16);
    });

    test("the key holds a copy of the public key", () => {
        // The `slice` of a `Buffer` of Node shares its memory.
        for (const bytes of [PUBLIC_KEY.slice(), Buffer.from(PUBLIC_KEY)]) {
            const key = vkey("a", bytes);
            bytes.fill(0);
            expect(key.publicKey).toEqual(PUBLIC_KEY);
        }
    });

    test("the ID of a name that is not ASCII covers its UTF-8 bytes", async () => {
        for (const name of [`日本語é\u{1f600}${"ü".repeat(600)}`, "日".repeat(400)]) {
            const input = new Uint8Array([...new TextEncoder().encode(name), 0x0a, 1, ...PUBLIC_KEY]);
            const digest = new DataView(await crypto.subtle.digest("SHA-256", input));
            expect(vkey(name, PUBLIC_KEY).id).toBe(digest.getUint32(0));
        }
    });

    test("Scenario: Key name", () => {
        const spaces = ["\t", "\n", "\r", " ", "\u0085", "\u00a0", "\u1680", "\u2003", "\u2028", "\u2029", "\u202f", "\u205f", "\u3000"];
        for (const wrong of ["+", "\u0000", "\u001f", "\ud83d", "\ude00", ...spaces]) {
            for (const name of [wrong, `a${wrong}`, `${wrong}a`]) expectCode(() => vkey(name, PUBLIC_KEY), "KEY_MALFORMED");
        }
        expectCode(() => vkey("", PUBLIC_KEY), "KEY_MALFORMED");
        for (const name of ["!", "*", ",", "~", "a-b_c/d", "é", "\u{1f600}", "\u200b"]) expect(vkey(name, PUBLIC_KEY).name).toBe(name);
    });

    test("a text that is not a verifier key is refused", () => {
        const [name = "", id = "", key = ""] = EXAMPLE.split("+");
        for (const text of ["", name, `${name}+${id}`, `+${id}+${key}`, `a b+${id}+${key}`]) expectCode(() => parseVkey(text), "KEY_MALFORMED");
        for (const size of [0, 31, 33]) expectCode(() => parseVkey(`${name}+${id}+${typed(1, size)}`), "KEY_MALFORMED");
        for (const size of [0, 31, 33]) expectCode(() => vkey(name, new Uint8Array(size)), "KEY_MALFORMED");
        for (const text of [`${name}+${id}+${key}=`, `${name}+${id}+ ${key}`, `${EXAMPLE}\n`]) expectCode(() => parseVkey(text), "BASE64_MALFORMED");
    });

    test("an ID that is not the hash of the content, or not 8 lowercase digits, is refused", () => {
        for (const text of [
            EXAMPLE.replace("530d903a", "530d903b"),
            EXAMPLE.replace("530d903a", "530D903A"),
            EXAMPLE.replace("530d903a", ""),
            EXAMPLE.replace("530d903a", "530d903"),
            EXAMPLE.replace("530d903a", "530d903a0"),
            EXAMPLE.replace("foo", "bar"),
        ]) {
            expectCode(() => parseVkey(text), "KEY_ID_MISMATCH");
        }
        const key = parseVkey(EXAMPLE);
        for (const wrong of [
            { ...key, id: key.id + 1 },
            { ...key, name: "example.com/bar" },
            { ...key, publicKey: key.publicKey.slice(1) },
        ]) {
            expectCode(() => formatVkey(wrong), "KEY_ID_MISMATCH");
        }
    });

    test("Scenario: Cosignature key", () => {
        for (const type of [0, 2, 4, 6, 255]) expectCode(() => parseVkey(`a+00000000+${typed(type, 32)}`), "KEY_UNSUPPORTED");
        // The key before it has the same name, so its type is still in the shared buffer.
        parseVkey(formatVkey(vkey("a", PUBLIC_KEY)));
        expectCode(() => parseVkey("a+00000000+"), "KEY_UNSUPPORTED");
    });
});
