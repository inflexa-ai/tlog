// Serves the cases of the benchmark in the runtime that starts this file, Node or Bun. A line of the input is
// `<action> <case> <milliseconds>`, and a line of the output is the answer as JSON.
import { Session } from "node:inspector/promises";
import { createInterface } from "node:readline";

import * as tlog from "@inflexa-ai/tlog";

import vectors from "../src/test/vectors.json" with { type: "json" };
import { benchCases, timeOf, timeWithoutWebCrypto } from "./bench-cases.mjs";
import { SAMPLE_MICROSECONDS } from "./flame.mjs";

async function profileOf(call, milliseconds) {
    const session = new Session();
    session.connect();
    await session.post("Profiler.enable");
    await session.post("Profiler.setSamplingInterval", { interval: SAMPLE_MICROSECONDS });
    await session.post("Profiler.start");
    await timeOf(call, milliseconds);
    const { profile } = await session.post("Profiler.stop");
    session.disconnect();
    return profile;
}

const actions = { time: timeOf, own: timeWithoutWebCrypto, profile: profileOf };
const cases = await benchCases(tlog, vectors.policy);
for await (const line of createInterface({ input: process.stdin })) {
    const [action, name, milliseconds] = line.split(" ");
    process.stdout.write(`${JSON.stringify(await actions[action](cases[name], Number(milliseconds)))}\n`);
}
