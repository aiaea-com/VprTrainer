# VPR Trainer

YY Team's resource-backed pupil test page. Both product repositories are hosted
under aiaea-com; GitHub custody does not change YY Team product ownership. They
reuse Aiaea's organization ARC pool. The four other personal private-repository
ARC registrations are separate and unchanged by this application.

Current implementation is an **original synthetic development test, not official
VPR content**. It has no login, grading, answer submission or saved pupil work.
All work is memory-only and disappears on refresh.

- `data/`: six TSV+ tables with Markdown/JSON sidecars, validated before readiness.
- `dotnet/`: .NET10 Minimal API, owned resource reader and EF InMemory corpus/tests.
- `node/`: pnpm React/MobX workspace, seven editor kinds and browser tests.
- Deployment belongs to the separate `aiaea-com/VprTrainer.Deployment` repository.

## Local development

Use .NETSDK10.0.401, Node26.13.1 and pnpm12.23.0. From `dotnet/`:

```bash
dotnet restore VprTrainer.slnx --locked-mode
dotnet test VprTrainer.slnx --no-restore
dotnet run --project launchers/VprTrainer.Api --no-launch-profile -- --urls http://127.0.0.1:5080
```

In another terminal, from `node/`:

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open http://127.0.0.1:5173/ (default test `demo`). Vite proxies `/api` and `/health`
to the API. `?test=<id>` selects a public test; unknown IDs do not fall back.
Development-only `?fixture=word-selection` retains the isolated first-module fixture.

```bash
pnpm test
pnpm build
pnpm --filter @vprtrainer/main-e2e exec playwright install chromium --only-shell
pnpm test:e2e
```

Browser tests start their own API/Vite servers and refuse an occupied port. No
browser/server state is persisted. Markdown disables raw HTML, active links and
remote images; only bounded inline PNG diagrams are allowed.

## Qualified payload and CI

After clean source publication and the locked build/tests, run
`bash tools/publish-payload.sh` from the repository root. It creates an isolated
API+resources+SPA payload under ignored `bin/payloads/`, with clean source SHA,
lock/corpus/file hashes, a deterministic archive and SHA256 sidecar. Serve it with
`dotnet VprTrainer.Api.dll` from its directory: the API then serves the SPA itself.
This is a framework-dependent .NET10 payload, not a self-contained image.

Trusted main/Plan0037 CI runs on the existing `aiaea` ARC pool in the pinned Aiaea
workspace container. It uses Aiaea Nexus dev dependency feeds, frozen/locked
restores, checksum-pinned Node, unit/API/browser checks and a GitHub qualification
artifact containing only the synthetic payload. Credentials are private temporary
files removed at job exit. Trusted Plan0037 pushes additionally publish an immutable
source-SHA-named archive to Nexus Temp, refuse occupied destinations, verify
readback and separately test anonymous runtime access. They never copy the CI
publisher credential into a workload. There is no PR trigger, Kubernetes secret,
image publication, Prod publication, chart activation or website deployment in
this workflow. Runtime init must still verify the selected archive SHA256.

`/health/live` is process liveness; `/health/ready` stays503 on any invalid corpus.
`GET /api/tests/{id}` returns one complete JSON item with no-store. API errors do
not become SPA HTML. Official sample rights/fidelity, hosting, ingress/TLS,
artifact promotion and public acceptance remain separate unfinished work.
