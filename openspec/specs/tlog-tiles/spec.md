# tlog-tiles Specification

## Purpose
The read side of c2sp.org/tlog-tiles@v1.0.0: the path of a tile or of an entry bundle, and the entries of a bundle.

## Requirements

### Requirement: Tile paths
A tile SHALL have one path, `tile/<level>/<index>[.p/<width>]`, with the level 0 to 63 or `entries`, and the width 256 without a suffix. The writer SHALL refuse a tile outside these ranges with `RANGE_INVALID`. The reader SHALL refuse a text whose index reads as a number above 2^53 − 1 with `SIZE_UNSUPPORTED`, and each other text that is not the path of a tile with `TILE_PATH_MALFORMED`.

#### Scenario: Paths agree with Go
- **WHEN** the package writes and reads the tile paths of the reference vectors
- **THEN** each path and each tile equals the Go one

#### Scenario: Second spelling
- **WHEN** a path has a leading zero in the level or the width, an extra group `x000`, a width of 256, or a group without `x`
- **THEN** the call throws `TILE_PATH_MALFORMED`

### Requirement: Entry bundles
The reader SHALL return the entries of a bundle of big-endian uint16 length-prefixed records. A cut record, an empty bundle, and a bundle of more than 256 entries SHALL cause `ENTRY_BUNDLE_MALFORMED`.

#### Scenario: Go bundle
- **WHEN** the package reads a bundle of the reference vectors, which has an empty entry
- **THEN** the entries equal the Go entries

#### Scenario: Cut bundle
- **WHEN** the last byte of a bundle is absent, or one byte follows the last record
- **THEN** the call throws `ENTRY_BUNDLE_MALFORMED`
