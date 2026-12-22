import { describe, test } from "bun:test";

import * as tlog from "../index.ts";
import { vectors } from "./fixtures.ts";
import { vectorCases } from "./vectors.ts";

for (const ed25519 of ["webcrypto", "noble"] as const) {
    describe(`the Go vectors with ${ed25519}`, () => {
        for (const { name, run } of vectorCases(tlog, vectors, ed25519)) test(name, run);
    });
}
