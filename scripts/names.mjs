// The export names of the source barrel. Node strips the types of `src/index.ts`, so no build is necessary.
export async function sourceNames() {
    return Object.keys(await import("../src/index.ts")).sort();
}

export function sameNames(runtime, built, source) {
    return JSON.stringify(built) === JSON.stringify(source)
        ? []
        : [`${runtime} sees the exports ${JSON.stringify(built)}, but src/index.ts has ${JSON.stringify(source)}`];
}
