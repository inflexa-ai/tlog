import { builtinModules } from "node:module";

import { restrictedSyntax, typescript } from "@inflexa-ai/oxlint-plugin";

// The js/recommended rule set, as in prov-kernel: the plugin applies its rule sets to `**/*.{ts,tsx}` only, and exports
// no copy of them, but the scripts are JavaScript.
const jsRecommended = {
    "for-direction": "error",
    "no-async-promise-executor": "error",
    "no-case-declarations": "error",
    "no-compare-neg-zero": "error",
    "no-cond-assign": "error",
    "no-constant-binary-expression": "error",
    "no-constant-condition": "error",
    "no-control-regex": "error",
    "no-debugger": "error",
    "no-delete-var": "error",
    "no-dupe-else-if": "error",
    "no-duplicate-case": "error",
    "no-empty": "error",
    "no-empty-character-class": "error",
    "no-empty-pattern": "error",
    "no-empty-static-block": "error",
    "no-ex-assign": "error",
    "no-extra-boolean-cast": "error",
    "no-fallthrough": "error",
    "no-global-assign": "error",
    "no-invalid-regexp": "error",
    "no-irregular-whitespace": "error",
    "no-loss-of-precision": "error",
    "no-misleading-character-class": "error",
    "no-nonoctal-decimal-escape": "error",
    "no-prototype-builtins": "error",
    "no-regex-spaces": "error",
    "no-self-assign": "error",
    "no-shadow-restricted-names": "error",
    "no-sparse-arrays": "error",
    "no-unassigned-vars": "error",
    "no-undef": "error",
    "no-unexpected-multiline": "error",
    "no-unsafe-finally": "error",
    "no-unsafe-optional-chaining": "error",
    "no-unused-labels": "error",
    "no-unused-private-class-members": "error",
    "no-unused-vars": "error",
    "no-useless-assignment": "error",
    "no-useless-backreference": "error",
    "no-useless-catch": "error",
    "no-useless-escape": "error",
    "preserve-caught-error": "error",
    "require-yield": "error",
    "use-isnan": "error",
    "valid-typeof": "error",
    "no-var": "error",
    "prefer-const": "error",
    "prefer-rest-params": "error",
    "prefer-spread": "error",
} as const;

const tests = ["**/*.test.ts"];

// An override replaces the options of a rule, thus the test files repeat the syntax bans of the plugin.
const syntaxBans = Object.values(restrictedSyntax()).filter((ban) => ban !== false);

// The package runs in a browser, in Node, and in Bun, so its source imports no Node built-in, with or without `node:`.
// A type import of `bun` would add the Bun and Node globals to the build, which refuses them through `types: []`.
// `paths` matches a whole specifier. A `group` pattern matches like a gitignore line, so a bare `crypto` in it would
// also refuse `@noble/hashes/crypto`.
const builtinMessage = "The package runs in a browser too. Use a Web API or a dependency that has no Node built-in.";

const config = typescript({
    tests,
    overrides: [
        {
            // A library that a host embeds returns values and writes nothing to the console of the host.
            files: ["src/**"],
            rules: {
                "no-console": "error",
                "no-restricted-imports": [
                    "error",
                    {
                        paths: [...builtinModules, "bun"].map((name) => ({ name, message: builtinMessage })),
                        patterns: [{ group: ["node:*"], message: builtinMessage }],
                    },
                ],
            },
        },
        {
            // oxlint's test rules do not see the imports from `bun:test`. A focused or skipped test passes a run that
            // proves less than it reads, and Bun refuses `.only` only when `CI` is set.
            files: tests,
            rules: {
                "eslint-js/no-restricted-syntax": [
                    "error",
                    ...syntaxBans,
                    {
                        selector:
                            "CallExpression[callee.object.name=/^(test|it|describe)$/][callee.property.name=/^(only|skip|skipIf|if|todo|todoIf|failing)$/]",
                        message: "Each test runs on each run. Delete the test, or fix it.",
                    },
                ],
            },
        },
        {
            files: ["scripts/**/*.mjs"],
            env: { node: true },
            rules: jsRecommended,
        },
    ],
});

// A warning fails the run as an error does, so no rule can pass in silence at `warn`.
export default { ...config, options: { ...config.options, denyWarnings: true } };
