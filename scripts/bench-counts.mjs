// Counts the calls of the primitives in each case of the benchmark, and writes the means for one call as JSON. The counts
// do not depend on the runtime.
import { registerHooks } from "node:module";

import vectors from "../src/test/vectors.json" with { type: "json" };

// 6,400 calls visit each input of a case one hundred times.
const CALLS = 6400;
const total = { sign: 0, verify: 0 };

globalThis.countSha256 = (bytes) => {
    // SHA-256 adds nine bytes, and works on blocks of 64 bytes. Inputs with one count of blocks take one time.
    const blocksOf = (size) => Math.ceil((size + 9) / 64);
    const size = SHA256_SIZES.find((candidate) => blocksOf(candidate) === blocksOf(bytes));
    const primitive = `sha256-${size}`;
    total[primitive] = (total[primitive] ?? 0) + 1;
};

const real = import.meta.resolve("@noble/hashes/sha2.js");
const counting = `
import { sha256 as real } from ${JSON.stringify(real)};
export const sha256 = Object.assign((data) => (countSha256(data.length), real(data)), {
    create() {
        const hash = real.create();
        let bytes = 0;
        const counted = {
            update: (data) => (hash.update(data), (bytes += data.length), counted),
            digest: () => (countSha256(bytes), hash.digest()),
        };
        return counted;
    },
});`;
registerHooks({
    resolve: (specifier, context, next) =>
        specifier === "@noble/hashes/sha2.js" && !context.parentURL.startsWith("data:")
            ? { url: `data:text/javascript,${encodeURIComponent(counting)}`, shortCircuit: true }
            : next(specifier, context),
});

for (const method of ["sign", "verify"]) {
    const call = crypto.subtle[method].bind(crypto.subtle);
    crypto.subtle[method] = async (...args) => {
        total[method]++;
        return call(...args);
    };
}

async function measure(call) {
    const first = call(0);
    await first;
    const calls = first instanceof Promise ? CALLS / 100 : CALLS;
    const before = { ...total };
    // oxlint-disable-next-line no-await-in-loop -- the counts of one case at a time
    for (let i = 0; i < calls; i++) await call(i);
    return Object.fromEntries(Object.entries(total).map(([primitive, count]) => [primitive, (count - (before[primitive] ?? 0)) / calls]));
}

// The load of the package hashes the root of the empty tree, thus the sizes come first.
const { benchCases, SHA256_SIZES } = await import("./bench-cases.mjs");
const tlog = await import("@inflexa-ai/tlog");
const counts = {};
// oxlint-disable-next-line no-await-in-loop -- the counts of one case at a time
for (const [name, call] of Object.entries(await benchCases(tlog, vectors.policy))) counts[name] = await measure(call);
process.stdout.write(JSON.stringify(counts));
