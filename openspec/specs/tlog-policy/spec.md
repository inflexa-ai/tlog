# tlog-policy Specification

## Purpose
The policy file of c2sp.org/tlog-policy: the logs, the witnesses, the groups, and the quorum that a verifier accepts, as text and as data.

## Requirements

### Requirement: Read of a policy
The reader SHALL accept the lines `log`, `witness`, `group`, and `quorum`, comments, and empty lines, with spaces and tabs between the items. A log key SHALL have the signature type 0x01, and a witness key 0x04 or 0x06, else the call SHALL throw `KEY_UNSUPPORTED`. A key that does not read SHALL give the code of the key reader. The call SHALL throw `SIZE_UNSUPPORTED` for a threshold above 2^53 − 1, and `POLICY_MALFORMED` for each other break of the specification.

#### Scenario: Example of the specification
- **WHEN** a caller reads a policy with two witness groups and a group of groups
- **THEN** the result holds each log, witness, and group in order, `any` as the threshold 1, and `all` as the count of the members

#### Scenario: Broken rule
- **WHEN** a policy has no quorum line or two, an unknown keyword, a name that no line before defines, a name in use, the name `none` for a witness or a group, a member in two places, a threshold of 0 or above the count of the members (up to 2^53 − 1), two lines with one public key, a control character, or a last line without a newline
- **THEN** the call throws `POLICY_MALFORMED`

### Requirement: Write of a policy
The writer SHALL give a text that reads back to the same policy, and SHALL refuse a policy that the reader refuses.

#### Scenario: Round trip
- **WHEN** a caller writes a policy and reads the text
- **THEN** the result equals the input

#### Scenario: Item with a space
- **WHEN** a name or a URL is empty, or has a space, a tab, or a newline
- **THEN** the writer throws `POLICY_MALFORMED`
