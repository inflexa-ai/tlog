# Proposal

## Why

Dependabot opened #4 (`KineticCafe/actions-dco` 4.0.1) and #5 (`@types/bun`, `oxlint`, `oxlint-tsgolint`), and the Scorecard alert 2 lists seven known vulnerabilities in the lockfiles. None is in a runtime dependency, and a new version fixes each one. Nothing updates the Go module in `interop/`.

The key of the bot policy in `dco.yml` is `[bot]`, but the action reads `[bots]`. Thus the allowlist never applied: the action exempts every bot account from the sign-off, while the specification exempts Dependabot only.

## What Changes

- The versions of #5, and `golang.org/x/crypto` 0.60.0 in `interop/`.
- `overrides` for `minimatch` 11.0.11 and `qs` 6.17.1, because the newest `@stryker-mutator/core` resolves to versions with a finding.
- `KineticCafe/actions-dco` 4.0.1, with the correct key: no bot account is exempt except Dependabot. Version 4 also refuses a sign-off of a known AI agent, and checks a merge commit that carries a sign-off.
- A Dependabot entry for the Go module in `interop/`, its indirect modules included.

## Capabilities

### New Capabilities

### Modified Capabilities
- `quality-gates`: the DCO requirement names what version 4 of the action refuses.

## Impact

- Dev dependencies, workflows, and `CONTRIBUTING.md` only. The runtime dependencies and the public API do not change.
