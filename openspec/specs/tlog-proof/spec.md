# tlog-proof Specification

## Purpose
The offline proof file of c2sp.org/tlog-proof (`c2sp.org/tlog-proof@v1`): its text, and its verification for one leaf hash under a policy.

## Requirements

### Requirement: Proof text
The reader and the writer SHALL agree with the Go library on the bytes of a proof, with and without the `extra` line. The reader SHALL refuse a text that breaks the format with `PROOF_MALFORMED`, a hash that does not have 32 bytes with `HASH_MALFORMED`, and an index above 2^53 − 1 with `SIZE_UNSUPPORTED`. The checkpoint in a proof SHALL be the text as it is, which no check covered.

#### Scenario: Go proof
- **WHEN** a caller reads a Go proof of the reference vectors and writes it
- **THEN** the text has the same bytes

#### Scenario: Go reads the proofs
- **WHEN** Go verifies each proof file that the package writes
- **THEN** each verification passes

#### Scenario: Malformed text
- **WHEN** the header, the index line, or the empty line before the checkpoint is absent
- **THEN** the call throws `PROOF_MALFORMED`

### Requirement: Verification under a policy
The verification SHALL open the checkpoint with the log keys of the policy, then check the inclusion of the leaf hash at the index of the proof, and SHALL return the checkpoint. A policy with a quorum other than `none` SHALL cause `QUORUM_UNSUPPORTED` before any other check.

#### Scenario: Valid proof
- **WHEN** the policy lists the log of the proof, and the leaf hash is the one at the index
- **THEN** the call returns the checkpoint

#### Scenario: Other leaf
- **WHEN** the leaf hash or the index differs from the logged one
- **THEN** the call throws `INCLUSION_INVALID`, or `RANGE_INVALID` for an index at or above the size of the checkpoint

#### Scenario: Unknown log
- **WHEN** no log of the policy signed the checkpoint
- **THEN** the call throws `SIGNATURE_MISSING`

#### Scenario: Witness quorum
- **WHEN** the quorum of the policy names a witness or a group
- **THEN** the call throws `QUORUM_UNSUPPORTED`
