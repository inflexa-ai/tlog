# Design

## Context

See proposal.md for the why. The repository holds one empty commit. Two Inflexa repositories are the models, and they disagree; the brief settles it: `prov-kernel` (in `inflexa-ai/inflexa`) for the code tools (Bun, oxfmt style, smoke test), `inflexa-ai/lint` for the GitHub settings, the root files, the strict tsconfig flags, jscpd, DCO, Scorecard, and the release pattern. Conventional Commits as in the CONTRIBUTING.md of `inflexa-ai/inflexa`.

Probed facts that shape the design (Bun 1.4.2, Node 24.24.0, on this machine):

- `bun test` reports coverage only for files that a test loads. A module that nothing imports is absent from the report, so the 100% threshold passes with it.
- `coverage = true` in `bunfig.toml` applies the threshold to every `bun test`, including the runs that Stryker makes on mutated code, which then fail the dry run. Thus `bunfig.toml` holds the threshold and the `test` script passes `--coverage`.
- StrykerJS 10 with the `command` test runner (`bun test`) works: a seeded weak test gives `Final mutation score 0.00 under breaking threshold 100` and exit 1; an empty `src/` gives score `NaN` and exit 0.
- The plugin applies `restrictedImports` to every file (`**/*.{ts,tsx,js,mjs}`); an override replaces the options of a rule.
- `@typescript/native` (TypeScript 7.0.2) installs the `tsc` binary; `@typescript/typescript6` installs `tsc6`, so the two live side by side.
- lint has Dependabot alerts off (`GET /vulnerability-alerts` is 404) although the brief asks for them on.

## Goals / Non-Goals

**Goals:**
- Each gate of the issue exists, is a required check, and is shown to fail on a seeded defect in the pull request.
- The empty package passes every gate, so #1 starts from green.

**Non-Goals:**
- Running the unit tests of #1 inside Node and Chromium. This change proves the built package loads there; #1 extends the two runner scripts with its vectors.
- Changing a GitHub setting or ruleset. The pull request body carries the commands.

## Decisions

1. **OpenSpec in the repository** (`openspec init --tools claude,pi`). lint keeps `openspec/` with the Pi prompts. The Bell Labs flow runs the `/opsx:` commands in Claude Code and in Pi, thus both copies of the generated commands are committed.

2. **Tests in `src/test/`**. `@inflexa-ai/test-placement` wants each test in the `test/` folder beside its subject.

3. **The coverage gate covers every module.** `src/test/modules.test.ts` imports each non-test `.ts`, `.mts`, and `.cts` file of `src/` (found with `Bun.Glob`), so no module escapes the report: a module with an uncalled function or an unrun line falls below 100%. A module of top-level statements only is fully run by the import; finding dead modules is a different gate, out of scope. Alternative: a dead-file tool (knip). Rejected: a new tool beyond the scope list, and the import is a few lines.

4. **The public surface is pinned by a test.** `src/test/index.test.ts` asserts the exact list of names that `src/index.ts` exports (now `[]`). #1 edits the list with the barrel.

5. **Mutation testing: StrykerJS with the `command` runner, `break: 100`.** The official runners do not cover `bun:test`; the one community Bun runner has a single maintainer, a supply-chain cost for little gain at this size. The `command` runner runs the full suite per mutant, without per-test coverage. `break: 100`: the package is cryptographic code with a 100% coverage gate; a survivor is either a missing test or an equivalent mutant, and an equivalent mutant gets a `// Stryker disable next-line <mutator>: <reason>` comment that review sees. Alternative `break: 80-90`: lets real gaps pass in silence. Trigger: the job runs on a pull request that changes `src/`, `stryker.config.json`, `package.json`, `bun.lock`, `bunfig.toml`, `.bun-version`, `.node-version`, `tsconfig*.json`, or `.github/workflows/ci.yml`, and skips through `if` (never `paths`), so the required check reports success when skipped (the lint pattern). Run time now is about 1 s; #1 measures it and can switch on `incremental`.

6. **Node smoke resolves the package by name.** `scripts/smoke.mjs` imports `@inflexa-ai/tlog` (self-reference through `exports`, default conditions, thus `dist/index.js`) and `src/index.ts` (Node 24 type stripping), and compares the export names. It then scans every `.js`, `.mjs`, and `.cjs` file of `dist/` for a `"node:` or `'node:` string. `erasableSyntaxOnly` in tsconfig keeps `src/` loadable by type stripping. Alternative: import `dist/index.js` by path — misses a broken `exports` map.

7. **Chromium test without a server.** `scripts/browser.mjs` launches Playwright Chromium headless, answers each request to `http://tlog.test/` from `dist/` through `page.route`, imports `/index.js` in the page, and compares the export names with `src/index.ts`. A `file://` module import is blocked by CORS, and a server adds a port. The page error or a failed request fails the run.

8. **Two tsconfigs.** `tsconfig.json`: the strict flags of `lint/oxlint/tsconfig.base.json` plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `erasableSyntaxOnly`; `lib: [ES2023, DOM]`; `types: [bun]`; `noEmit`; it includes `src` and the root config files. `tsconfig.build.json`: emits `dist/` from `src/` without `src/**/test/**`, with `types: []`. A Node or Bun global (`Buffer`, `process`, `Bun`) or a `node:` import in shipped code fails the build: a second guard behind the lint rule.

9. **No `source` export condition.** The brief names `source` as in lint, where a workspace package resolves another one to its source. Nothing in this single package reads it (the tests import `../index.ts`, Node and Bun do not set the condition), and the tarball holds no `src/`, so a published `source` would point at a missing file. Thus `exports["."]` has `types` and `default` only, and no publish path must strip a field.

10. **One gate definition, used twice.** `.github/workflows/ci.yml` runs on `pull_request` and on `workflow_call`. The release workflow calls it on the `main` commit before it publishes, so the release cannot pass a gate that pull requests enforce, and the gates have one owner. Jobs: `static` (format, lint, typecheck; lint and typecheck run after a failed format check, once the install succeeded, so one run reports each static defect), `test`, `dist` (build, Node smoke, Chromium), `mutation`, `workflows` (actionlint, zizmor), `dependency-review` (pull requests only). DCO and Scorecard are separate workflows as in lint.

11. **The release stays closed until #1.** `package.json` has `"private": true`. The `version` job publishes nothing while it is set, and `npm publish` refuses a private package. #1 removes it with the first real version. Thus the merge of this change, which sets an unpublished `0.0.0`, publishes nothing.

12. **Release on the model of lint.** `release.yml`: `version` (reads the version and asks the registry; read-only) → `ci` (the reusable gates, when unpublished) → `publish` (environment `npm`, `contents: write` and `id-token: write`; builds, runs `npm publish --provenance --ignore-scripts`, and makes `refs/tags/v<version>` on the run commit through `gh api`). A version that npm has is skipped. The `version` job asks the registry over HTTP: 200 is published, 404 unpublished, any other answer stops the run. The version must be `X.Y.Z`: a prerelease needs an npm dist-tag that this workflow does not set. A branch controls its own copy of the workflow, so the `if: github.ref == 'refs/heads/main'` guards are not the boundary of the publish: the environment `npm` is, with a deployment-branch policy of `main` only, and the npm trusted publisher names the environment. A person with write access can make a `v*` tag, as in lint. If the tag step fails after the publish, an owner makes the tag by hand. Trusted publishing needs the package to exist on npm, so the first publish after #1 is manual; then an owner binds the trusted publisher to `release.yml` and the environment `npm`, and sets the package to refuse tokens.

13. **Workflow hygiene tools.** actionlint and zizmor run from their official container images, pinned by digest (`docker://…@sha256:`), so no download script and no unpinned binary. `.github/zizmor.yml` sets the `unpinned-uses` policy to `hash-pin` for every action, which makes the SHA pin a gate.

14. **Versions.** Each new dev dependency is pinned exact, at a version at least 14 days old on 2026-12-21, except `@inflexa-ai/oxlint-plugin` and `@inflexa-ai/typecheck` 0.10.3 (first-party, 12 days old; the brief asks for the newest), which `minimumReleaseAgeExcludes` names. `oxlint` 1.85.0 and `oxlint-tsgolint` 7.0.2003 match lint main (the plugin's JS rules are not under semver). Dependabot (`github-actions`, `bun`, weekly, one minor-and-patch group) waits 14 days through `cooldown`, and `bunfig.toml` sets `install.minimumReleaseAge` to the same 14 days for a manual add.

15. **Node pin** `.node-version` = 24.24.0 (the `engines` floor, and the line whose npm does trusted publishing). The smoke tests the oldest supported runtime.

16. **Format scope** as prov-kernel: oxfmt (printWidth 160, tabWidth 4) over code only — `src/`, `scripts/`, and the root `*.config.ts`. Markdown, YAML, and JSON keep their hand layout.

## Responsibility map

Each row is one rule that the change keeps.

| # | Rule | Enforced at | Test (seeded defect) | Findings |
| --- | --- | --- | --- | --- |
| G1 | A formatter diff fails the PR | `package.json` `format:check`; `ci.yml` job `static` | seeded unformatted file | |
| G2 | A lint error or warning fails the PR; `src/` writes nothing to the console; a direct `test`/`it`/`describe` call with a focus or skip modifier fails (chained forms are left to review); the scripts get the js/recommended rules | `oxlint.config.ts` `denyWarnings`, `no-console` on `src/**`, the test-file syntax ban, the `scripts/**/*.mjs` block; `ci.yml` `static` | seeded lint error; seeded warning | KR-F6, KR-F11 |
| G3 | A Node built-in import in `src/` (with or without `node:`) fails the PR; scripts and tool configs are exempt | `oxlint.config.ts` `no-restricted-imports` on `src/**` (`paths` of `builtinModules` and `bun`, pattern `node:*`); `tsconfig.build.json` `types: []` | seeded `node:` import | KR-F22, R2-K5, R2-K6, R3-K1 |
| G4 | A disable directive without its accepted form fails | `package.json` `lint` (`directive-guard`) | seeded directive | |
| G5 | A copied block ≥ 50 tokens fails | `.jscpd.json`; `package.json` `lint` | seeded copied block | |
| G6 | A type error fails (src, tests, configs) | `tsconfig.json`; `package.json` `typecheck`; `ci.yml` `static` | seeded type error | |
| G7 | A failing unit test fails | `ci.yml` `test` | the coverage seed fails here too | |
| G8 | Line or function coverage < 100% fails; each module of `src/` enters the report | `bunfig.toml` threshold; `package.json` `test --coverage`; `src/test/modules.test.ts` | seeded uncovered function | CX6, KR-F10, KR-F13 |
| G9 | Mutation score < 100 fails when the trigger paths change; skip reports success | `stryker.config.json` `break`; `ci.yml` `changes` + `mutation` | seeded surviving mutant | CX5, KR-F12 |
| G10 | `dist/` loads in Node through `exports`, same names as `src/` | `scripts/smoke.mjs`; `ci.yml` `dist` | review | |
| G11 | No `node:` string in a `.js`, `.mjs`, or `.cjs` file of `dist/` | `scripts/smoke.mjs` | seeded `node:` string | CX12 |
| G12 | `dist/` loads in Chromium, same names as `src/` | `scripts/browser.mjs`; `ci.yml` `dist` | seeded bare import | |
| G13 | Workflows pass actionlint and zizmor; every `uses:` is SHA-pinned | `ci.yml` `workflows`; `.github/zizmor.yml`; `.github/actionlint.yaml` (one ignore: the `queue` key) | seeded unpinned action | |
| G14 | A vulnerable new dependency of `package.json` fails; a transitive update in `bun.lock` is not seen (the dependency graph does not read `bun.lock`) | `ci.yml` `dependency-review`, `fail-on-scopes` with `development` | seeded vulnerable dev dependency | |
| G15 | An unsigned commit fails; a merge commit is exempt (the action skips it, and linear history keeps it off `main`) | `dco.yml`; ruleset 30131765 `required_linear_history` | — (the commit gate of the lane refuses an unsigned commit) | CX4 |
| G16 | Top-level `permissions: contents: read` in every workflow; only release jobs write, and Scorecard, whose `publish_results` (in the scope list) needs `id-token: write` and `security-events: write` | each workflow; zizmor `excessive-permissions` | review | |
| R1 | Publish only from `main`, also when a branch edits the workflow; only a non-private unpublished `X.Y.Z` version (a failed registry lookup stops), only after every gate of `ci.yml` passes | environment `npm` (deployment branch `main` only; npm trusts only it); `release.yml` `if` + `version` + `needs: ci`; `package.json` `private` | local run of the `version` step: private, unpublished, published, registry 401 (no publish in this change) | |
| R2 | Publish via OIDC with provenance; after the first publish, no token can publish | `release.yml` `publish`; npm package setting "Require two-factor authentication and disallow tokens" (owner, after the first publish) | review | TH-S7 |
| R3 | The tarball holds `dist/`, `LICENSE`, `README.md`, `NOTICE`, and `package.json`, and the manifest has no export that points outside it | `package.json` `files`, `exports` | `npm pack --dry-run` | KR-F3, KR-F5 |
| R4 | Tag `v<version>` on the run commit after the publish, in the same job | `release.yml` `publish` | review | |

### Access

| Caller | Action | Owner of the data | Answer |
| --- | --- | --- | --- |
| A fork pull request | run `ci.yml` | the repository | yes, read-only token, no secrets, no OIDC |
| `release.yml` on `main` | `npm publish` | npm package `@inflexa-ai/tlog` | yes, only through the trusted-publisher binding of this file |
| `release.yml` on another ref, also a branch copy without the guards | publish | — | no: the environment `npm` admits only `main`, and npm trusts only that environment |
| A pull request | change `ci.yml` and so a gate | the repository | the gates run from the pull request's own copy; the required maintainer approval (ruleset 30131765) is the guard, as in lint |
| A writer, or a workflow with `contents: write` | create `refs/tags/v*` | the repository | yes, as in lint; the tag ruleset forbids update and delete afterwards, and a wrong tag makes the tag step of the release fail |
| An agent | change settings or rulesets | the repository | no; the PR lists the `gh api` commands |

### Concurrency

| Pair | Result |
| --- | --- |
| Two pushes to one pull request | `ci` group per pull request with `cancel-in-progress: true`; the older run is cancelled |
| Two or more version merges to `main` | `release` group, `cancel-in-progress: false`, `queue: max`; each run waits in order (up to 100), then its `version` job sees npm and skips a published version |
| `ci.yml` called from `release.yml` | its group is keyed `ci-<ref>`, distinct from the caller's `release` group, so the call cannot wait on itself |

### Questions for the user

- Q1: `break: 100` for mutation testing (decision 5). Preliminary yes (Linus, 2026-12-21); the user confirms on a card.
- Q2: Dependabot `cooldown` and Bun `minimumReleaseAge` of 14 days (decision 14). Preliminary yes; the user confirms on a card.
- Q3: Dependabot alerts on although lint has them off. Preliminary yes; the user confirms on a card.

## Risks / Trade-offs

- [The `command` runner runs the full suite per mutant] → slow if #1's suite is slow; #1 measures and can scope the trigger further or enable `incremental` with a cached report.
- [Chromium download in CI is not pinned by hash] → Playwright pins the browser build per Playwright version; the npm package is exact-pinned and lockfile-verified.
- [Container image pins for actionlint and zizmor are not updated by Dependabot's `github-actions` ecosystem if it skips `docker://`] → the digest stays valid; a person bumps it.
- [First publish is manual] → documented in the release workflow and the pull request; the owner configures trusted publishing right after it.

## Migration Plan

The `main` ruleset exists (id 30131765: lint main without the status checks, no bypass), and the team `maintainers` has write access. Before the merge, an owner runs the `gh api` commands of the pull request body: the merge, security and Actions settings, a `PUT` of ruleset 30131765 that adds `required_status_checks` (the job names of `ci.yml` and `dco.yml`, strict), a new tag ruleset for `v*`, and the environment `npm` with a deployment-branch policy of `main`. After the first publish (after #1), the owner binds the npm trusted publisher to `release.yml` and the environment `npm`, and sets the package to require 2FA and disallow tokens. CodeQL default setup follows the merge, because the API refuses it while `main` has no code of a supported language. Rollback: revert the merge; nothing is published.
