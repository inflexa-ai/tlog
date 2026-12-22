// Loads the built package under Node through its own `exports` map, runs the Go vectors, and refuses a `node:` specifier
// in `dist/`.
import { readdirSync, readFileSync } from "node:fs";

import * as tlog from "@inflexa-ai/tlog";

import vectors from "../src/test/vectors.json" with { type: "json" };
import { vectorCases } from "../src/test/vectors.ts";
import { sourceNames, sameNames } from "./names.mjs";
import { failedVectors } from "./vectors.mjs";

const built = Object.keys(tlog).sort();
const failures = sameNames("Node", built, await sourceNames());
failures.push(...(await failedVectors(tlog, vectorCases, vectors)));

const dist = new URL("../dist/", import.meta.url);
const files = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((file) => [".js", ".mjs", ".cjs"].some((extension) => file.endsWith(extension)));
for (const file of files) {
    const text = readFileSync(new URL(file, dist), "utf8");
    if (['"node:', "'node:", "`node:"].some((quoted) => text.includes(quoted))) failures.push(`dist/${file} holds a node: specifier`);
}

if (failures.length > 0) {
    console.error(`smoke: ${failures.join("\n")}`);
    process.exit(1);
}
console.log(`smoke: dist/ passes the Go vectors in Node ${process.version}, and ${String(files.length)} files hold no node: specifier`);
