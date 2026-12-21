# Proposal

## Why

`inflexa-ai/tlog` is empty: no tooling, no CI, no license. It will hold a public package with cryptographic code (#1), so every quality gate and the release path must exist and be proven before the first line of product code lands (issue #2).

## What Changes

- Root files and layout: `LICENSE` (Apache-2.0), `NOTICE`, `README.md`, `CODE_OF_CONDUCT.md`, `CONTRIBUTING.md`, `SECURITY.md`, `.gitattributes`, `.editorconfig`, `.gitignore`, `CLAUDE.md` with `AGENTS.md` as a symlink, `.github/CODEOWNERS`, issue templates (blank issues off), the pull request template, and OpenSpec (`openspec/`, with the commands for Claude Code in `.claude/` and for Pi in `.pi/`).
- `package.json` for `@inflexa-ai/tlog`: ESM, `exports` with `types`/`default`, `files: [dist, NOTICE]`, `sideEffects: false`, public `publishConfig`, `engines.node >=24`. `src/index.ts` exports nothing.
- Runtime pins: `.bun-version` (Bun 1.4.2) with `bun.lock`, `.node-version`.
- TypeScript 7 (`@typescript/native`) for checks and the build, TypeScript 6 for editors; strict `tsconfig.json` and a `tsconfig.build.json` without tests.
- Static gates: oxfmt (prov-kernel style), oxlint with `@inflexa-ai/oxlint-plugin` (`denyWarnings`, `node:` imports refused in `src/`), `inflexa-typecheck`, `directive-guard`, jscpd.
- Test gates: `bun test` with a 100% line and function coverage gate over every module of `src/`, `fast-check`, StrykerJS mutation testing with a `break` threshold, a Node smoke test of `dist/`, a scan of `dist/` for `node:` specifiers, and a Chromium test of `dist/` through Playwright.
- CI (pull requests): the gates above, actionlint, zizmor, dependency review, DCO, OpenSSF Scorecard, SHA-pinned actions, read-only default permissions, concurrency groups, Dependabot for `github-actions` and `bun`.
- Release: a version change merged to `main` re-runs the gates, publishes to npm with OIDC trusted publishing and provenance, and tags `v<version>`. Nothing is published by this change.
- The pull request body carries the `gh api` commands for the repository settings and rulesets, for an owner to run.

## Capabilities

### New Capabilities
- `quality-gates`: the checks that refuse a change to the package (format, lint, types, tests, coverage, mutation, distribution shape, workflow hygiene, contribution provenance).
- `package-release`: how a version of `@inflexa-ai/tlog` reaches npm and becomes a tag.

### Modified Capabilities

## Impact

- New repository content only; no product code (`src/index.ts` is empty).
- Dev dependencies: `@inflexa-ai/oxlint-plugin`, `@inflexa-ai/typecheck`, `oxlint`, `oxlint-tsgolint`, `@typescript/native`, `typescript` (6), `oxfmt`, `jscpd`, `@stryker-mutator/core`, `fast-check`, `playwright`, `@types/bun`.
- GitHub: new workflows; settings and rulesets need an owner (the pull request gives the commands; no agent can change them).
- npm: the trusted publisher must be configured on npmjs.com after the first (manual) publish that follows #1.
