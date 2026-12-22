# Tasks

## 1. Go reference

- [x] 1.1 `interop/`: a Go module at pinned versions that writes `src/test/vectors.json` (roots, proofs, large trees, notes, policies, tile paths, bundles); verify: two runs give the same bytes
- [x] 1.2 `interop/` `check`: opens each note and verifies each proof file that the package writes; verify: it passes on the output, and fails on a changed signature

## 2. Formats

- [x] 2.1 `error.ts`, `encoding.ts`, with tests for canonical base64 and decimals; verify: `bun test`
- [x] 2.2 `tree.ts`, with the vectors, a comparison with the plain recursion of RFC 6962, and the negative cases; verify: `bun test`
- [x] 2.3 `vkey.ts`, `ed25519.ts`, `note.ts`, with the example of the specification, and the notes that Go accepts and C2SP refuses (unused base64 bits, two lines of one key); verify: `bun test`
- [x] 2.4 `checkpoint.ts`, `proof.ts`, with the origin rule and the quorum rule; verify: `bun test`
- [x] 2.5 `policy.ts`, `tile.ts`; verify: `bun test`
- [x] 2.6 The barrel, the list of public names, and the README; verify: `bun test src/test/index.test.ts`

## 3. Runtimes and CI

- [x] 3.1 The vectors in Node (`scripts/smoke.mjs`) and in Chromium (`scripts/browser.mjs`), with WebCrypto and with `@noble/curves`; verify: `bun run smoke`, `bun run browser`, and a changed vector fails each
- [x] 3.2 The CI job of the Go vectors; verify: the job is green on the pull request

## 4. Performance

- [x] 4.1 `scripts/bench.mjs`: the table of Go, Node, Bun, and Chromium, with the time without the primitives; verify: each ratio is at most 2, or the profile shows the primitive and the ratio without it is at most 2
- [x] 4.2 `scripts/flame.mjs`: a flame graph of each case for each runtime and for Go; verify: the graphs open, and name the primitive

## 5. Integration

- [x] 5.1 Format, lint, typecheck, coverage, and the mutation test at 100; verify: each command of `CLAUDE.md` passes
