import { describe, expect, test } from "bun:test";

import {
    formatCheckpoint,
    formatTlogProof,
    leafHash,
    parsePolicy,
    parseTlogProof,
    proveInclusion,
    signNote,
    type TlogProof,
    treeHash,
    verifyTlogProof,
    formatVkey,
} from "../index.ts";
import * as tlog from "../index.ts";
import { expectCode, expectRejection } from "./errors.ts";
import { testSigner } from "./fixtures.ts";
import { leafData, makeTree, toBase64 } from "./vectors.ts";

const HEADER = "c2sp.org/tlog-proof@v1";
const SIZE = 11;
const INDEX = 6;
const { read } = makeTree(tlog, SIZE);
const a = await testSigner("a.example", 1);
const b = await testSigner("b.example", 2);
const leaf = leafHash(leafData(INDEX));
const root = treeHash(SIZE, read);
const checkpoint = await signNote(formatCheckpoint({ origin: "a.example", size: SIZE, root, extensions: [] }), [a.signer]);
const valid: TlogProof = { index: INDEX, proof: proveInclusion(SIZE, INDEX, read), checkpoint };
const HASHES = valid.proof.map((hash) => `${toBase64(hash)}\n`).join("");
const policy = parsePolicy(`log ${formatVkey(b.key)}\nlog ${formatVkey(a.key)}\nquorum none\n`);

describe("the text of a proof", () => {
    test("a proof has the lines of tlog-proof, and reads back", () => {
        const texts: [TlogProof, string][] = [
            [valid, `${HEADER}\nindex 6\n${HASHES}\n${checkpoint}`],
            [{ ...valid, extra: new Uint8Array([1, 2]) }, `${HEADER}\nextra AQI=\nindex 6\n${HASHES}\n${checkpoint}`],
            [{ ...valid, extra: new Uint8Array(0) }, `${HEADER}\nextra \nindex 6\n${HASHES}\n${checkpoint}`],
            [{ index: 0, proof: [], checkpoint: "" }, `${HEADER}\nindex 0\n\n`],
        ];
        for (const [p, text] of texts) {
            expect(formatTlogProof(p)).toBe(text);
            expect(parseTlogProof(text)).toEqual(p);
        }
        expect("extra" in parseTlogProof(formatTlogProof(valid))).toBe(false);
    });

    test("Scenario: Malformed text", () => {
        const text = formatTlogProof(valid);
        const withLines = (...lines: string[]): string => `${lines.join("\n")}\n\n${checkpoint}`;
        const wrong = [
            "",
            `${HEADER}\nindex 6\n`,
            text.replace("@v1", "@v2"),
            ` ${text}`,
            `\n${text}`,
            text.replace("index 6\n", ""),
            text.replace("index 6", "index 06"),
            text.replace("index 6", "index -1"),
            text.replace("index 6", "index"),
            text.replace("index 6", "Index 6"),
            text.replace("index 6", "index 6 "),
            text.replaceAll("\n", "\r\n"),
            withLines(HEADER),
            withLines(HEADER, "extra AQI="),
            withLines(HEADER, "index 6", "extra AQI=").replace("index 6\nextra AQI=", "extra AQI=\nextra AQI=\nindex 6"),
        ];
        for (const broken of wrong) expectCode(() => parseTlogProof(broken), "PROOF_MALFORMED");
        for (const line of ["extra AQJ=", "extra AQI", "extra  AQI="]) expectCode(() => parseTlogProof(withLines(HEADER, line, "index 6")), "BASE64_MALFORMED");
        for (const line of ["AQI", "extra AQI=", " "]) expectCode(() => parseTlogProof(withLines(HEADER, "index 6", line)), "BASE64_MALFORMED");
        expectCode(() => parseTlogProof(withLines(HEADER, "index 6", "AQI=")), "HASH_MALFORMED");
    });

    test("an index above 2^53 - 1 is refused", () => {
        const text = (index: string): string => `${HEADER}\nindex ${index}\n\n`;
        expect(parseTlogProof(text("9007199254740991")).index).toBe(Number.MAX_SAFE_INTEGER);
        expectCode(() => parseTlogProof(text("9007199254740992")), "SIZE_UNSUPPORTED");
        for (const index of [-1, 0.5, 2 ** 53]) expectCode(() => formatTlogProof({ ...valid, index }), "RANGE_INVALID");
        expectCode(() => formatTlogProof({ ...valid, proof: [new Uint8Array(31)] }), "HASH_MALFORMED");
    });
});

describe("the verification under a policy", () => {
    test("Scenario: Valid proof", async () => {
        for (const ed25519 of ["auto", "webcrypto", "noble"] as const) {
            expect(await verifyTlogProof(valid, leaf, policy, { ed25519 })).toEqual({ origin: "a.example", size: SIZE, root, extensions: [] });
        }
        expect(await verifyTlogProof({ ...valid, extra: new Uint8Array(3) }, leaf, policy)).toMatchObject({ size: SIZE });
    });

    test("Scenario: Other leaf", async () => {
        await expectRejection(verifyTlogProof(valid, leafHash(leafData(5)), policy), "INCLUSION_INVALID");
        await expectRejection(verifyTlogProof({ ...valid, index: 5 }, leaf, policy), "INCLUSION_INVALID");
        await expectRejection(verifyTlogProof({ ...valid, proof: valid.proof.slice(1) }, leaf, policy), "INCLUSION_INVALID");
        await expectRejection(verifyTlogProof({ ...valid, index: SIZE }, leaf, policy), "RANGE_INVALID");
    });

    test("Scenario: Unknown log", async () => {
        const onlyB = parsePolicy(`log ${formatVkey(b.key)}\nquorum none\n`);
        await expectRejection(verifyTlogProof(valid, leaf, onlyB), "SIGNATURE_MISSING");
        await expectRejection(verifyTlogProof(valid, leaf, parsePolicy("quorum none\n")), "SIGNATURE_MISSING");
        const other = await signNote(formatCheckpoint({ origin: "a.example", size: SIZE, root, extensions: [] }), [b.signer]);
        await expectRejection(verifyTlogProof({ ...valid, checkpoint: other }, leaf, policy), "ORIGIN_MISMATCH");
    });

    test("Scenario: Witness quorum", async () => {
        const witnessed = { ...policy, quorum: "w" };
        await expectRejection(verifyTlogProof(valid, leaf, witnessed), "QUORUM_UNSUPPORTED");
        await expectRejection(verifyTlogProof({ ...valid, checkpoint: "" }, leaf, witnessed), "QUORUM_UNSUPPORTED");
    });
});
