// Loads the built package in headless Chromium, and runs the Go vectors there.
import { sourceNames, sameNames } from "./names.mjs";
import { withChromium } from "./page.mjs";

const source = await sourceNames();
const found = [];

const { version, failures } = await withChromium(async (open) => {
    // WebCrypto has no `subtle` on a page that is not a secure context, thus the vectors need an https origin.
    const secure = await open("https://tlog.test");
    const { names, failed } = await secure.evaluate(async () => {
        const [tlog, { vectorCases }, { failedVectors }] = await Promise.all([
            import("/dist/index.js"),
            import("/src/test/vectors.ts"),
            import("/scripts/vectors.mjs"),
        ]);
        const vectors = await (await fetch("/src/test/vectors.json")).json();
        return { names: Object.keys(tlog).sort(), failed: await failedVectors(tlog, vectorCases, vectors) };
    });
    found.push(...sameNames("Chromium", names, source), ...failed);

    const plain = await open("http://tlog.test");
    const answers = await plain.evaluate(async () => {
        const tlog = await import("/dist/index.js");
        const { checkpoints, vkey } = await (await fetch("/src/test/vectors.json")).json();
        const answerOf = (opts) =>
            tlog.openCheckpoint(checkpoints[0].note, [tlog.parseVkey(vkey)], opts).then(
                ({ origin }) => origin,
                (error) => error.code,
            );
        return [globalThis.isSecureContext, await answerOf({}), await answerOf({ ed25519: "webcrypto" })];
    });
    const expected = [false, "example.com/log", "ED25519_UNSUPPORTED"];
    if (JSON.stringify(answers) !== JSON.stringify(expected)) found.push(`a page with no WebCrypto Ed25519 gives ${JSON.stringify(answers)}`);
});

const all = [...failures, ...found];
if (all.length > 0) {
    console.error(`browser: ${all.join("\n")}`);
    process.exit(1);
}
console.log(`browser: dist/ passes the Go vectors in Chromium ${version}, and opens a note on a page with no WebCrypto Ed25519`);
