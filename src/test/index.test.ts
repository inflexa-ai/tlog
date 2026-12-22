import { expect, test } from "bun:test";

import * as tlog from "../index.ts";

test("the barrel exports exactly the public names", () => {
    expect(Object.keys(tlog).sort()).toEqual([
        "EMPTY_ROOT",
        "TlogError",
        "ed25519Signer",
        "formatCheckpoint",
        "formatPolicy",
        "formatTlogProof",
        "formatVkey",
        "leafHash",
        "nodeHash",
        "openCheckpoint",
        "openNote",
        "parseCheckpoint",
        "parsePolicy",
        "parseTilePath",
        "parseTlogProof",
        "parseVkey",
        "proveConsistency",
        "proveInclusion",
        "readEntryBundle",
        "signNote",
        "storedHashIndex",
        "storedHashes",
        "tilePath",
        "treeHash",
        "verifyConsistency",
        "verifyInclusion",
        "verifyTlogProof",
        "vkey",
    ]);
});
