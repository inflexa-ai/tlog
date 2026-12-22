/* oxlint-disable eslint-js/no-restricted-syntax -- the Go tool writes only text, and a frame is a text */
// Stacks of a CPU profile, and a flame graph of them. A stack is a list of frames from the
// root to the leaf, and a weight in microseconds.

export const SAMPLE_MICROSECONDS = 200;

/** The stacks of a profile of V8 or of JavaScriptCore, which have one format. */
export function stacksOf({ nodes, samples, timeDeltas }) {
    const parents = new Map(nodes.flatMap(({ id, children = [] }) => children.map((child) => [child, id])));
    const frames = new Map(
        nodes.map(({ id, callFrame: { functionName, url } }) => {
            const file = url.split("/").slice(-2).join("/");
            return [id, `${functionName || "(anonymous)"}${url === "" ? "" : ` ${url.startsWith("node:") ? url : file}`}`];
        }),
    );
    const weights = new Map();
    for (const [i, id] of samples.entries()) weights.set(id, (weights.get(id) ?? 0) + Math.max(timeDeltas[i], 0));
    const stacks = Array.from(weights, ([leaf, weight]) => {
        const stack = [];
        for (let id = leaf; id !== undefined; id = parents.get(id)) stack.unshift(frames.get(id));
        return { stack: stack.filter((frame) => frame !== "(root)"), weight };
    });
    // The start of the profiler is in the profile, and not in the operation.
    return stacks.filter(({ stack }) => !stack.some((frame) => frame.endsWith(" node:inspector")));
}

const UNITS = { ns: 1e-3, us: 1, µs: 1, ms: 1e3, s: 1e6 };

/** The stacks of each case in the output of `go tool pprof -traces`. */
export function goStacksOf(traces) {
    const cases = {};
    for (const block of traces.split(/^-+\+-+$/m)) {
        const lines = block.split("\n").filter((line) => line.trim() !== "");
        const name = lines[0]?.match(/^\s*case:\s*(\S+)/)?.[1];
        const [, count, unit, leaf] = lines[1]?.match(/^\s*([\d.]+)([a-zµ]+)\s+(.+)$/) ?? [];
        if (name === undefined || leaf === undefined) continue;
        const frames = [leaf, ...lines.slice(2)].map((line) => line.trim().replace(" (inline)", ""));
        (cases[name] ??= []).push({ stack: frames.reverse(), weight: Number(count) * UNITS[unit] });
    }
    return cases;
}

// SHA-256 is in `@noble/hashes`. Ed25519 is in WebCrypto, which does its work on a different thread while this one is idle.
const CRYPTOGRAPHY = [/ hashes\/\w+\.js$/, /^\(idle\)$/, / node:internal\/crypto\//, /^(importKey|exportKey|sign|verify)$/, /^crypto\//];
const isCryptography = (frame) => CRYPTOGRAPHY.some((pattern) => pattern.test(frame));

const WIDTH = 1200;
const ROW = 18;
const escape = (text) => text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll('"', "&quot;");

/** A flame graph as SVG. The cryptography is blue, and each other frame is orange. */
export function flameGraph(title, stacks) {
    const root = { weight: 0, children: new Map() };
    let depth = 0;
    for (const { stack, weight } of stacks) {
        root.weight += weight;
        depth = Math.max(depth, stack.length);
        let node = root;
        for (const frame of stack) {
            let child = node.children.get(frame);
            if (child === undefined) node.children.set(frame, (child = { weight: 0, children: new Map() }));
            child.weight += weight;
            node = child;
        }
    }
    const height = (depth + 2) * ROW;
    const boxes = [];
    const draw = (node, x, level, inCryptography) => {
        for (const [frame, child] of [...node.children].sort(([a], [b]) => a.localeCompare(b))) {
            const width = (child.weight / root.weight) * WIDTH;
            const isBlue = inCryptography || isCryptography(frame);
            const y = height - level * ROW;
            const share = ((child.weight / root.weight) * 100).toFixed(1);
            const label = escape(width > 40 ? frame.slice(0, Math.floor(width / 6.5)) : "");
            boxes.push(
                `<g><title>${escape(frame)}: ${share}%</title><rect x="${x.toFixed(1)}" y="${y}" width="${width.toFixed(1)}" height="${ROW - 1}" fill="${isBlue ? "#8ab4f8" : "#f6ad55"}"/><text x="${(x + 3).toFixed(1)}" y="${y + 13}">${label}</text></g>`,
            );
            if (width > 0.5) draw(child, x, level + 1, isBlue);
            x += width;
        }
    };
    draw(root, 0, 1, false);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${height}" font-family="monospace" font-size="11"><rect width="100%" height="100%" fill="white"/><text x="3" y="13">${escape(title)}. Blue: SHA-256 and Ed25519, with the wait for WebCrypto.</text>${boxes.join("")}</svg>\n`;
}
