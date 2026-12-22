# Proposal

## Why

The package has no code yet. No TypeScript library holds the generic transparency-log formats, so a verifier in a browser, in Node, or in Bun has nothing to build on (https://github.com/inflexa-ai/tlog/issues/1).

## What Changes

- The package exports the public API of the issue: RFC 6962 hashes and proofs over a caller's stored hashes, verifier keys, signed notes, checkpoints, tlog-proof files, policies, tile paths, and entry bundles.
- A failed check throws `TlogError` with a stable code. No check returns `false`.
- `@noble/hashes` and `@noble/curves` become the runtime dependencies.
- A Go module in the repository makes the reference vectors with the Go libraries at pinned versions, and reads what the package writes. One new CI job runs it.
- The vectors run in Bun, in Node, and in Chromium, with WebCrypto and with `@noble/curves`.
- A benchmark compares each operation with the Go library on one machine. It is a script, not a gate.

Out of scope: witness cosignatures, writers of tiles and entry bundles, a log server, a store, and any leaf format.

## Capabilities

### New Capabilities
- `merkle-tree`: RFC 6962 hashes, the stored-hash layout, and the build and check of inclusion and consistency proofs.
- `signed-note`: verifier keys, and the write and open of signed notes.
- `tlog-checkpoint`: the text of a checkpoint, and the open of a signed checkpoint.
- `tlog-proof`: the text of an offline proof, and its verification under a policy.
- `tlog-policy`: the read and write of a policy file.
- `tlog-tiles`: tile paths and the read of entry bundles.
- `benchmark`: the performance limit against the Go libraries, and how to measure it.

### Modified Capabilities
- `quality-gates`: adds the job for the Go vectors, and the runs of the vectors in Node and in Chromium.

## Impact

- `src/`: one module for each format, and the barrel.
- `interop/`: a Go module for vectors and benchmarks. The npm package does not contain it.
- `scripts/`: the Node and Chromium runners also run the vectors, and a benchmark script.
- `package.json`: two runtime dependencies. The package stays private.
- `.github/workflows/ci.yml`: one new job. Its status check is not required until an owner adds it to the ruleset.
