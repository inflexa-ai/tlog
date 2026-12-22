# tlog-checkpoint Specification

## Purpose
The checkpoint text of c2sp.org/tlog-checkpoint@v1.1.0 (origin, tree size, root hash, extension lines), and the open of a checkpoint that a key of its origin signed.

## Requirements

### Requirement: Checkpoint text
The reader and the writer SHALL refuse with `CHECKPOINT_MALFORMED` an origin that breaks the rules of c2sp.org/tlog-cosignature@v1.1.0 (1 to 255 bytes of UTF-8, no Unicode space, plus, or control character), a size line that is not a decimal without leading zeros, and an empty extension line. A size above 2^53 − 1 SHALL cause `SIZE_UNSUPPORTED`, and a root that does not have 32 bytes `HASH_MALFORMED`.

#### Scenario: Round trip
- **WHEN** a caller writes a checkpoint with extension lines and reads the text
- **THEN** the result equals the input

#### Scenario: Size limit
- **WHEN** the size line is 9007199254740991 or 9007199254740992
- **THEN** the reader accepts the first and throws `SIZE_UNSUPPORTED` for the second

#### Scenario: Line injection
- **WHEN** an origin or an extension line that a caller writes holds a newline
- **THEN** the writer throws `CHECKPOINT_MALFORMED`

#### Scenario: Size with a leading zero
- **WHEN** the size line is `01`, `+1`, `1.0`, or empty
- **THEN** the reader throws `CHECKPOINT_MALFORMED`

### Requirement: Open of a signed checkpoint
A signed checkpoint SHALL open only when a known key whose name is the origin signed it. The call SHALL throw `SIGNATURE_MISSING` when no known key signed it, and `ORIGIN_MISMATCH` when each known key that signed it has a different name. Two signature lines with one name and one key ID SHALL cause `SIGNATURE_DUPLICATE`, also for an unknown key.

#### Scenario: Key of a different log
- **WHEN** the known keys are those of two logs, and the key of log B signed a checkpoint with the origin of log A
- **THEN** the call throws `ORIGIN_MISMATCH`

#### Scenario: Two lines of an unknown key
- **WHEN** a checkpoint has a valid log signature and two lines of one unknown key
- **THEN** the call throws `SIGNATURE_DUPLICATE`
