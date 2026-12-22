import { sha256 } from "@noble/hashes/sha2.js";

import { decodeBase64Into, decodedSize, encodeBase64, encodeUtf8Into, maxUtf8Size, readUint32 } from "./encoding.ts";
import { TlogError } from "./error.ts";
import { scratch } from "./scratch.ts";

/** A verifier key of signed-note. `id` commits to the name, the signature type, and the public key. */
export type Vkey = {
    name: string;
    id: number;
    publicKey: Uint8Array;
};

/** The signature types of signed-note that this package knows, each with the size of its public key. */
export const ED25519 = { type: 0x01, size: 32 };
export const ED25519_COSIGNATURE = { type: 0x04, size: 32 };
export const ML_DSA_44_COSIGNATURE = { type: 0x06, size: 1312 };
type KeyType = typeof ED25519;

// oxlint-disable-next-line eslint-js/no-restricted-syntax -- only a pattern reads the Unicode property White_Space
const NOT_IN_NAME = /[^!-*,-\u{10ffff}]|[\p{White_Space}\p{Surrogate}]/u;

/** signed-note: a key name is not empty and has no Unicode space, no plus, and no ASCII control character. */
export const isKeyName = (name: string): boolean => name !== "" && !NOT_IN_NAME.test(name);

const malformed = (reason: string): TlogError => new TlogError("KEY_MALFORMED", reason);

function assertKeySize(size: number, keyType: KeyType): void {
    if (size !== keyType.size) throw malformed(`a public key of this type has ${String(keyType.size)} bytes, not ${String(size)}`);
}

/** Starts the input of a key ID with the name and a newline, and returns the place of the signature type. */
function writeName(name: string, input: Uint8Array): number {
    if (!isKeyName(name)) throw malformed(`not a key name: ${JSON.stringify(name)}`);
    const size = encodeUtf8Into(name, input);
    input[size] = 0x0a;
    return size + 1;
}

const keyIdInput = (name: string, materialSize: number): Uint8Array => scratch(maxUtf8Size(name) + 1 + materialSize);

/** signed-note: the ID is `SHA-256(name || 0x0A || type || public key)[:4]`, big-endian. */
const keyId = (input: Uint8Array, size: number): number => readUint32(sha256(input.subarray(0, size)));

function idOf(name: string, publicKey: Uint8Array, keyType: KeyType): number {
    assertKeySize(publicKey.length, keyType);
    const input = keyIdInput(name, 1 + publicKey.length);
    const at = writeName(name, input);
    input[at] = keyType.type;
    input.set(publicKey, at + 1);
    return keyId(input, at + 1 + publicKey.length);
}

/** The Ed25519 key of a log. It holds a copy of `publicKey`. */
export const vkey = (name: string, publicKey: Uint8Array): Vkey => ({ name, id: idOf(name, publicKey, ED25519), publicKey: new Uint8Array(publicKey) });

export function parseTypedVkey(text: string, types: KeyType[]): Vkey {
    // The base64 text can hold a plus, thus only the first two split.
    const first = text.indexOf("+");
    const second = text.indexOf("+", first + 1);
    if (second === -1) throw malformed("a verifier key is <name>+<id>+<key>");
    const name = text.slice(0, first);
    const size = decodedSize(text, second + 1);
    // The base64 text holds the last part of the input of the ID, thus it needs no buffer of its own.
    const input = keyIdInput(name, size);
    const at = writeName(name, input);
    decodeBase64Into(text, second + 1, input, at);
    const keyType = size === 0 ? undefined : types.find(({ type }) => type === input[at]);
    if (keyType === undefined) throw new TlogError("KEY_UNSUPPORTED", "the signature type of the key is not supported here");
    assertKeySize(size - 1, keyType);
    const id = keyId(input, at + size);
    if (!isIdText(text, first + 1, second, id)) throw new TlogError("KEY_ID_MISMATCH", "the id is not the hash of the key, in 8 lowercase hex digits");
    return { name, id, publicKey: input.slice(at + 1, at + size) };
}

// `toString(16)` of an integer above 2^31 costs more than the hash of the key in V8.
const HEX_BYTES = Array.from({ length: 256 }, (_, byte) => byte.toString(16).padStart(2, "0"));

const hexByte = (value: number): string => String(HEX_BYTES[value & 255]);

const idText = (id: number): string => `${hexByte(id >> 24)}${hexByte(id >> 16)}${hexByte(id >> 8)}${hexByte(id)}`;

const HEX_DIGITS = "0123456789abcdef";

/** Compares a part of `text` with `idText(id)`, with no new string. */
function isIdText(text: string, from: number, to: number, id: number): boolean {
    if (to - from !== 8) return false;
    for (let i = 0; i < 8; i++) if (text.charCodeAt(from + i) !== HEX_DIGITS.charCodeAt((id >>> (28 - 4 * i)) & 15)) return false;
    return true;
}

/** The signature type of a key. It is not a field of `Vkey`: the ID shows which one it is. */
export function typeOf(key: Vkey, types: KeyType[]): number {
    for (const keyType of types) {
        if (keyType.size === key.publicKey.length && idOf(key.name, key.publicKey, keyType) === key.id) return keyType.type;
    }
    throw new TlogError("KEY_ID_MISMATCH", "the id of the key is not the hash of its content");
}

export function formatTypedVkey(key: Vkey, types: KeyType[]): string {
    const material = new Uint8Array(1 + key.publicKey.length);
    material[0] = typeOf(key, types);
    material.set(key.publicKey, 1);
    return `${key.name}+${idText(key.id)}+${encodeBase64(material)}`;
}

export const parseVkey = (text: string): Vkey => parseTypedVkey(text, [ED25519]);

export const formatVkey = (key: Vkey): string => formatTypedVkey(key, [ED25519]);
