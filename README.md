# VPR Trainer

YY Team's resource-backed pupil test page. Planned repository boundaries:
data/ (TSV+ resources), dotnet/launchers/, dotnet/nugets/, dotnet/shared/ and
dotnet/tests/; separate VprTrainer.Deployment owns kubernetes/dev/ and prod/.

## First frontend module

node/ is a pnpm workspace: shells/main, npms/word-selection, shared/* and tests/*.
Use Node26.13.1 and pnpm12.23.0. From node/: install with
`pnpm install --frozen-lockfile`, then `pnpm typecheck`, `pnpm test`, `pnpm build`
and `pnpm test:e2e` (with the matching Playwright Chromium available).
`pnpm dev` starts a loopback-only development fixture.

The fixture is deliberately synthetic, not the photographed VPR test. It currently
qualifies only word selection/dragging and transient pupil work. No backend API,
complete-test loading, other editors, persistence, grading or deployment exists.
Refreshing discards work. Both repositories now belong to aiaea-com and are
eligible for the existing Aiaea ARC pool; no workflow or deployment is configured
by these source packages. The four other personal private-repository ARC sets
remain separate.
