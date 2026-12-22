import { ed25519Signer, type NoteSigner, vkey, type Vkey } from "../index.ts";
import { keyPair, type Vectors } from "./vectors.ts";

// SAFETY: `interop/` makes the file from the Go type of this shape, and CI compares the file with its output.
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a schema of the vectors would only repeat the type
export const vectors = (await Bun.file(`${import.meta.dirname}/vectors.json`).json()) as Vectors;

/** A signer with a fixed key, and its verifier key. */
export async function testSigner(name: string, seed: number): Promise<{ signer: NoteSigner; key: Vkey }> {
    const signer = await ed25519Signer(name, await keyPair(new Uint8Array(32).fill(seed)));
    return { signer, key: vkey(name, signer.publicKey) };
}
