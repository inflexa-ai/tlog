# quality-gates Specification

## Purpose

The checks that refuse a change to `@inflexa-ai/tlog` before it merges: format, lint, types, tests, coverage, mutation, the shape of the built package, workflow hygiene, and contribution provenance.

## Requirements

### Requirement: Code format gate
A pull request SHALL fail when a TypeScript or JavaScript file of the package (`src/`, `scripts/`, the root config files) differs from the output of the formatter.

#### Scenario: Unformatted file
- **WHEN** a pull request changes a file of `src/` so that the formatter would rewrite it
- **THEN** the static check job fails and names the file

### Requirement: Lint gate
A pull request SHALL fail on any lint diagnostic, a warning included, under the shared Inflexa configuration.

#### Scenario: Lint error
- **WHEN** a pull request adds code that breaks a rule of the configuration
- **THEN** the static check job fails and names the rule

#### Scenario: Lint warning
- **WHEN** a rule reports at the warning level
- **THEN** the run fails as for an error

### Requirement: No Node built-in in the source
A pull request SHALL fail when a module under `src/` imports a Node built-in, with or without the `node:` prefix.

#### Scenario: node import in src
- **WHEN** a file under `src/` imports `node:crypto`
- **THEN** the lint step fails with the restricted-import message

#### Scenario: Package path that ends in a built-in name
- **WHEN** a file under `src/` imports `@noble/hashes/crypto`
- **THEN** no restricted-import diagnostic is reported

#### Scenario: node import in a script
- **WHEN** a file under `scripts/` imports a `node:` module
- **THEN** no restricted-import diagnostic is reported

### Requirement: Disable directives carry a reason
A pull request SHALL fail when a disable directive switches off a rule without the form that the directive guard accepts.

#### Scenario: Directive without reason
- **WHEN** a file adds an `eslint-disable` comment, or an `oxlint-disable` of an `@inflexa-ai/` rule with no entry in the lint configuration
- **THEN** the static check job fails and names the file and line

### Requirement: Copied code gate
A pull request SHALL fail when the code of the package holds a duplicated block at or above the configured size.

#### Scenario: Duplicated block
- **WHEN** a pull request copies a block of 50 tokens and 5 lines or more across two files
- **THEN** the static check job fails and names both locations

### Requirement: Type gate
A pull request SHALL fail on any TypeScript diagnostic or typed-rule diagnostic over the source, the tests, and the config files, under the strict flags (with `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`).

#### Scenario: Type error
- **WHEN** a pull request assigns a string to a number in `src/`
- **THEN** the static check job fails with the TypeScript error

### Requirement: Unit test gate
A pull request SHALL fail when a unit test fails under Bun.

#### Scenario: Failing test
- **WHEN** a test under `src/` fails
- **THEN** the test job fails

### Requirement: Coverage gate
A pull request SHALL fail when line or function coverage of the non-test modules of `src/` is below 100%. A module that no test loads SHALL count as uncovered.

#### Scenario: Uncovered function
- **WHEN** a pull request adds an exported function that no test calls
- **THEN** the test job fails on the coverage threshold

#### Scenario: Module no test imports
- **WHEN** a pull request adds a module under `src/` with a function that neither the barrel nor a test imports
- **THEN** the test job fails on the coverage threshold

### Requirement: Focused and skipped tests
A pull request SHALL fail when a `*.test.ts` file focuses, skips, or conditions a test through a direct call `test.<modifier>(...)`, `it.<modifier>(...)`, or `describe.<modifier>(...)` with `only`, `skip`, `skipIf`, `if`, `todo`, `todoIf`, or `failing`. The lint does not see a chained form such as `test.skip.each(...)`; review reads the tests.

#### Scenario: Skipped test
- **WHEN** a test file calls `test.skip`
- **THEN** the static check job fails at the lint step

### Requirement: Mutation gate
A pull request that changes the source, the tests, or the mutation setup SHALL fail when the mutation score of `src/` is below the break threshold. A pull request that changes none of them SHALL report the mutation check as passed without a run.

#### Scenario: Surviving mutant
- **WHEN** a pull request adds a function whose tests let a mutant survive
- **THEN** the mutation job fails and prints the surviving mutant

#### Scenario: No mutable code
- **WHEN** `src/` has no mutable code
- **THEN** the mutation job passes

#### Scenario: Unrelated change
- **WHEN** a pull request changes only documentation
- **THEN** the mutation job is skipped and its check reports success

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

### Requirement: The built package has no Node built-in specifier
A pull request SHALL fail when any JavaScript file of `dist/` holds a `node:` specifier.

#### Scenario: node specifier in dist
- **WHEN** a built file contains `"node:` or `'node:`
- **THEN** the distribution job fails and names the file

### Requirement: The built package loads in Chromium
A pull request SHALL fail when the built entry does not load as an ES module in headless Chromium, exports a different set of names than the source barrel, or fails a reference vector with WebCrypto or with `@noble/curves`. The page SHALL resolve only the runtime dependencies of `package.json`.

#### Scenario: Browser load failure
- **WHEN** the built entry imports a module that a browser cannot resolve
- **THEN** the distribution job fails at the browser step with the page error

#### Scenario: Failed vector in Chromium
- **WHEN** the built package gives a different result than a reference vector in the page
- **THEN** the distribution job fails and names the vector

### Requirement: Workflow hygiene gate
A pull request SHALL fail when a workflow breaks actionlint or a zizmor audit, and each `uses:` reference SHALL be pinned to a full commit SHA.

#### Scenario: Unpinned action
- **WHEN** a workflow uses an action by tag
- **THEN** the workflow check job fails on the unpinned reference

### Requirement: Dependency review gate
A pull request SHALL fail when it adds a dependency version with a known vulnerability to `package.json`. The dependency graph of GitHub does not read `bun.lock`, thus the review sees the direct dependencies only, not a transitive update.

#### Scenario: Vulnerable dependency
- **WHEN** a pull request adds a dependency with a published advisory
- **THEN** the dependency review job fails and names the advisory

### Requirement: Developer Certificate of Origin
A pull request SHALL fail when a commit has no `Signed-off-by` trailer that matches its author or its committer, except a commit of Dependabot and a merge commit that carries no `Signed-off-by` trailer. No other bot account is exempt. A pull request SHALL fail when a commit, also one of Dependabot, carries a `Signed-off-by` trailer of a known AI agent. The linear-history rule of `main` keeps each merge commit off `main`.

#### Scenario: Unsigned commit
- **WHEN** a pull request holds a commit of a person, not a merge commit, without a sign-off
- **THEN** the DCO check fails

#### Scenario: Commit of Dependabot
- **WHEN** a pull request holds a commit of `dependabot[bot]` without a sign-off that matches its author or its committer, and without a sign-off of an AI agent
- **THEN** the DCO check passes

#### Scenario: Unsigned commit of another bot
- **WHEN** a pull request holds a commit of a bot account other than Dependabot, not a merge commit, without a sign-off
- **THEN** the DCO check fails

#### Scenario: Sign-off of an AI agent
- **WHEN** a pull request holds a commit with a `Signed-off-by` trailer of a known AI agent
- **THEN** the DCO check fails

#### Scenario: Merge commit with a sign-off
- **WHEN** a pull request holds a merge commit whose `Signed-off-by` trailer matches neither its author nor its committer
- **THEN** the DCO check fails

### Requirement: Go vectors
A pull request SHALL fail when the committed reference vectors differ from what the Go libraries at the pinned versions make, or when a Go library refuses a note or a proof file that the package writes.

#### Scenario: Changed vector
- **WHEN** a pull request changes a committed vector so that it differs from the Go output
- **THEN** the job of the Go vectors fails

#### Scenario: Refused output
- **WHEN** a change makes the package write a note that Go does not verify
- **THEN** the job of the Go vectors fails
