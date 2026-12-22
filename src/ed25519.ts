import { TlogError } from "./error.ts";

/** The implementation of the verification. `auto`, the default, uses `@noble/curves` only when WebCrypto has no Ed25519. */
export type Ed25519Opts = {
    ed25519?: "auto" | "webcrypto" | "noble";
};

// Some versions of `@types/node` have no global type `CryptoKey` or `CryptoKeyPair`. A declaration file that names one
// does not compile in a Node project without the `dom` library.
export type WebCryptoKey = Awaited<ReturnType<typeof crypto.subtle.importKey>>;
export type WebCryptoKeyPair = { privateKey: WebCryptoKey; publicKey: WebCryptoKey };

export const SIGNATURE_SIZE = 64;

/** The key, or `undefined` when WebCrypto has no Ed25519. A page that is not a secure context has no `subtle`. */
async function importKey(publicKey: Uint8Array): Promise<WebCryptoKey | undefined> {
    if (!("subtle" in crypto)) return undefined;
    try {
        // Stryker disable next-line BooleanLiteral: nothing exports the key, so its `extractable` flag has no effect
        return await crypto.subtle.importKey("raw", new Uint8Array(publicKey), "Ed25519", false, ["verify"]);
    } catch (error) {
        if (error instanceof DOMException && error.name === "NotSupportedError") return undefined;
        throw error;
    }
}

export async function verifyEd25519(
    publicKey: Uint8Array,
    message: Uint8Array<ArrayBuffer>,
    signature: Uint8Array<ArrayBuffer>,
    opts: Ed25519Opts,
): Promise<boolean> {
    if (signature.length !== SIGNATURE_SIZE) return false;
    const { ed25519: implementation } = opts;
    if (implementation !== "noble") {
        const key = await importKey(publicKey);
        if (key !== undefined) return crypto.subtle.verify("Ed25519", key, signature, message);
        if (implementation === "webcrypto") throw new TlogError("ED25519_UNSUPPORTED", "WebCrypto has no Ed25519 here");
    }
    const { ed25519 } = await import("@noble/curves/ed25519.js");
    // RFC 8032, not the ZIP 215 rules that the library uses by default: they accept encodings that WebCrypto refuses.
    return ed25519.verify(signature, message, publicKey, { zip215: false });
}

export async function signEd25519(privateKey: WebCryptoKey, message: Uint8Array): Promise<Uint8Array> {
    return new Uint8Array(await crypto.subtle.sign("Ed25519", privateKey, new Uint8Array(message)));
}
