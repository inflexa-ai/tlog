# Tasks

## 1. Root files and layout

- [x] 1.1 Add `LICENSE` (Apache-2.0 text of lint), `NOTICE`, `CODE_OF_CONDUCT.md`, `SECURITY.md`, `CONTRIBUTING.md` (Conventional Commits, DCO, the local checks), `README.md` (Scorecard badge), `.gitattributes`, `.editorconfig`, `.gitignore`; verify each file exists and `git ls-files --eol` shows `lf`
- [x] 1.2 Add `CLAUDE.md` and `AGENTS.md` as a symlink to it; verify `readlink AGENTS.md` prints `CLAUDE.md`
- [x] 1.3 Add `.github/CODEOWNERS`, `.github/ISSUE_TEMPLATE/{config.yml,bug_report.yml,feature_request.yml}` (blank issues off), `.github/PULL_REQUEST_TEMPLATE.md`; verify actionlint-free YAML parse

## 2. Package and toolchain

- [x] 2.1 Add `package.json`, `.bun-version`, `.node-version`, `bunfig.toml`, `bun.lock` with exact dev dependencies; verify `bun install --frozen-lockfile` succeeds
- [x] 2.2 Add `tsconfig.json`, `tsconfig.build.json`, empty `src/index.ts`; verify `bun run build` emits `dist/index.js` and `dist/index.d.ts` and no test file

## 3. Static gates

- [x] 3.1 Add `.oxfmtrc.jsonc` and the `format`/`format:check` scripts; verify `bun run format:check` passes and fails on a seeded unformatted file
- [x] 3.2 Add `oxlint.config.ts` (`denyWarnings`, `no-restricted-imports` for the Node built-ins in `src/**`), `typecheck.config.ts`, `.jscpd.json`, the `lint` and `typecheck` scripts; verify they pass, and fail on a seeded lint error, a seeded `node:` import in `src/`, a seeded type error, a directive without reason, and a copied block

## 4. Test gates

- [x] 4.1 Add `src/test/index.test.ts` (exact export list) and `src/test/modules.test.ts` (every module loads); verify `bun run test` passes at 100% and fails on a seeded orphan module and on a seeded uncovered function
- [x] 4.2 Add `stryker.config.json` and the `mutation` script; verify it passes on the empty source and fails on a seeded surviving mutant
- [x] 4.3 Add `scripts/smoke.mjs`; verify it passes on the build and fails on a seeded `node:` string in `dist/` and on a seeded export drift
- [x] 4.4 Add `scripts/browser.mjs`; verify it passes in Chromium and fails on a seeded unresolvable import in `dist/`
- [x] 4.5 Add `fast-check` as a dev dependency; verify it resolves (`bun pm ls`)

## 5. CI and release

- [x] 5.1 Add `.github/workflows/ci.yml` (jobs `static`, `test`, `dist`, `changes`, `mutation`, `workflows`, `dependency-review`), `.github/zizmor.yml`; verify actionlint and zizmor pass locally
- [x] 5.2 Add `.github/workflows/dco.yml` and `.github/workflows/scorecard.yml` from lint; verify actionlint and zizmor pass
- [x] 5.3 Add `.github/workflows/release.yml` (`version` → `ci` → `publish`, which also tags); verify actionlint and zizmor pass and each job is guarded to `main`
- [x] 5.4 Add `.github/dependabot.yml` (`github-actions`, `bun`, weekly, minor-and-patch group, cooldown); verify it against the SchemaStore schema `dependabot-2.0.json` with ajv-cli (valid; a misspelled cooldown key is refused)

## 6. Proof in CI

- [x] 6.1 Open the draft PR; verify every job is green on the clean head
- [x] 6.2 Push one seeded defect at a time (format, lint, type, `node:` import, coverage, surviving mutant), record each failed run URL, then remove the seed; verify the PR body lists each run
- [x] 6.3 Write the mutation runner, threshold, trigger, and measured run time with their reasons into the PR body
- [x] 6.4 Write the `gh api` commands into the PR body: settings, a PUT of ruleset 30131765 that adds the required checks of the green run (strict), and a new `v*` tag ruleset
