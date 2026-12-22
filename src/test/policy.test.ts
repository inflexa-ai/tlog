import { describe, expect, test } from "bun:test";

import { formatPolicy, formatVkey, parsePolicy, type Policy } from "../index.ts";
import { expectCode } from "./errors.ts";
import { testSigner, vectors } from "./fixtures.ts";
import { toBase64 } from "./vectors.ts";

const itemsOf = (keyword: string): string[][] =>
    vectors.policy
        .replaceAll("\t", " ")
        .split("\n")
        .map((line) => line.split(" "))
        .filter(([first]) => first === keyword);
const [logKey = ""] = itemsOf("log").map(([, key]) => key ?? "");
const [w1 = "", w2 = "", w3 = ""] = itemsOf("witness").map(([, , key]) => key ?? "");
const otherLog = formatVkey((await testSigner("other.example", 9)).key);

/** A verifier key with any type, with the ID that `crypto.subtle` gives. */
async function typedKey(name: string, material: Uint8Array): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", new Uint8Array([...new TextEncoder().encode(`${name}\n`), ...material]));
    const id = new DataView(digest).getUint32(0).toString(16).padStart(8, "0");
    return `${name}+${id}+${toBase64(material)}`;
}
const materialOf = (key: string): Uint8Array => Uint8Array.from(atob(key.split("+").slice(2).join("+")), (unit) => unit.charCodeAt(0));

const accepts = (text: string): Policy => {
    const policy = parsePolicy(text);
    expect(parsePolicy(formatPolicy(policy))).toEqual(policy);
    return policy;
};

describe("the read of a policy", () => {
    test("Scenario: Example of the specification", () => {
        const { logs, witnesses, groups, quorum } = accepts(vectors.policy);
        expect(logs.map(({ key, url }) => [formatVkey(key), url])).toEqual([[logKey, "https://log.example/"]]);
        expect([...witnesses].map(([name, { key }]) => [name, key.name])).toEqual(
            ["X1", "X2", "X3", "Y1", "Y2", "Y3"].map((name) => [name, `witness.example/${name}`]),
        );
        expect([...groups]).toEqual([
            ["X", { threshold: 2, members: ["X1", "X2", "X3"] }],
            ["Y", { threshold: 1, members: ["Y1", "Y2", "Y3"] }],
            ["XY", { threshold: 2, members: ["X", "Y"] }],
        ]);
        expect(quorum).toBe("XY");
    });

    test("a policy with only a quorum line is a policy", () => {
        expect(accepts("quorum none\n")).toEqual({ logs: [], witnesses: new Map(), groups: new Map(), quorum: "none" });
    });

    test("white space, comments, and empty lines are free, and a URL is optional", () => {
        const { logs, witnesses, quorum } = accepts(`#x\n \t# a\tb é\n\n \t\n\t log \t ${logKey}\t\n witness w ${w1} u \nquorum\tw \n`);
        expect(logs.map((log) => Object.keys(log))).toEqual([["key"]]);
        expect([...witnesses].map(([name, { url }]) => [name, url])).toEqual([["w", "u"]]);
        const noUrl = accepts(`witness w ${w1}\nquorum w\n`).witnesses.get("w");
        expect(Object.keys(noUrl ?? {})).toEqual(["key"]);
        expect(quorum).toBe("w");
    });

    test("a threshold is from 1 to the count of the members", () => {
        const text = (k: string): string => `witness a ${w1}\nwitness b ${w2}\ngroup g ${k} a b\nquorum g\n`;
        for (const [k, threshold] of [
            ["1", 1],
            ["2", 2],
            ["any", 1],
            ["all", 2],
        ] as const)
            expect(accepts(text(k)).groups.get("g")?.threshold).toBe(threshold);
        for (const k of ["0", "3", "01", "-1", "1.5", "ANY", "x"]) expectCode(() => parsePolicy(text(k)), "POLICY_MALFORMED");
        expectCode(() => parsePolicy(text("9007199254740992")), "SIZE_UNSUPPORTED");
    });

    test("Scenario: Broken rule", async () => {
        const [x, y] = [`witness x ${w1}\n`, `witness y ${w2}\n`];
        const sameLog = await typedKey("renamed.example", materialOf(logKey));
        const sameWitness = await typedKey("renamed.example", materialOf(w1));
        const broken: Record<string, string> = {
            "no text": "",
            "no quorum line": x,
            "two quorum lines": "quorum none\nquorum none\n",
            "a quorum line without a name": "quorum\n",
            "a quorum line with two names": `${x}quorum x x\n`,
            "a keyword that is not known": "quorum none\nlogs\n",
            "a keyword in capitals": "Quorum none\n",
            "a quorum that no line defines": "quorum x\n",
            "a quorum that a later line defines": `quorum x\n${x}`,
            "a member that no line defines": `${x}group g any x z\nquorum g\n`,
            "a member that a later line defines": `group g any x\n${x}quorum g\n`,
            "a group in itself": `${x}group g any g\nquorum g\n`,
            "a witness name in use": `${x}witness x ${w2}\nquorum x\n`,
            "a group name in use by a witness": `${x}${y}group x any y\nquorum x\n`,
            "a witness name in use by a group": `${x}group g any x\nwitness g ${w2}\nquorum g\n`,
            "a group name in use by a group": `${x}${y}group g any x\ngroup g any y\nquorum g\n`,
            "the name none for a witness": `witness none ${w1}\nquorum none\n`,
            "the name none for a group": `${x}group none any x\nquorum none\n`,
            "the member none": `${x}group g any x none\nquorum g\n`,
            "a member two times in one group": `${x}group g any x x\nquorum g\n`,
            "a member in two groups": `${x}group g any x\ngroup h any x\nquorum g\n`,
            "a group with no member": `${x}group g any\nquorum x\n`,
            "a group with no threshold": `${x}group g\nquorum x\n`,
            "a group with no name": `${x}group\nquorum x\n`,
            "all of no member": `${x}group g all\nquorum x\n`,
            "a log line without a key": "log\nquorum none\n",
            "a log line with a third item": `log ${logKey} u v\nquorum none\n`,
            "a witness line without a key": "witness x\nquorum none\n",
            "a witness line without a name": "witness\nquorum none\n",
            "a witness line with a fourth item": `witness x ${w1} u v\nquorum none\n`,
            "a log two times": `log ${logKey}\nlog ${logKey}\nquorum none\n`,
            "a log key under two names": `log ${logKey}\nlog ${sameLog}\nquorum none\n`,
            "a witness key under two names": `${x}witness y ${sameWitness}\nquorum none\n`,
            "no final newline": "quorum none",
            "a comment after an item": "quorum none # the reason\n",
        };
        for (const [name, text] of Object.entries(broken)) {
            expect(() => parsePolicy(text), name).toThrow();
            expectCode(() => parsePolicy(text), "POLICY_MALFORMED");
        }
    });

    test("a control character, DEL, or a lone surrogate is refused, also in a comment", () => {
        for (let unit = 0; unit < 0x20; unit++) {
            const text = `#${String.fromCharCode(unit)}\nquorum none\n`;
            if (unit === 0x09 || unit === 0x0a) expect(parsePolicy(text.replace("#\n", "#\n#")).quorum).toBe("none");
            else expectCode(() => parsePolicy(text), "POLICY_MALFORMED");
        }
        for (const wrong of ["\u007f", "\ud83d", "\ude00"]) expectCode(() => parsePolicy(`#${wrong}\nquorum none\n`), "POLICY_MALFORMED");
        for (const right of ["~", " ", "\u0080", "\uffff", "\u{1f600}"]) expect(parsePolicy(`#${right}\nquorum none\n`).quorum).toBe("none");
    });

    test("a log key has the type 0x01, and a witness key 0x04 or 0x06", async () => {
        const mlDsa = await typedKey("w", new Uint8Array(1313).fill(6, 0, 1));
        expect(accepts(`log ${logKey}\nlog ${otherLog}\nwitness x ${w1}\nwitness y ${mlDsa}\nquorum none\n`).witnesses.get("y")?.key.publicKey).toHaveLength(
            1312,
        );
        for (const line of [`log ${w1}`, `log ${mlDsa}`, `witness x ${logKey}`]) expectCode(() => parsePolicy(`${line}\nquorum none\n`), "KEY_UNSUPPORTED");
        const short = await typedKey("w", new Uint8Array(33).fill(6, 0, 1));
        expectCode(() => parsePolicy(`witness x ${short}\nquorum none\n`), "KEY_MALFORMED");
    });

    test("a name is opaque: the Kelvin sign is not K", () => {
        expect([...accepts(`witness K ${w1}\nwitness \u212a ${w2}\nquorum K\n`).witnesses.keys()]).toEqual(["K", "\u212a"]);
    });
});

describe("the write of a policy", () => {
    const policy = parsePolicy(`log ${logKey} u\nwitness a ${w1}\nwitness b ${w2} v\nwitness c ${w3}\ngroup g all a b\nquorum g\n`);

    test("Scenario: Round trip", () => {
        const text = `log ${logKey} u\nwitness a ${w1}\nwitness b ${w2} v\nwitness c ${w3}\ngroup g 2 a b\nquorum g\n`;
        expect(formatPolicy(policy)).toBe(text);
        expect(parsePolicy(text)).toEqual(policy);
    });

    test("Scenario: Item with a space", () => {
        const [log] = policy.logs;
        const [, a] = [...policy.witnesses][0] ?? [];
        if (log === undefined || a === undefined) throw new Error("the policy has no log or no witness");
        for (const wrong of ["", " ", "a b", "a\tb", "a\nb", "a\nquorum none"]) {
            const policies: Policy[] = [
                { ...policy, logs: [{ ...log, url: wrong }] },
                { ...policy, witnesses: new Map([[wrong, a]]), groups: new Map(), quorum: "none" },
                { ...policy, witnesses: new Map([...policy.witnesses, ["a", { ...a, url: wrong }]]) },
                { ...policy, groups: new Map([[wrong, { threshold: 1, members: ["a"] }]]), quorum: "none" },
                { ...policy, groups: new Map([["g", { threshold: 1, members: ["a", wrong] }]]) },
                { ...policy, quorum: wrong },
            ];
            for (const p of policies) expectCode(() => formatPolicy(p), "POLICY_MALFORMED");
        }
    });

    test("a policy that the reader refuses is not written", () => {
        for (const wrong of [
            { ...policy, quorum: "z" },
            { ...policy, groups: new Map([["g", { threshold: 3, members: ["a", "b"] }]]) },
            { ...policy, logs: [...policy.logs, ...policy.logs] },
            { ...policy, quorum: "\u007f" },
        ]) {
            expectCode(() => formatPolicy(wrong), "POLICY_MALFORMED");
        }
        const wrongKey = { key: { name: "a", id: 1, publicKey: new Uint8Array(32) } };
        expectCode(() => formatPolicy({ ...policy, logs: [wrongKey] }), "KEY_ID_MISMATCH");
        expectCode(() => formatPolicy({ ...policy, witnesses: new Map([["a", policy.logs[0] ?? wrongKey]]) }), "KEY_ID_MISMATCH");
    });
});
