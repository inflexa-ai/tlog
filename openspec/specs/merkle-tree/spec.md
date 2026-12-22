# merkle-tree Specification

## Purpose
RFC 6962 Merkle tree hashes with SHA-256, the stored-hash layout that a log keeps, and the build and the check of inclusion and consistency proofs, with the same bytes as `golang.org/x/mod/sumdb/tlog`.

## Requirements

### Requirement: Leaf and node hashes
The hash of a leaf SHALL be `SHA-256(0x00 || entry)`, the hash of a node SHALL be `SHA-256(0x01 || left || right)`, and the root of the empty tree SHALL be `SHA-256("")` (RFC 6962 section 2.1). An input hash that does not have 32 bytes SHALL be refused with `HASH_MALFORMED`.

#### Scenario: Hashes agree with Go
- **WHEN** the package hashes the leaves and the nodes of the reference vectors
- **THEN** each hash has the bytes of the Go library

#### Scenario: Hash of the wrong length
- **WHEN** a node hash, a proof, or a checkpoint gets a hash of 31 or 33 bytes
- **THEN** the call throws `HASH_MALFORMED`

### Requirement: Stored-hash layout
The index of a stored hash, and the hashes to store for a new leaf, SHALL be those of `golang.org/x/mod/sumdb/tlog`. An index above 2^53 − 1 has no exact `number`, so an operation that needs one SHALL throw `SIZE_UNSUPPORTED` and SHALL NOT read a hash. Each index of a tree of 2^52 + 1 leaves is exact, and a larger tree has an index that is not.

#### Scenario: Append
- **WHEN** a caller appends the stored hashes of leaf 0, 1, 2 and so on to a list
- **THEN** each hash is at its stored-hash index, and the list has the bytes of the Go list

#### Scenario: Largest tree of the builders
- **WHEN** a caller asks for the root, an inclusion proof of leaf 0, or a consistency proof from size 1 for a tree of 2^52 + 1 leaves, or appends leaf 2^52
- **THEN** each result has the bytes of the Go library

#### Scenario: One leaf above the largest tree
- **WHEN** a caller asks for the same of a tree of 2^52 + 2 leaves, or appends leaf 2^52 + 1
- **THEN** the call throws `SIZE_UNSUPPORTED`, and the reader gets no call

### Requirement: Hash reader
An operation SHALL call the hash reader at most one time, with every index that it needs, and SHALL NOT call it when it needs none. A reader that returns a different count of hashes SHALL cause `HASH_READER_INVALID`.

#### Scenario: Short answer
- **WHEN** the reader returns fewer or more hashes than indexes
- **THEN** the call throws `HASH_READER_INVALID`

### Requirement: Build of roots and proofs
The root, the inclusion proofs, and the consistency proofs SHALL have the bytes of the Go library. An index or a size outside its range (`0 <= index < size`, `1 <= oldSize <= newSize`) SHALL be refused with `RANGE_INVALID`.

#### Scenario: Proofs agree with Go
- **WHEN** the package builds the roots and the proofs of the reference vectors, also at the sizes 2^31 ± 1 and 2^32 ± 1
- **THEN** each root and each proof has the bytes of the Go library

#### Scenario: Consistency from the empty tree
- **WHEN** a caller asks for a consistency proof from size 0
- **THEN** the call throws `RANGE_INVALID`

### Requirement: Check of proofs
The check of a proof SHALL accept exactly the proofs of RFC 6962 for the given sizes, index, and roots, up to the size 2^53 − 1. It SHALL throw `INCLUSION_INVALID` or `CONSISTENCY_INVALID` for each other proof of 32-byte hashes, and `HASH_MALFORMED` when the leaf, a root, or a hash that it uses does not have 32 bytes.

#### Scenario: Valid proofs of large trees
- **WHEN** the package checks the Go proofs at the sizes 2^31 ± 1, 2^32 ± 1, and 2^53 − 1
- **THEN** each check passes

#### Scenario: Changed proof
- **WHEN** one hash of a valid proof changes, a hash is added or removed at either end, or the index, the leaf, or a root changes
- **THEN** the check throws the code of its proof kind

#### Scenario: Equal sizes
- **WHEN** the old size and the new size are equal
- **THEN** the check accepts only an empty proof and equal roots
