# Design

## Context

See proposal.md for the why. A parser or a proof check that accepts one wrong input accepts a forged log, so each rule below has one owner in the code. The specifications are C2SP at commit `036496465e60816d209d67dbf550e5f3d7c79d81`: signed-note, tlog-checkpoint, tlog-cosignature at v1.1.0, tlog-tiles at v1.0.0 (each equal to its tag), and tlog-proof and tlog-policy (no tag exists).

Probed facts (Apple M4 Pro, Go 1.27.1, x/mod v0.43.0, Node 24.24.0, Bun 1.4.2):

- The stored-hash index of a tree is about twice its size. `TreeHash` of 2^53 − 1 leaves reads 53 indexes: 52 are above 2^53 − 1, and 26 have no exact `number`.
- `@noble/hashes` 2.5.0 hashes 65 bytes in about 330 ns, Go in 54 ns with the SHA-256 instructions of the CPU. Version 2.4.0 needs about twice the time of 2.5.0.
- `importKey` for Ed25519 costs 1.6 µs in Node and 0.3 µs in Bun, against 49 µs and 31 µs for the verification.
- In V8, a spread or a destructuring of a typed array goes through its iterator, and costs more than the hash of a key.
- To make a typed array or a view costs about 20 ns in V8. Go makes a slice for nothing, so `readEntryBundle` pays it for each entry.

## Goals / Non-Goals

**Goals:**
- The bytes of the Go libraries, and the refusals of C2SP where Go is lax.
- Our own code stays within 2 times Go. Only a primitive of the platform can go past it.

**Non-Goals:**
- WebAssembly for SHA-256, or a hand-written SHA-256. The first is a separate decision, the second is unaudited cryptography.
- A cache of imported keys. It gains under 4% and adds a copy of state that can be stale.

## Decisions

1. **The number range of the hash reader.** `HashReader` takes `number[]`, so `storedHashIndex` throws `SIZE_UNSUPPORTED` for an index above 2^53 − 1. A tree of n leaves has 2n − ones(n) stored hashes, so the largest tree whose every index is exact has 2^52 + 1 leaves. A builder gives the right bytes or throws, also above that size. Checking and parsing work to 2^53 − 1. Alternatives: `bigint[]`, or `{ level, n }` pairs, both a change of the agreed API.

2. **One walk per direction.** The builders walk from the root to the leaf, collect the ranges, and read them in one call. The checks fold from the leaf as RFC 9162 does, with no allocation. The two are written apart, so an error in one shows as a failed check of the other. The Go library walks each tree two times.

3. **`openCheckpoint` needs a key with the name of the origin.** tlog-proof asks for "a log public key configured for that origin line", and tlog-policy says the key name "MUST correspond to the log's origin line". Without the rule, a caller with the keys of two logs accepts a tree of log A that log B signed. A log whose key name differs from its origin opens with `openNote` and `parseCheckpoint`.

4. **Origins obey tlog-cosignature v1.1.0**, which tlog-checkpoint names: no space and no plus. `go.sum database tree` is thus not an origin here.

5. **Duplicate lines.** signed-note tells a verifier to ignore unknown keys, and tlog-checkpoint forbids two lines with one name and ID. signed-note has no such rule, and `openNote` applies it by choice to the known keys. Thus `openNote` refuses a duplicate of a known key, and `openCheckpoint` refuses each duplicate.

6. **Signature types stay out of `Vkey`.** The key ID is a hash over the type, so the type of a key is the one that gives its ID. Policies keep witness keys (0x04, 0x06) this way with no new field, and `openNote` refuses a witness key instead of reading its cosignature as a plain signature.

7. **The policy writer reads its own output.** The rules of a policy have one owner, the reader. The writer refuses an item that would split in two, writes the text, and parses it.

8. **WebCrypto first, `@noble/curves` on demand.** The library loads through a dynamic import, so a bundle for a modern runtime does not run it. It verifies with the RFC 8032 rules, not with its ZIP 215 default.

9. **`atob` is not the base64 reader**: it accepts absent padding, white space, and unused bits. A table reader checks each symbol and the unused bits, in half the time of decode, encode, and compare. The writer also uses a table, because `btoa` needs a string of the bytes and is slow in Chromium.

10. **Go libraries for the vectors**: `golang.org/x/mod` v0.43.0 (tree, notes), `github.com/transparency-dev/formats` v0.1.1 (proof files), `filippo.io/torchwood` v0.11.0 (tile paths, bundles, policies, the full verification). They are the reference implementations. They stay in `interop/`, which the npm package does not contain.

11. **One vector check, three runtimes.** `src/test/vectors.ts` uses Web APIs only and gets the package as an argument. `bun test`, the Node runner, and the page run the same list of cases, with each Ed25519 implementation.

12. **Runtime dependencies**: `@noble/hashes` and `@noble/curves` 2.5.0, pinned. The hash functions are synchronous, and WebCrypto has no synchronous hash. Both are audited, have no other dependency, and pass the 14-day age rule.

13. **The time without the primitive is a subtraction for SHA-256, and a measurement for Ed25519.** Each call of SHA-256 counts with the time that the same runtime needs for that call alone and at that input size. For Ed25519, each side runs again with a constant answer in its place, because its time differs by more than the time of the rest. A script counts the calls. The shares of a CPU profile cannot give this number: on macOS, the Go profiler puts too many samples into system calls. The flame graphs show where the time goes, and not how long it is.

14. **`type` in place of `interface`.** The lint of the repository asks for it. The shapes are those of the issue.

## Error codes

| Code | Cause |
| --- | --- |
| `BASE64_MALFORMED` | Base64 that is not canonical |
| `CHECKPOINT_MALFORMED` | Checkpoint text that breaks the format |
| `CONSISTENCY_INVALID`, `INCLUSION_INVALID` | A proof that does not connect its hashes |
| `ED25519_UNSUPPORTED` | The caller asked for WebCrypto only, and it has no Ed25519 |
| `ENTRY_BUNDLE_MALFORMED` | A cut, empty, or too long bundle |
| `HASH_MALFORMED` | A hash that does not have 32 bytes |
| `HASH_READER_INVALID` | A reader that returns a different count of hashes |
| `KEY_ID_MISMATCH`, `KEY_MALFORMED`, `KEY_UNSUPPORTED` | A key with a wrong ID, a broken key, a signature type that is not for this use or a known key that shares its name and ID with a second one |
| `NOTE_MALFORMED` | A note that breaks the format |
| `ORIGIN_MISMATCH` | No key of the origin signed the checkpoint |
| `POLICY_MALFORMED` | A policy that breaks the format |
| `PROOF_MALFORMED` | A proof file that breaks the format |
| `QUORUM_UNSUPPORTED` | A quorum other than `none` |
| `RANGE_INVALID` | A number outside its range, also the index of a proof file at or above the size of the checkpoint |
| `SIGNATURE_DUPLICATE`, `SIGNATURE_INVALID`, `SIGNATURE_MISSING` | Two lines of one key, a bad signature of a known key, no signature of a known key |
| `SIZE_UNSUPPORTED` | A number in a text, or a stored-hash index, above 2^53 − 1. A reader can give it before it sees a second fault of the text |
| `TILE_PATH_MALFORMED` | A text that is not the one path of a tile |

## Responsibility map

| # | Rule | Enforced at | Test | Findings |
| --- | --- | --- | --- | --- |
| M1 | Leaf and node hashes have the prefixes 0x00 and 0x01, and a node takes two 32-byte hashes | `src/tree.ts:23` `leafHash`, `src/tree.ts:30` `nodeHash`, `src/tree.ts:41` `assertHash` | `tree.test.ts` "hashes"; vectors "the roots and the stored hashes of each size" | |
| M2 | No size or index goes through a 32-bit operator whole | `src/tree.ts:63` `high`, `src/tree.ts:78` `floorLog2` | vectors "… that a builder makes at 2^31, 2^32, and 2^52", "the checks of proofs at 2^31, 2^32, 2^52, and 2^53 - 1" | |
| M3 | A stored-hash index is exact or refused, before any read | `src/tree.ts:92` `storedHashIndex` | `tree.test.ts` "an index is exact up to 2^53 - 1, and refused above it", "the largest tree of the builders" | |
| M4 | The reader gets one call, and its answer has one 32-byte hash per index | `src/tree.ts:96` `readHashes` | `tree.test.ts` "the reader gets one call, and must return one hash for each index" | F2 |
| M5 | Indexes and sizes of a call are in range | `src/tree.ts:57` `assertIndex`, `src/tree.ts:59` `assertSizes` | `tree.test.ts` "a size or an index outside its range is refused" | |
| M6 | A proof has exactly the length and the order for its sizes | `src/tree.ts:211` `foldPath`, `src/tree.ts:249` `connectsRoots` | `tree.test.ts` "each inclusion proof is that of RFC 6962 …", "each consistency proof …", "no random proof verifies" | |
| N1 | Base64 is canonical everywhere | `src/encoding.ts:66` `decodeBase64Into` | `encoding.test.ts` "base64" | |
| N2 | A decimal has no leading zero, and is at most 2^53 − 1 | `src/encoding.ts:125` `parseDecimal` | `encoding.test.ts` "decimals" | |
| N3 | A note is well-formed text with newline as the only control character | `src/encoding.ts:122` `isNoteText` | `encoding.test.ts` "note text holds each character …"; `note.test.ts` "Scenario: Control character" | |
| N4 | A key name has no space, plus, control character, or lone surrogate | `src/vkey.ts:24` `isKeyName` | `vkey.test.ts` "Scenario: Key name" | |
| N5 | A key ID is the hash of name, type, and key, for each key that a call uses | `src/vkey.ts:72` `parseTypedVkey`, `src/vkey.ts:93` `typeOf` | `vkey.test.ts` "an ID that is not the hash …"; `note.test.ts` "a known key whose ID is not the hash …", "a cosignature key does not verify …"; `vkey.test.ts` "the key holds a copy of the public key" | K6, F4, T6 |
| N6 | A bad signature or a duplicate of a known key refuses the note, and an unknown key counts for nothing | `src/note.ts:85` `verifyNote` | `note.test.ts` "Scenario: Known and unknown signatures", "Bad signature after a good one", "Two lines of one key" | |
| N8 | A signature that matches two known keys refuses the note, as in Go | `src/note.ts:99` `verifyNote` | `note.test.ts` "Scenario: Two known keys with one name and key ID" | K1, T4, K13 |
| N7 | The WebCrypto fallback runs only when WebCrypto has no Ed25519, never after a failed check | `src/ed25519.ts:17` `importKey`, `src/ed25519.ts:22` `verifyEd25519` | `note.test.ts` "a runtime with no Ed25519 in WebCrypto"; `scripts/browser.mjs` | |
| N9 | Each note that `signNote` writes has the form that `openNote` and Go read: 1 to 100 signatures of 64 bytes | `src/note.ts:50` `signNote`, `src/note.ts:58` `signNote` | `note.test.ts` "Scenario: More signers than a reader accepts", "Scenario: Signature of a wrong size" | K7, F3, T3 |
| E1 | The spec names the code of each refusal. A part of a text (base64, a hash, a key, a number) gives the code of the reader of that part | `src/error.ts:1` `TlogErrorCode` | each negative test asserts its code | K3, K4, K5, F14, K14 |
| C1 | A checkpoint opens only under a key with the name of its origin | `src/checkpoint.ts:64` `openCheckpoint` | `checkpoint.test.ts` "Scenario: Key of a different log" | |
| C2 | No two lines of a checkpoint have one name and ID | `src/checkpoint.ts:61` `openCheckpoint` | `checkpoint.test.ts` "Scenario: Two lines of an unknown key" | |
| C3 | A written line cannot hold a second line | `src/checkpoint.ts:20` `assertOrigin`, `src/checkpoint.ts:24` `assertExtension`, `src/policy.ts:143` `formatPolicy` | `checkpoint.test.ts` "Scenario: Line injection"; `policy.test.ts` "Scenario: Item with a space" | |
| P1 | A quorum other than `none` is refused before any other check | `src/proof.ts:46` `verifyTlogProof` | `proof.test.ts` "Scenario: Witness quorum" | |
| P2 | The root and the size of the inclusion check come from the opened checkpoint, never from the proof file | `src/proof.ts:49` `verifyTlogProof` | `proof.test.ts` "Scenario: Other leaf", "Scenario: Unknown log" | |
| Q1 | Each rule of tlog-policy has one owner for the reader and the writer | `src/policy.ts:110` `applyLine`, `src/policy.ts:146` `formatPolicy` | `policy.test.ts` "Scenario: Broken rule", "a policy that the reader refuses is not written" | |
| T1 | A tile has one path | `src/tile.ts:34` `parseTilePath` | `tile.test.ts` "Scenario: Second spelling" | |
| T2 | A bundle has 1 to 256 whole entries | `src/tile.ts:41` `readEntryBundle` | `tile.test.ts` "entry bundles" | |
| B1 | Our own code takes at most 2 times Go, without the primitives of the platform on each side | `scripts/bench.mjs` `ownTime` | a person runs `bun run bench <folder>` | |

Copies of state:

| Copy | Key | Writer | Invalidation | Staleness |
| --- | --- | --- | --- | --- |
| `nodeInput`, the input buffer of a node hash | none | `nodeHash` | each call writes all 64 bytes, and the hash is synchronous | none |
| `SCRATCH`, the buffer of a key ID, a leaf hash, and a base64 text | none | `parseTypedVkey`, `idOf`, `leafHash`, `utf8Size`, `encodeBase64`, `encodeBase64Lines` | each user writes the bytes that it reads, and ends before the next one starts | none |

Access and concurrency: the package has no owner of data and no shared state between calls. A call that returns a promise reads its arguments until the promise settles, thus a caller must not change them before that.

## Risks / Trade-offs

- [WebCrypto and `@noble/curves` can disagree on a signature that a malicious signer made on purpose, because RFC 8032 permits two equations] → Only the holder of the log key can make one. That holder can be the party under suspicion, and can show one client a checkpoint that Go refuses. The signature still comes from the log key, and `ed25519: "webcrypto"` excludes `@noble/curves`. The WebCrypto engines can still differ, for example on a key of small order: with such a key, each person can sign, and Go and Bun accept the signature, but Node and `@noble/curves` refuse it. Thus such a key must not come into the list of trusted keys.
- [SHA-256 in JavaScript is 4 to 7 times slower than Go, which uses the instructions of the CPU] → The benchmark measures it for each input size. WebAssembly is the only known way around it, and is not in this change.
- [A log with an origin that has a space does not open] → Decision 4. `openNote` still opens its notes.

## Questions for the user

None is open. The answers of 2026-12-22 confirm decisions 1 and 3 and the error codes.
