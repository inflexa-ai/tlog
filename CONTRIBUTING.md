# Contribute to tlog

This repository holds `@inflexa-ai/tlog`, the transparency-log formats of Inflexa. This guide tells you how to contribute and what to expect.

The [Code of Conduct](./CODE_OF_CONDUCT.md) applies to each person who takes part. The [governance of Inflexa](https://github.com/inflexa-ai/inflexa/blob/main/GOVERNANCE.md) also applies to this repository.

## Before you start

- Search the [issues](../../issues) before you open a new one.
- Before you write a large change, open an issue. Then we can agree on the approach before you write the code.

## Set up

Install the Bun version that `.bun-version` names and the Node version that `.node-version` names. The Go vectors also need Go. Then install the dependencies:

```sh
bun install --frozen-lockfile
```

## Make a change

- Fork the repository and make a branch from `main` in your fork. Then open the pull request from that branch.
- Keep each pull request to one logical change.
- Add a test for each change of behavior. Put a test in the `test/` folder beside the code that it tests.
- Write each commit message in the [Conventional Commits](https://www.conventionalcommits.org/) form, for example `fix(note): refuse a duplicate signature line`.
- Before you push, run the checks. CI runs the same checks, and each one must pass:

```sh
bun run format:check   # oxfmt
bun run lint           # oxlint, directive-guard, jscpd
bun run typecheck      # inflexa-typecheck
bun run test           # bun test, with 100% line and function coverage
bun run build          # dist/
bun run smoke          # dist/ in Node
bun run browser        # dist/ in Chromium (run `bunx playwright install chromium` one time)
bun run interop        # the Go vectors (needs the Go version of `interop/go.mod`)
bun run mutation       # StrykerJS
```

The mutation test fails when a mutant survives. Add a test that kills the mutant. If the mutant is equivalent to the original code, put `// Stryker disable next-line <mutator>: <reason>` on the line before it, and give the reason.

## Dependency overrides

The `overrides` of `package.json` hold `minimatch` and `qs` at versions without a known vulnerability. `@stryker-mutator/core` still asks for older versions. In each pull request that updates `@stryker-mutator/core`, remove an override when the install gets a fixed version without the override:

- `minimatch`: 11.0.8 or later.
- `qs`: 6.16.1 or later, through `typed-rest-client`.

## Developer Certificate of Origin

This repository uses the [Developer Certificate of Origin](https://developercertificate.org/) (DCO) version 1.1. The DCO is a statement that you have the right to submit your contribution under the license of the repository. To agree to it, sign off each commit:

```bash
git commit -s
```

The `-s` flag adds a `Signed-off-by: Your Name <your@email>` line to the commit message. CI does a check of each commit for this line. CI also refuses a commit with a `Signed-off-by` line of an AI agent. If you forget the sign-off, run `git commit --amend -s`, or rebase to sign off more than one commit.

Your contributions use the license of the repository, [LICENSE](./LICENSE). Use a name and an email address that you agree to show in the public history.

## Release

A maintainer changes the `version` in `package.json` in a pull request. When the pull request merges, `.github/workflows/release.yml` runs each check again, publishes the version to npm with provenance, and makes the tag `v<version>`.

## Security issues

Do not report a vulnerability in a public issue or pull request. Obey the private process in [SECURITY.md](./SECURITY.md).

## Trademarks

The license lets you use, fork, and change the code. The Inflexa name and logo are different. Refer to the [trademark policy of Inflexa](https://github.com/inflexa-ai/inflexa/blob/main/TRADEMARK.md).
