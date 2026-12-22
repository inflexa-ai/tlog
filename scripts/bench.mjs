/* oxlint-disable eslint-js/no-restricted-syntax, no-await-in-loop -- the input is the output of the scripts beside this one and of the Go tool, and one sample runs at a time */
// Compares each operation with the Go library, and writes a flame graph of each case.
//
//    node scripts/bench.mjs <folder for the flame graphs> [<text in the first part of the names of the cases>]
//
// The machine can have other work. Thus Go and each runtime take turns with short samples, and a ratio compares the
// fastest sample of each side: other work makes a sample slower, and never faster.
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { loadavg } from "node:os";
import { join, resolve } from "node:path";
import { createInterface } from "node:readline";

import vectors from "../src/test/vectors.json" with { type: "json" };
import { flameGraph, goStacksOf, SAMPLE_MICROSECONDS, stacksOf } from "./flame.mjs";
import { withChromium } from "./page.mjs";

const PAIRS = 24;
const SAMPLE_MILLISECONDS = 10;
const WARM_UP_MILLISECONDS = 50;
const PROFILE_MILLISECONDS = 200;
const LIMIT = 2;
const MAX_DIFFERENCE = 0.1;

const [target, only = ""] = process.argv.slice(2);
if (target === undefined) throw new Error("usage: node scripts/bench.mjs <folder> [<case>]");
const folder = resolve(target);
mkdirSync(folder, { recursive: true });
const root = new URL("../", import.meta.url);
const run = (command, args) => execFileSync(command, args, { cwd: root, encoding: "utf8", maxBuffer: 2 ** 30 });

/** A process that writes one line for each line that it reads. */
function startServer(command, args) {
    const child = spawn(command, args, { cwd: root, stdio: ["pipe", "pipe", "inherit"] });
    const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
    const exit = new Promise((done) => child.once("close", done));
    return {
        async ask(line) {
            child.stdin.write(`${line}\n`);
            const { value, done } = await lines.next();
            if (done) throw new Error(`${command} stopped at: ${line}`);
            return JSON.parse(value);
        },
        async stop() {
            child.stdin.end();
            await exit;
        },
    };
}

function startRuntime(command) {
    const { ask, stop } = startServer(command, ["scripts/bench-runtime.mjs"]);
    return {
        time: (name, milliseconds) => ask(`time ${name} ${milliseconds}`),
        own: (name, milliseconds) => ask(`own ${name} ${milliseconds}`),
        profile: (name, milliseconds) => ask(`profile ${name} ${milliseconds}`),
        stop,
    };
}

async function openChromium(open) {
    const page = await open("https://tlog.test");
    const session = await page.context().newCDPSession(page);
    await page.evaluate(async (witnessPolicy) => {
        const [tlog, { benchCases, timeOf, timeWithoutWebCrypto }] = await Promise.all([import("/dist/index.js"), import("/scripts/bench-cases.mjs")]);
        const cases = await benchCases(tlog, witnessPolicy);
        globalThis.time = async (name, milliseconds) => timeOf(cases[name], milliseconds);
        globalThis.own = async (name, milliseconds) => timeWithoutWebCrypto(cases[name], milliseconds);
    }, vectors.policy);
    const time = async (name, milliseconds) => page.evaluate(async ([text, limit]) => globalThis.time(text, limit), [name, milliseconds]);
    return {
        time,
        own: async (name, milliseconds) => page.evaluate(async ([text, limit]) => globalThis.own(text, limit), [name, milliseconds]),
        async profile(name, milliseconds) {
            await session.send("Profiler.enable");
            await session.send("Profiler.setSamplingInterval", { interval: SAMPLE_MICROSECONDS });
            await session.send("Profiler.start");
            await time(name, milliseconds);
            const { profile } = await session.send("Profiler.stop");
            await session.send("Profiler.disable");
            return profile;
        },
    };
}

/** The value at a share of the sorted list, for example 0.5 for the median. */
const quantile = (values, share) => values.toSorted((a, b) => a - b)[Math.round((values.length - 1) * share)];

/** The samples of one case: in each round, one of each side, in the order of `sides`. The first side is Go. */
async function samplesOf(sides, name) {
    const load = loadavg()[0];
    for (const side of Object.values(sides)) await side.time(name, WARM_UP_MILLISECONDS);
    const samples = Object.fromEntries(Object.keys(sides).map((label) => [label, []]));
    for (let round = 0; round < PAIRS; round++)
        for (const [label, side] of Object.entries(sides)) samples[label].push(await side.time(name, SAMPLE_MILLISECONDS));
    return { load, samples };
}

/** The comparison of one runtime with Go in one run. */
function compare({ load, samples }, label) {
    const go = Math.min(...samples.Go);
    const ns = Math.min(...samples[label]);
    return { load, go, ns, ratio: ns / go, pairs: samples[label].map((sample, i) => sample / samples.Go[i]) };
}

function isStable([{ ratio: a }, { ratio: b }]) {
    return Math.max(a, b) / Math.min(a, b) <= 1 + MAX_DIFFERENCE && a <= LIMIT === b <= LIMIT;
}

/** Two full runs, then two more for each comparison that is not stable. */
async function compareAll(sides, names) {
    const runs = [];
    for (let i = 0; i < 2; i++) {
        const samples = {};
        for (const name of names) samples[name] = await samplesOf(sides, name);
        runs.push(samples);
    }
    const { Go, ...runtimes } = sides;
    const results = {};
    for (const name of names) {
        results[name] = Object.fromEntries(
            Object.keys(runtimes).map((label) => [label, { runs: runs.map((samples) => compare(samples[name], label)), first: [] }]),
        );
        const again = Object.fromEntries(Object.entries(runtimes).filter(([label]) => !isStable(results[name][label].runs)));
        if (Object.keys(again).length === 0) continue;
        const repeats = [await samplesOf({ Go, ...again }, name), await samplesOf({ Go, ...again }, name)];
        for (const label of Object.keys(again))
            results[name][label] = { runs: repeats.map((samples) => compare(samples, label)), first: results[name][label].runs };
    }
    return results;
}

/** The fastest time of each side for each case that calls Ed25519, with a constant answer in place of Ed25519. */
async function ownTimes(sides, names) {
    const times = {};
    for (const name of names) {
        times[name] = Object.fromEntries(Object.keys(sides).map((label) => [label, Infinity]));
        for (let round = 0; round < PAIRS; round++)
            for (const [label, side] of Object.entries(sides)) times[name][label] = Math.min(times[name][label], await side.own(name, SAMPLE_MILLISECONDS));
    }
    return times;
}

const counts = JSON.parse(run("node", ["--no-warnings", "scripts/bench-counts.mjs"]));
const names = Object.keys(counts).filter((name) => {
    const [part] = name.split("/");
    return part === "primitive" || part.includes(only);
});
const binary = join(folder, "interop");
run("go", ["-C", "interop", "build", "-o", binary, "."]);

/** The graphs show shares and not times. Thus the sides make them at the same time. */
async function writeGraphs(runtimes) {
    const file = join(folder, "go.pprof");
    const write = (name, label, stacks) => writeFileSync(join(folder, `${name.replaceAll("/", "-")}.${label}.svg`), flameGraph(`${name}, ${label}`, stacks));
    const profileGo = async () => {
        const go = startServer(binary, ["bench", file]);
        for (const name of names) await go.ask(`${name} ${PROFILE_MILLISECONDS}`);
        await go.stop();
        const stacks = goStacksOf(run("go", ["tool", "pprof", "-traces", file]));
        for (const name of names) write(name, "go", stacks[name]);
    };
    const profileRuntime = async (label) => {
        for (const name of names) write(name, label.toLowerCase(), stacksOf(await runtimes[label].profile(name, PROFILE_MILLISECONDS)));
    };
    await Promise.all([profileGo(), profileRuntime("Node"), profileRuntime("Bun"), profileRuntime("Chromium")]);
}

const usesWebCrypto = (name) => !name.startsWith("primitive/") && counts[name].sign + counts[name].verify > 0;
let results;
let own;
const { failures } = await withChromium(async (open) => {
    const go = startServer(binary, ["bench"]);
    const runtimes = { Node: startRuntime("node"), Bun: startRuntime("bun"), Chromium: await openChromium(open) };
    const sides = {
        Go: { time: (name, milliseconds) => go.ask(`${name} ${milliseconds}`), own: (name, milliseconds) => go.ask(`own/${name} ${milliseconds}`) },
        ...runtimes,
    };
    results = await compareAll(sides, names);
    own = await ownTimes(sides, names.filter(usesWebCrypto));
    await go.stop();
    await writeGraphs(runtimes);
    await Promise.all([runtimes.Node.stop(), runtimes.Bun.stop()]);
});
if (failures.length > 0) throw new Error(failures.join("\n"));

const labels = Object.keys(results[names[0]]);
const fixed = (value) => value.toFixed(2);
const table = (head, rows) => `| ${head.join(" | ")} |\n|${" --- |".repeat(head.length)}\n${rows.map((cells) => `| ${cells.join(" | ")} |`).join("\n")}\n`;
const fastest = (name, label, side) => Math.min(...results[name][label].runs.map((one) => one[side]));

function ratioCell({ runs, first }) {
    const pairs = runs.flatMap((one) => one.pairs);
    const mark = first.length === 0 ? "" : ` ${isStable(runs) ? "again" : "**unstable**"}, first ${first.map(({ ratio }) => fixed(ratio)).join(" and ")}`;
    return `${runs.map(({ ratio }) => fixed(ratio)).join(" and ")} (${fixed(quantile(pairs, 0.25))} to ${fixed(quantile(pairs, 0.75))})${mark}`;
}

function loadCell(name) {
    const loads = Object.values(results[name]).flatMap(({ runs, first }) => [...runs, ...first].map(({ load }) => load));
    return `${Math.min(...loads).toFixed(1)} to ${Math.max(...loads).toFixed(1)}`;
}

/**
 * The time of a case without SHA-256 and Ed25519. A call of SHA-256 takes the time that the same side needs for it alone.
 * The time of Ed25519 differs by more than the time of the rest, thus those cases have a measurement without it.
 */
function ownTime(name, label, side) {
    const measured = own[name]?.[side === "go" ? "Go" : label];
    let ns = measured ?? fastest(name, label, side);
    for (const [primitive, count] of Object.entries(counts[name])) {
        // The verifiers and signers of Go keep the ID of their key, and the package hashes the key for each note.
        const isHashOfKey = side === "go" && measured !== undefined && primitive === "sha256-49";
        if (count > 0 && primitive.startsWith("sha256") && !isHashOfKey) ns -= count * fastest(`primitive/${primitive}`, label, side);
    }
    return ns;
}

function ownCell(name, label) {
    const [ns, go] = [ownTime(name, label, "ns"), ownTime(name, label, "go")];
    return `${ns.toFixed(0)} ns / ${go.toFixed(0)} ns = ${fixed(ns / go)}`;
}

const goTime = (name) => `${Math.min(...labels.map((label) => fastest(name, label, "go"))).toFixed(0)} ns`;
console.log(
    table(
        ["Operation", "Go", ...labels, "Load average"],
        names.map((name) => [name, goTime(name), ...labels.map((label) => ratioCell(results[name][label])), loadCell(name)]),
    ),
);
console.log(`A ratio is the fastest of ${PAIRS} samples of the package divided by the fastest of ${PAIRS} samples of Go. The two ratios are of two runs.
In parentheses: the middle half of the ratios of the pairs. "again": the first two runs differed by more than ${MAX_DIFFERENCE * 100}%, or were on
the two sides of ${LIMIT}, and two new runs agree. "unstable": the new runs also do not agree.\n`);
const withPrimitive = names.filter((name) => !name.startsWith("primitive/") && Object.values(counts[name]).some((count) => count > 0));
console.log(
    table(
        ["Without SHA-256 and Ed25519", ...labels],
        withPrimitive.map((name) => [name, ...labels.map((label) => ownCell(name, label))]),
    ),
);
