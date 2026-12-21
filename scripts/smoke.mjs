// Loads the built package under Node through its own `exports` map, and refuses a `node:` specifier in `dist/`.
import { readdirSync, readFileSync } from "node:fs";

import { sourceNames, sameNames } from "./names.mjs";

const built = Object.keys(await import("@inflexa-ai/tlog")).sort();
const failures = sameNames("Node", built, await sourceNames());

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
console.log(`smoke: dist/ loads in Node ${process.version} with ${String(built.length)} exports, and ${String(files.length)} files hold no node: specifier`);
