# Spec Delta

## ADDED Requirements

### Requirement: Go vectors
A pull request SHALL fail when the committed reference vectors differ from what the Go libraries at the pinned versions make, or when a Go library refuses a note or a proof file that the package writes.

#### Scenario: Changed vector
- **WHEN** a pull request changes a committed vector so that it differs from the Go output
- **THEN** the job of the Go vectors fails

#### Scenario: Refused output
- **WHEN** a change makes the package write a note that Go does not verify
- **THEN** the job of the Go vectors fails

## MODIFIED Requirements

### Requirement: The built package loads in Node
A pull request SHALL fail when the built package, resolved through its own `exports` map under Node, does not load, exports a different set of names than the source barrel, or fails a reference vector with WebCrypto or with `@noble/curves`.

#### Scenario: Broken specifier in dist
- **WHEN** the build emits an import that Node cannot resolve
- **THEN** the distribution job fails at the Node smoke step

#### Scenario: Export drift
- **WHEN** the built entry exports a set of names different from `src/index.ts`
- **THEN** the distribution job fails and prints both sets

#### Scenario: Failed vector in Node
- **WHEN** the built package gives a different result than a reference vector under Node
- **THEN** the distribution job fails and names the vector

### Requirement: The built package loads in Chromium
A pull request SHALL fail when the built entry does not load as an ES module in headless Chromium, exports a different set of names than the source barrel, or fails a reference vector with WebCrypto or with `@noble/curves`. The page SHALL resolve only the runtime dependencies of `package.json`.

#### Scenario: Browser load failure
- **WHEN** the built entry imports a module that a browser cannot resolve
- **THEN** the distribution job fails at the browser step with the page error

#### Scenario: Failed vector in Chromium
- **WHEN** the built package gives a different result than a reference vector in the page
- **THEN** the distribution job fails and names the vector
