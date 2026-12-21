# package-release Specification

## Purpose

How a version of `@inflexa-ai/tlog` reaches the npm registry and becomes an immutable `v<version>` tag, with provenance and without a long-lived credential.

## Requirements

### Requirement: Release on a version change of main
When `package.json` on `main` is not private and its `version` (`X.Y.Z`) is not on npm, the release SHALL run every gate of the pull request workflow on that commit, then publish that version. Dependency review and DCO judge a pull request, not a commit, and stay pull-request gates.

#### Scenario: New version merged
- **WHEN** a commit that sets an unpublished version lands on `main`
- **THEN** the gates run on that commit, and after they pass the version is published to npm

#### Scenario: Gate fails
- **WHEN** a gate fails on that commit
- **THEN** nothing is published and no tag is made

#### Scenario: Private package
- **WHEN** `package.json` on `main` has `"private": true`
- **THEN** no gate runs for the release and nothing is published

#### Scenario: Version already published
- **WHEN** the version on `main` is already on npm
- **THEN** no gate runs for the release and nothing is published

#### Scenario: Registry lookup fails
- **WHEN** the registry answers neither 200 nor 404 for the version
- **THEN** the run stops, and nothing is published or tagged

#### Scenario: Prerelease version
- **WHEN** the version has a prerelease part, for example `1.0.0-rc.1`
- **THEN** the run stops before the gates

### Requirement: Publish only from main
Only a job that runs on `refs/heads/main` SHALL be able to publish, also when a branch changes its own copy of the release workflow. The publish job runs in the environment `npm`, whose deployment-branch policy admits only `main`, and npm trusts only that environment. A person with write access can make a `v*` tag, as in `inflexa-ai/lint`.

#### Scenario: Manual run on a branch
- **WHEN** a person starts the release workflow on a branch other than `main`
- **THEN** no job publishes

#### Scenario: Branch that edits the release workflow
- **WHEN** a branch removes the `main` guard of its copy of the release workflow and runs it
- **THEN** GitHub refuses the environment `npm` to the job, so the job gets no OIDC token that npm accepts

### Requirement: Tokenless publish with provenance
The publish SHALL authenticate through npm trusted publishing (OIDC) and SHALL attach a provenance attestation. No npm token SHALL publish the package after the first publish.

#### Scenario: Publish credentials
- **WHEN** the publish step runs
- **THEN** it uses the OIDC token of the job, and the published version shows provenance on npm

### Requirement: Tarball contents
The tarball SHALL hold `dist/`, `LICENSE`, `README.md`, `NOTICE`, and `package.json`, and no export SHALL point at a file outside it.

#### Scenario: Pack
- **WHEN** a person runs `npm pack --dry-run` after the build
- **THEN** the list holds `NOTICE` and the `dist/` files, and no `src/` file

### Requirement: Release tag
After a successful publish, the same job SHALL make the lightweight tag `v<version>` on the commit of the run.

#### Scenario: Tag after publish
- **WHEN** the publish succeeds
- **THEN** `v<version>` points at the commit of the run
