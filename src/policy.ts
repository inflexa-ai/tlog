import { parseDecimal } from "./encoding.ts";
import { TlogError } from "./error.ts";
import { ED25519, ED25519_COSIGNATURE, formatTypedVkey, ML_DSA_44_COSIGNATURE, parseTypedVkey, type Vkey } from "./vkey.ts";

export type Policy = {
    logs: { key: Vkey; url?: string }[];
    witnesses: Map<string, { key: Vkey; url?: string }>;
    groups: Map<string, { threshold: number; members: string[] }>;
    quorum: string;
};

const NONE = "none";
const SEPARATORS = [" ", "\t", "\n"];
const LOG_TYPES = [ED25519];
const WITNESS_TYPES = [ED25519_COSIGNATURE, ML_DSA_44_COSIGNATURE];

const malformed = (reason: string): TlogError => new TlogError("POLICY_MALFORMED", reason);

/** The type and the public key of a key text that is valid. Canonical base64 has one text for each value. */
const keyPart = (vkeyText: string): string => vkeyText.slice(vkeyText.indexOf("+", vkeyText.indexOf("+") + 1));

/** A policy from its lines up to now. `keys` holds the type and the public key of each log and witness. */
type Draft = Omit<Policy, "quorum"> & { quorum: string | undefined; keys: Set<string>; members: Set<string> };

const isDefined = ({ witnesses, groups }: Draft, name: string): boolean => witnesses.has(name) || groups.has(name);

function refuseDefined(draft: Draft, name: string): void {
    if (name === NONE || isDefined(draft, name)) throw malformed(`the name is in use: ${JSON.stringify(name)}`);
}

function assertDefined(draft: Draft, name: string): void {
    if (!isDefined(draft, name)) throw malformed(`no line before this one defines ${JSON.stringify(name)}`);
}

/** tlog-policy: a name is a member one time, and two keys are duplicates when they hold one public key, also under two names. */
function useOnce(used: Set<string>, value: string): void {
    if (used.has(value)) throw malformed(`two lines use ${JSON.stringify(value)}`);
    used.add(value);
}

function applyLog(draft: Draft, items: string[]): void {
    const [, text, url] = items;
    if (text === undefined || items.length > 3) throw malformed("a log line is `log <vkey> [<url>]`");
    const key = parseTypedVkey(text, LOG_TYPES);
    useOnce(draft.keys, keyPart(text));
    draft.logs.push(url === undefined ? { key } : { key, url });
}

function applyWitness(draft: Draft, items: string[]): void {
    const [, name, text, url] = items;
    if (
        // Stryker disable next-line ConditionalExpression: a line with no name also fails the check after this one
        name === undefined ||
        text === undefined ||
        items.length > 4
    )
        throw malformed("a witness line is `witness <name> <vkey> [<url>]`");
    refuseDefined(draft, name);
    const key = parseTypedVkey(text, WITNESS_TYPES);
    useOnce(draft.keys, keyPart(text));
    draft.witnesses.set(name, url === undefined ? { key } : { key, url });
}

function applyGroup(draft: Draft, items: string[]): void {
    const [, name, k] = items;
    if (
        // Stryker disable next-line ConditionalExpression: a line with no name also fails the check after this one
        name === undefined ||
        k === undefined
    )
        throw malformed("a group line is `group <name> <threshold> <name>...`");
    refuseDefined(draft, name);
    const members = items.slice(3);
    const threshold = k === "any" ? 1 : k === "all" ? members.length : (parseDecimal(k) ?? 0);
    if (threshold < 1 || threshold > members.length) throw malformed("a threshold is `any`, `all`, or from 1 to the count of the members");
    for (const member of members) {
        assertDefined(draft, member);
        useOnce(draft.members, member);
    }
    draft.groups.set(name, { threshold, members });
}

function applyQuorum(draft: Draft, items: string[]): void {
    const [, name] = items;
    if (
        // Stryker disable next-line ConditionalExpression: a line with no name also names nothing that a line defines
        name === undefined ||
        items.length > 2
    )
        throw malformed("a quorum line is `quorum <name>`");
    if (draft.quorum !== undefined) throw malformed("a policy has one quorum line");
    if (name !== NONE) assertDefined(draft, name);
    draft.quorum = name;
}

/** The pieces of `text` between the separators, without the empty ones. In V8, it takes half the time of `split` and `filter`. */
function piecesOf(text: string, separator: string): string[] {
    const pieces: string[] = [];
    let start = 0;
    // Stryker disable next-line EqualityOperator: no piece starts at the end of the text
    while (start < text.length) {
        const found = text.indexOf(separator, start);
        const end = found < 0 ? text.length : found;
        if (end > start) pieces.push(text.slice(start, end));
        start = end + 1;
    }
    return pieces;
}

function applyLine(draft: Draft, line: string): void {
    const items = piecesOf(line, " ");
    const [keyword] = items;
    if (keyword === undefined || keyword.startsWith("#")) return;
    if (keyword === "log") applyLog(draft, items);
    else if (keyword === "witness") applyWitness(draft, items);
    else if (keyword === "group") applyGroup(draft, items);
    else if (keyword === "quorum") applyQuorum(draft, items);
    else throw malformed(`not a keyword: ${JSON.stringify(keyword)}`);
}

// tlog-policy: tab and newline are the only control characters, and DEL is one that it refuses.
// oxlint-disable-next-line eslint-js/no-restricted-syntax -- no builtin finds a control character
const NOT_IN_POLICY = /[^\t\n -~\u0080-\uffff]/;

export function parsePolicy(text: string): Policy {
    if (NOT_IN_POLICY.test(text) || !text.isWellFormed() || !text.endsWith("\n"))
        throw malformed("a policy is lines that end with a newline, with no control character");
    const draft: Draft = { logs: [], witnesses: new Map(), groups: new Map(), quorum: undefined, keys: new Set(), members: new Set() };
    for (const line of piecesOf(text.replaceAll("\t", " "), "\n")) applyLine(draft, line);
    const { logs, witnesses, groups, quorum } = draft;
    if (quorum === undefined) throw malformed("a policy has one quorum line");
    return { logs, witnesses, groups, quorum };
}

export function formatPolicy(p: Policy): string {
    const url = (entry: { url?: string }): string[] => (entry.url === undefined ? [] : [entry.url]);
    const lines = [
        ...p.logs.map((log) => ["log", formatTypedVkey(log.key, LOG_TYPES), ...url(log)]),
        ...Array.from(p.witnesses, ([name, witness]) => ["witness", name, formatTypedVkey(witness.key, WITNESS_TYPES), ...url(witness)]),
        ...Array.from(p.groups, ([name, group]) => ["group", name, String(group.threshold), ...group.members]),
        ["quorum", p.quorum],
    ];
    if (lines.flat().some((item) => item === "" || SEPARATORS.some((separator) => item.includes(separator))))
        throw malformed("a name or a URL is empty or has a space");
    const text = lines.map((line) => `${line.join(" ")}\n`).join("");
    parsePolicy(text);
    return text;
}
