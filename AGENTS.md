# Mandatory Git workflow

Apply this workflow to every upcoming development phase without waiting for it to be restated.

## Before starting a phase

1. Verify that the working tree is clean.
2. Switch to `main` and synchronize it with the remote repository. Fetch and fast-forward to `origin/main`. Resolve any divergence with the owner before starting.
3. Create a descriptive feature, performance, refactoring, or release branch from the synchronized `main`.
4. Perform all phase-related development on that branch.

## During development

- Follow genuine Red–Green–Refactor TDD. Write and run a failing test before implementing the behavior, then run passing tests after the implementation and after refactoring.
- Make small, meaningful commits with descriptive messages.
- Include the assessment's AI co-authorship trailer in every AI-assisted commit. Preserve two blank lines before the trailer by using verbatim commit-message cleanup. For Codex, use `Co-authored-by: Codex <AI@users.noreply.github.com>`.
- Never commit secrets.
- Never fabricate or rewrite development history.

## Before completing a phase

1. Run all unit, integration, and regression tests.
2. Execute benchmarks and compare the results with previous comparable phases.
3. Update documentation and performance reports.
4. Push the phase branch to GitHub.
5. Open a pull request with the implementation summary, architectural decisions, test results, benchmark comparisons, and known limitations.
6. Wait for the owner's review and explicit approval before merging.
7. Merge without squashing so the TDD commit history remains visible.
8. Create an annotated version tag on the merged `main` commit.
9. Push the tag to GitHub.
10. Verify that the remote `main` contains the merged work and that the remote tag points to the intended commit.

Never start the next phase until the current phase is completed and merged.
