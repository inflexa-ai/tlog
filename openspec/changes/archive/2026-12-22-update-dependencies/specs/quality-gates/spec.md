## MODIFIED Requirements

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
