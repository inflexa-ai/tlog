# benchmark Specification

## Purpose
The performance limit of the package against the Go libraries, and the benchmark and the profile that show it. The benchmark is a script for a person, not a gate: a hosted runner gives noisy times.

## Requirements

### Requirement: Performance limit
Each public operation SHALL take at most 2 times the time of the same operation in the Go library, on the same machine and the same input. An operation above that limit SHALL have a profile that shows the time in a primitive of the JavaScript platform, and the rest of its time SHALL be at most 2 times the Go time without the Go primitive. SHA-256, Ed25519, a text encoder, a typed array, and a promise are such primitives.

#### Scenario: Benchmark
- **WHEN** a person runs the benchmark
- **THEN** it prints, for Node, Bun, and Chromium, the time and the ratio to Go of the hashes, the proofs, the notes, the readers, and the check of a full proof file, on a small and on a large tree

#### Scenario: Other work on the machine
- **WHEN** the machine does other work during the benchmark
- **THEN** each ratio compares the fastest of the samples that Go and the runtime took in turns, the output shows the spread and the load average, and an operation whose ratios do not agree after a second try has a mark

#### Scenario: Profile
- **WHEN** a person runs the profile for an operation
- **THEN** it writes a flame graph of the package and one of the Go library
