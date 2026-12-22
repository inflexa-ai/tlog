# CLAUDE.md

Guidance for an agent that works in this repository, `@inflexa-ai/tlog`.

## Project overview

`@inflexa-ai/tlog` holds the generic transparency-log formats for TypeScript: RFC 6962 Merkle tree hashes and proofs, and the C2SP formats (`signed-note`, `tlog-checkpoint`, `tlog-tiles`, `tlog-proof`, `tlog-policy`). It is a library with no server. `src/index.ts` is the public entry point; `package.json` maps `.` to `dist/index.js`.

## Runtime

The package runs in a browser, in Node, and in Bun. Thus:

- A module in `src/` must not import a `node:` specifier. The lint refuses it, and the build (`tsconfig.build.json`, `types: []`) refuses a Node or Bun global.
- Use the Web APIs (`crypto.subtle`, `TextEncoder`) for platform features.
- Bun runs the unit tests. `scripts/smoke.mjs` loads `dist/` in Node, and `scripts/browser.mjs` loads it in Chromium.

## Commands

```bash
bun install --frozen-lockfile
bun run format          # oxfmt over src/, scripts/, and the root *.config.ts
bun run format:check
bun run lint            # oxlint, directive-guard, jscpd
bun run typecheck       # inflexa-typecheck over tsconfig.json
bun run test            # bun test with the 100% line and function coverage gate
bun run build           # tsc (TypeScript 7) to dist/
bun run smoke           # the Go vectors on dist/ in Node, and no node: specifier in dist/
bun run browser         # the Go vectors on dist/ in Chromium (bunx playwright install chromium, one time)
bun run interop         # the Go vectors: Go makes the same file, and Go reads what dist/ writes (needs Go)
bun run mutation        # StrykerJS, break threshold 100
bun run bench <folder>  # the ratios to Go for Node, Bun, and Chromium, and a flame graph of each case (not a gate)
```

After a change, run each of them. CI runs the same commands (`.github/workflows/ci.yml`).

## Tests

- A test goes in the `test/` folder beside the code that it tests (`@inflexa-ai/test-placement`).
- `src/test/index.test.ts` holds the exact list of the public names. Change it when you change `src/index.ts`.
- `src/test/modules.test.ts` imports each module of `src/`, because Bun reports coverage only for loaded files.
- `interop/` is a Go module. `go -C interop run . vectors > src/test/vectors.json` makes the vectors. Do not edit that file by hand.
- `src/test/vectors.ts` runs in Bun, in Node, and in a page. Thus it uses Web APIs only.
- The mutation test fails on each surviving mutant. Add a test that kills it. For an equivalent mutant, write `// Stryker disable next-line <mutator>: <reason>`.
- Use `fast-check` for property tests. Seed each random source.

## Lint directives

`directive-guard` refuses an `eslint-disable` comment, and each `oxlint-disable` of an `@inflexa-ai/` rule with no entry in `oxlint.config.ts`. Write the reason of each disable comment after ` -- `.

## Commits

Conventional Commits, with a DCO sign-off (`git commit -s`).

## Specs

`openspec/specs/` holds the specifications of the gates and the release. `openspec/changes/` holds the changes in progress.
