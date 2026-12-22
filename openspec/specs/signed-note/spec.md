# signed-note Specification

## Purpose
Verifier keys and signed notes of c2sp.org/signed-note@v1.1.0 with Ed25519 signatures (type 0x01): the write of a note, and the strict open of a note against known keys.

## Requirements

### Requirement: Verifier keys
A verifier key SHALL read and write as `<name>+<hex key ID>+<base64(type || public key)>`. The reader SHALL refuse a malformed name or key with `KEY_MALFORMED`, a key ID that is not the hash of the content with `KEY_ID_MISMATCH`, and a signature type other than Ed25519 with `KEY_UNSUPPORTED`.

#### Scenario: Example of the specification
- **WHEN** a caller reads the example key of signed-note
- **THEN** the key verifies the example note, and writes back to the same text

#### Scenario: Key name
- **WHEN** a name is empty, or has a plus, a Unicode space, a control character, or a lone surrogate
- **THEN** the call throws `KEY_MALFORMED`

#### Scenario: Cosignature key
- **WHEN** a caller reads a verifier key of type 0x04
- **THEN** the call throws `KEY_UNSUPPORTED`

### Requirement: Canonical base64
Each reader of the package SHALL refuse base64 that is not the canonical encoding of RFC 4648 section 3.5 with `BASE64_MALFORMED`.

#### Scenario: Unused bits are set
- **WHEN** the last symbol of a signature or of a root hash has a set bit that the bytes do not use
- **THEN** the call throws `BASE64_MALFORMED`, although Go accepts the text

### Requirement: Write of a note
The writer SHALL give the same bytes as `golang.org/x/mod/sumdb/note` for the same key and text. It SHALL refuse a text that a reader refuses, a note with no signer, and a note with more than 100 signers, with `NOTE_MALFORMED`, two signers of one key with `SIGNATURE_DUPLICATE`, and a signature that does not have 64 bytes with `SIGNATURE_INVALID`.

#### Scenario: Same bytes as Go
- **WHEN** the package signs a text of the reference vectors with the Go key
- **THEN** the note has the bytes of the Go note

#### Scenario: Go reads the notes
- **WHEN** Go opens each note that the package writes
- **THEN** Go verifies each note

#### Scenario: Text without a final newline
- **WHEN** the text does not end with a newline
- **THEN** the call throws `NOTE_MALFORMED`

#### Scenario: More signers than a reader accepts
- **WHEN** a caller writes a note with 101 signers
- **THEN** the call throws `NOTE_MALFORMED`, because Go and this package refuse to read that note

#### Scenario: Signature of a wrong size
- **WHEN** a signer returns a signature that does not have 64 bytes
- **THEN** the call throws `SIGNATURE_INVALID`

### Requirement: Open of a note
The reader SHALL split the text and the signatures at the last empty line, and SHALL refuse a note that breaks the format with `NOTE_MALFORMED`. It SHALL ignore a signature of an unknown key, and SHALL report how many it ignored. It SHALL refuse the whole note when a known key has a bad signature (`SIGNATURE_INVALID`), when a known key has two lines (`SIGNATURE_DUPLICATE`), and when no known key signed (`SIGNATURE_MISSING`). It SHALL accept 100 signature lines and refuse more.

#### Scenario: Known and unknown signatures
- **WHEN** a note has a valid signature of a known key and a signature of an unknown key
- **THEN** the call returns the text, the known key, and the count 1 of unknown signatures

#### Scenario: Bad signature after a good one
- **WHEN** one known key has a valid line and a different known key has a bad line
- **THEN** the call throws `SIGNATURE_INVALID`

#### Scenario: Two lines of one key
- **WHEN** a known key has two lines, each valid or the second one bad
- **THEN** the call throws `SIGNATURE_DUPLICATE`, although Go accepts the note

#### Scenario: Same name, different key ID
- **WHEN** a line has the name of a known key and a different key ID
- **THEN** the line counts as unknown

#### Scenario: Two known keys with one name and key ID
- **WHEN** a signature line matches two keys in the list of the caller, also when the two keys are equal
- **THEN** the call throws `KEY_UNSUPPORTED`, as Go refuses an ambiguous key, and a note with no such line still opens

#### Scenario: Control character
- **WHEN** a note has a tab, a carriage return, or a lone surrogate
- **THEN** the call throws `NOTE_MALFORMED`

### Requirement: Ed25519 implementation
Verification SHALL use WebCrypto, and SHALL use `@noble/curves` when the caller asks for it, or by default when WebCrypto has no Ed25519. A caller that asks for WebCrypto only SHALL get `ED25519_UNSUPPORTED` where WebCrypto has no Ed25519. Signing SHALL use WebCrypto only.

#### Scenario: No WebCrypto Ed25519
- **WHEN** the runtime has no Ed25519 in WebCrypto, for example a page that is not a secure context
- **THEN** a note opens with the default option, and throws `ED25519_UNSUPPORTED` with the option `webcrypto`

#### Scenario: Key pair of a different algorithm
- **WHEN** a caller makes a signer from an ECDSA key pair
- **THEN** the call throws `KEY_UNSUPPORTED`
