# Design

## Context

`@stryker-mutator/core` 10.1.1 asks for `minimatch ~10.2.4` and `typed-rest-client ~2.3.0`, which pins `qs` 6.15.1. Stryker 10.2.0 keeps both ranges and is younger than the 14 days of `minimumReleaseAge`.

## Decisions

- **Override `minimatch` and `qs`, not `typed-rest-client`.** The two overrides name exactly the packages with a finding. Stryker calls `Minimatch#match`, `Minimatch#hasMagic`, `Minimatch#negate`, and `minimatch()`, and version 11 keeps them. `typed-rest-client` calls `qs.stringify` only, and Stryker loads it only for the dashboard reporter and `stryker init`, which this repository does not use.
- **The newest version of each that is 14 days old.** `package.json` pins exact versions, thus the overrides do too.
- **The reason of the overrides is in `CONTRIBUTING.md`**, because JSON has no comments. It says when each override can go away.
- **`bots.policy = "none"` with `bots.allow = ["dependabot[bot]"]`.** The default policy `well-known` also exempts GitHub Actions, Renovate, Snyk, and the release bots, which the specification does not exempt. `"allowlist"` is deprecated and becomes an error in 4.1.
- **The `[ai]` defaults stay.** `ai.signed-off-by` is `reject`. `ai.co-authored-by` and `ai.trace-detection` are `ignore`. A stricter value is a policy decision.

## Risks

- `minimatch` 11 is a major version in the tool of the mutation gate. A change of the matching could drop files from the mutation test and still give 100. → The run must find the same 12 files and 1280 mutants as before.
- Dependabot does not update an override. → A new advisory appears in the Scorecard alert.
