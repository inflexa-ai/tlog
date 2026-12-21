# Security policy

## Supported versions

Security fixes go into the latest release of `@inflexa-ai/tlog`. We do not backport a fix to an earlier release.

## Report a vulnerability

Do not report a vulnerability in a public issue or pull request. A public report before the fix puts the users at risk.

Use one of these channels:

- **GitHub private vulnerability reporting.** Open the **Security** tab of this repository, then select **Report a vulnerability**. This is the preferred channel.
- **Email.** Send the report to **security@inflexa.ai**. To encrypt the report, ask for our PGP key first.

Give this information in the report:

- the version of the package and the runtime
- a description of the issue and its security impact
- the steps to reproduce the issue, and a minimal proof of concept if possible
- the logs or the output, with the secrets and the private data removed

## What to expect

- We acknowledge the report in 3 business days.
- We fix the issue on a schedule that agrees with its severity. We agree on the disclosure date with you.
- If you agree, we credit you in the advisory and in the release notes.

## Scope

The package verifies and writes transparency-log data: Merkle tree hashes and proofs (RFC 6962), signed notes, checkpoints, tiles, and proof files (C2SP). These issues are in scope:

- A verification that accepts a proof, a checkpoint, a note, or a signature that the specification refuses.
- A parser that accepts an input that is not canonical, or that gives two different results for one input.
- A result that differs from the reference implementations for a valid input.
- An issue that affects the integrity of the published npm package.
- A vulnerability of a dependency, with a demonstrated path through this package.

These issues are out of scope:

- An issue that needs a host or a runtime that is already compromised.
- A vulnerability in a runtime, in WebCrypto, or in a dependency with no path through this package. Report it to that project.

## Safe harbor

We support security research in good faith. We will not start or support legal action against a researcher who obeys these conditions:

- The researcher does tests only on their **own** installations and data.
- The researcher does not break the privacy of a person, destroy data, or make the software worse for other users.
- The researcher does not access, change, or copy data that is not theirs.
- The researcher gives us a reasonable time to fix the issue before public disclosure.

## Disclosure

We publish each confirmed vulnerability as a GitHub Security Advisory when the fix is available.
