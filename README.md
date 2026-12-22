# tlog

`@inflexa-ai/tlog` holds the generic transparency-log formats for TypeScript: RFC 6962 Merkle tree hashes and proofs, and the C2SP formats for signed notes, checkpoints, tiles, and proof files. It runs in a browser, in Node, and in Bun.

<a href="https://scorecard.dev/viewer/?uri=github.com/inflexa-ai/tlog"><img alt="OpenSSF Scorecard" src="https://api.scorecard.dev/projects/github.com/inflexa-ai/tlog/badge" /></a>
<a href="./LICENSE"><img alt="License: Apache-2.0" src="https://img.shields.io/badge/license-Apache--2.0-blue.svg" /></a>

## Install

```sh
npm install @inflexa-ai/tlog
```

## Verify a proof file

```ts
import { leafHash, parsePolicy, parseTlogProof, verifyTlogProof } from "@inflexa-ai/tlog";

const policy = parsePolicy(`log ${logVkey}\nquorum none\n`);
const checkpoint = await verifyTlogProof(parseTlogProof(text), leafHash(entry), policy);
```

The call returns the checkpoint, or it throws. Each failed check throws a `TlogError` with a stable `code`. No check returns `false`.

## API

| Format | Functions |
| --- | --- |
| [RFC 6962](https://www.rfc-editor.org/rfc/rfc6962.html) hashes and proofs | `leafHash`, `nodeHash`, `treeHash`, `proveInclusion`, `proveConsistency`, `verifyInclusion`, `verifyConsistency` |
| The stored hashes of `golang.org/x/mod/sumdb/tlog` | `storedHashIndex`, `storedHashes` |
| [signed-note](https://c2sp.org/signed-note) | `vkey`, `parseVkey`, `formatVkey`, `ed25519Signer`, `signNote`, `openNote` |
| [tlog-checkpoint](https://c2sp.org/tlog-checkpoint) | `parseCheckpoint`, `formatCheckpoint`, `openCheckpoint` |
| [tlog-proof](https://c2sp.org/tlog-proof) | `parseTlogProof`, `formatTlogProof`, `verifyTlogProof` |
| [tlog-policy](https://c2sp.org/tlog-policy) | `parsePolicy`, `formatPolicy` |
| [tlog-tiles](https://c2sp.org/tlog-tiles) | `tilePath`, `parseTilePath`, `readEntryBundle` |

A builder of a root or of a proof reads the stored hashes through a `HashReader`. It calls the reader one time, with each index that it needs.

## What to know before you use it

- **Parsers do no verification.** `parseTlogProof` and `parseCheckpoint` only read a text. No signature covers the `extra` data of a proof. Trust only what `verifyTlogProof`, `openCheckpoint`, or `openNote` returns.
- **The origin selects the key.** `openCheckpoint` and `verifyTlogProof` accept a checkpoint only under a key that has the origin as its name.
- **The parsers are strict.** They refuse base64 that is not canonical, and two signature lines of one key. The Go libraries accept these texts. tlog-checkpoint forbids the two lines, and `openNote` applies the same rule to each note.
- **Witness cosignatures have no support.** A policy with a quorum other than `none` causes `QUORUM_UNSUPPORTED`.
- **Sizes are `number`.** The checks and the parsers work up to 2^53 - 1. The builders work up to a tree of 2^52 + 1 leaves, because a larger tree has a stored-hash index above 2^53 - 1. Above its limit, a parser or a builder throws `SIZE_UNSUPPORTED`.
- **Ed25519 uses WebCrypto.** When WebCrypto has no Ed25519, a verification uses `@noble/curves`. A signature always needs WebCrypto.
- **Do not change an argument before the promise settles.** The asynchronous functions do not copy their arguments.

## Contribute

Read [CONTRIBUTING.md](./CONTRIBUTING.md). To report a vulnerability, obey [SECURITY.md](./SECURITY.md).

## License

This repository uses the Apache License 2.0. Refer to [LICENSE](./LICENSE) and [NOTICE](./NOTICE).
