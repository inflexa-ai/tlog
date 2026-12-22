import { TlogError } from "./error.ts";
import { scratch } from "./scratch.ts";

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const INVALID = 64;
const SEXTETS = new Uint8Array(128).fill(INVALID);
for (const [i, symbol] of Array.from(ALPHABET).entries()) SEXTETS[symbol.charCodeAt(0)] = i;

const sextet = (text: string, at: number): number => SEXTETS[text.charCodeAt(at)] ?? INVALID;

const SYMBOLS = Uint8Array.from(ALPHABET, (symbol) => symbol.charCodeAt(0));
const PADDING = 0x3d;
const NEWLINE = 0x0a;
const symbol = (sextets: number): number => SYMBOLS[sextets & 63] ?? 0;

const decoder = new TextDecoder();

// Stryker disable next-line ArithmeticOperator: a larger buffer gives the same text
const encodedSize = (bytes: Uint8Array): number => Math.ceil(bytes.length / 3) * 4;

/** Writes the base64 text of `bytes` to `text`, from the place `at`, and returns the place after it. */
function encodeBase64Into(bytes: Uint8Array, text: Uint8Array, at: number): number {
    for (let i = 0; i < bytes.length; i += 3) {
        const group = ((bytes[i] ?? 0) << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
        text[at++] = symbol(group >> 18);
        text[at++] = symbol(group >> 12);
        text[at++] = symbol(group >> 6);
        text[at++] = symbol(group);
    }
    if (bytes.length % 3 > 0) text[at - 1] = PADDING;
    if (bytes.length % 3 === 1) text[at - 2] = PADDING;
    return at;
}

/** In Chromium, it takes half the time of `btoa`, which needs a string of the bytes first. */
export function encodeBase64(bytes: Uint8Array): string {
    const text = scratch(encodedSize(bytes));
    return decoder.decode(text.subarray(0, encodeBase64Into(bytes, text, 0)));
}

/** A line for each item. One call of the decoder makes all lines: in V8, the call costs more than the base64 of a hash. */
export function encodeBase64Lines(items: Uint8Array[]): string {
    const text = scratch(items.reduce((size, item) => size + encodedSize(item) + 1, 0));
    let at = 0;
    for (const item of items) {
        at = encodeBase64Into(item, text, at);
        text[at++] = NEWLINE;
    }
    return decoder.decode(text.subarray(0, at));
}

const paddingOf = (text: string): number => (text.endsWith("==") ? 2 : text.endsWith("=") ? 1 : 0);

/** The count of the bytes that the base64 text from the place `from` to the end of `text` holds. */
export function decodedSize(text: string, from: number): number {
    const size = text.length - from;
    if (size % 4 !== 0) throw notCanonical();
    return (size / 4) * 3 - paddingOf(text);
}

/**
 * Writes the bytes of a base64 text to `target`, from the place `at`. The text goes from the place `from` to the end of
 * `text`, and `decodedSize` gave its size. It is standard base64 with padding.
 * RFC 4648 section 3.5: a reader refuses an encoding that is not canonical.
 */
export function decodeBase64Into(text: string, from: number, target: Uint8Array, at: number): void {
    const padding = paddingOf(text);
    const full = padding === 0 ? text.length : text.length - 4;
    let seen = 0;
    for (let i = from; i < full; i += 4) {
        const a = sextet(text, i);
        const b = sextet(text, i + 1);
        const c = sextet(text, i + 2);
        const d = sextet(text, i + 3);
        seen |= a | b | c | d;
        target[at++] = (a << 2) | (b >> 4);
        target[at++] = (b << 4) | (c >> 2);
        target[at++] = (c << 6) | d;
    }
    if (padding > 0) {
        const a = sextet(text, full);
        const b = sextet(text, full + 1);
        const c = padding === 1 ? sextet(text, full + 2) : 0;
        seen |= a | b | c;
        target[at++] = (a << 2) | (b >> 4);
        if (padding === 1) target[at] = (b << 4) | (c >> 2);
        if ((padding === 1 ? c & 3 : b & 15) !== 0) throw notCanonical();
    }
    if (seen >= INVALID) throw notCanonical();
}

export function decodeBase64(text: string): Uint8Array<ArrayBuffer> {
    const bytes = new Uint8Array(decodedSize(text, 0));
    decodeBase64Into(text, 0, bytes, 0);
    return bytes;
}

const notCanonical = (): TlogError => new TlogError("BASE64_MALFORMED", "the text is not canonical base64");

const encoder = new TextEncoder();
export const encodeUtf8 = (text: string): Uint8Array<ArrayBuffer> => encoder.encode(text);

/** Writes the UTF-8 form of `text` to the start of `target`, and returns its size. */
export function encodeUtf8Into(text: string, target: Uint8Array): number {
    for (let i = 0; i < text.length; i++) {
        const unit = text.charCodeAt(i);
        // A short ASCII text is the usual case, and the call of the encoder costs more than the hash of the text.
        // Stryker disable next-line ConditionalExpression,EqualityOperator: the encoder gives the same bytes, and only costs time
        if (unit > 0x7f) return encoder.encodeInto(text, target).written;
        target[i] = unit;
    }
    return text.length;
}

// A UTF-16 unit is at most 3 bytes of UTF-8.
export const maxUtf8Size = (text: string): number => text.length * 3;

export const utf8Size = (text: string): number => encodeUtf8Into(text, scratch(maxUtf8Size(text)));

/** signed-note: a note is valid UTF-8, and newline is its only ASCII control character. */
// oxlint-disable-next-line eslint-js/no-restricted-syntax -- no builtin finds a control character, and a loop over the units is slower
export const isNoteText = (text: string): boolean => !/[^\n -\uffff]/.test(text) && text.isWellFormed();

/** An ASCII decimal with no leading zero, or `undefined` when the text is not one. */
export function parseDecimal(text: string): number | undefined {
    if (text === "" || (text.length > 1 && text.startsWith("0"))) return undefined;
    let value = 0;
    for (let i = 0; i < text.length; i++) {
        const digit = text.charCodeAt(i) - 48;
        if (digit < 0 || digit > 9) return undefined;
        // Above 2^53 the sum is not exact, but it stays above 2^53.
        value = value * 10 + digit;
    }
    if (!Number.isSafeInteger(value)) throw new TlogError("SIZE_UNSUPPORTED", "the number is above 2^53 - 1");
    return value;
}

/** The first four bytes as a big-endian integer. */
export const readUint32 = (bytes: Uint8Array): number => (((bytes[0] ?? 0) << 24) | ((bytes[1] ?? 0) << 16) | ((bytes[2] ?? 0) << 8) | (bytes[3] ?? 0)) >>> 0;

/** Writes an integer to the first four bytes, big-endian. */
export function writeUint32(bytes: Uint8Array, value: number): void {
    for (let i = 0; i < 4; i++) bytes[i] = value >>> (24 - 8 * i);
}
