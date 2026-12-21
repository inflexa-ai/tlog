import { expect, test } from "bun:test";

// Bun reports coverage only for the files that a test loads, so a module that no test imports would pass the gate.
// The import of each module puts every module of `src/` into the coverage report.
test("each module of src loads", async () => {
    const root = `${import.meta.dirname}/..`;
    const modules = await Array.fromAsync(new Bun.Glob("**/*.{ts,mts,cts}").scan({ cwd: root, dot: true }));
    const sources = modules.filter((path) => !path.split("/").includes("test"));
    expect(sources).toContain("index.ts");
    for (const path of sources) {
        await import(`${root}/${path}`);
    }
});
