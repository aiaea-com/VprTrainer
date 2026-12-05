# VPR Trainer

YY Team's resource-backed pupil test page. Both product repositories are hosted
under aiaea-com; GitHub custody does not change YY Team product ownership. They
reuse Aiaea's organization ARC pool. The four other personal private-repository
ARC registrations are separate and unchanged by this application.

Publication content is the stakeholder-approved **eight authored passages**, not
official VPR papers: rainbow, fog, snow, wind, ice, rain, road and gas. Each has
eight practice questions using the existing seven editors. Approved15–16sentence
lengths and three paragraphs are preserved as-is; reference plans/answer keys
are not published. The original `demo` remains a source-only regression fixture
and is excluded from release resources. There is no login, grading, answer submission or saved pupil work.
All work is memory-only and disappears on refresh.

- `data/`: six TSV+ tables with Markdown/JSON sidecars, validated before readiness.
- `dotnet/`: .NET10 Minimal API, owned resource reader and EF InMemory corpus/tests.
- `node/`: pnpm React/MobX workspace, seven editor kinds and browser tests.
- Deployment belongs to the separate `aiaea-com/VprTrainer.Deployment` repository.

## Local development

### Product UI language

The entire application-owned user interface defaults to Russian: navigation,
controls, timer/status text, confirmation, reports, validation/error/empty messages
and accessibility labels. Internal code/API identifiers need not be translated.
This is a product requirement; it does not claim that the planned timed finish
page or final-assessment flow is already implemented.

### Planned assessment policy

The selected refactor adds full/fractional/zero validation credit, specific Russian
explanations for submaximum credit, and task threshold awards with explicit maxima.
The variant mark uses summed awarded task points divided by summed task maxima:
95%/80%/65%/50% give5/4/3/2, below50% gives1. Do not round into a higher band.
Expiry shows overdue and does not finish automatically; only an explicit finish
with actual remaining time strictly below60seconds skips confirmation. After finish,
answers are read-only. Use the same palette for task results and section answers:
full/no explanations green, full awarded credit with underlying deductions and
explanations light green, at least50%but below100%yellow, below50%including partial/
wrong/unanswered red. Explanation text is always red, irrespective of answer color.
These are target requirements, not capabilities of the earlier delivered baseline.

### Planned writing, surfaces and mobile layout

Keep writing roles independent of status backgrounds. Pupil textual answers,
including text inputs and selection options, use dark-blue italic. Teacher marks,
weights, deduction comments and full-credit validation `+` signs use dark-red italic.
Typeset content uses normal black/very dark gray. Default answer fields and unfinished
question buttons are white; context/workspace/toolbox areas lightest gray; header
and manipulation controls a darker light gray. Final task/answer correctness uses
the green/light-green/yellow/red **backgrounds** above, without replacing ink colors.

On mobile, arrange text/work/tools horizontally when current screen width exceeds
height and vertically when width is less than height. Use screen proportions, not
keyboard-resized window/viewport proportions, and show no advice to rotate. Preserve
work through rotation/reflow. This target supersedes the earlier horizontal-only
mobile/rotation-hint behavior; it is not yet implemented or browser-qualified.

### Commands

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

Open http://127.0.0.1:5173/ for the Russian introduction; no test is implicitly
selected. Choose a program or open `/workshops/ru-ru/grade4/russian/trainings/1`
(`1`–`8` follow the approved publication order). React Navigation's router package
and the DOM History adapter keep selections, links and Back/Forward synchronized.
Vite proxies `/api` and `/health` to the API. Legacy `?test=<id>` links remain
supported; known publication IDs canonicalize to training paths, unknown IDs do not fall back.
Normal program navigation groups rainbow/road as `Пробный тест`; the other six
visible titles and `И многое другое по подписке...` open `/account/subscribe`
(`Оформление подписки`, `Уже скоро`). This is a coming-soon navigation teaser,
not billing or enforced entitlement: explicit test URLs/API/resources are unchanged.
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

Desktop qualification uses Chromium; mobile targets Android Chrome/Edge with
Chromium touch/viewport automation and separately attributed real-device feedback.
iOS/Safari are unverified and may have problems. On mobile, portrait suggests
rotation; landscape offers a header fullscreen-entry button where supported.
Mobile has no fullscreen-exit button: portrait rotation exits. Desktop entry and
exit both live in the header. Fullscreen is optional, never auto-entered or
orientation-locked, and native browser/OS exit is respected on both profiles.
Drag payloads are page-local JSON `{type,value}` (string/word, string/letter,
string/sentence). Word editors accept any same-page word, not just an expected
answer/source component; other payload types are not silently treated as words.

## Qualified payload and CI

`pnpm build` emits content-hashed JS/CSS/imported assets and `.vite/manifest.json`,
then checks the actual output and changed-content invalidation. The ASP.NET host
serves SPA HTML at `/`, `/index.html` and deep links with `Cache-Control: no-cache`
and a strong ETag containing the full source Git commit SHA. Vite embeds that same
SHA in the script and `spa-build.json`; clean publication rejects stale builds.
One immutable production build per commit is required. `HEAD /index.html` returns the same
ETag/length as GET without a body; GET/HEAD with matching `If-None-Match` returns304.
The same commit keeps its ETag; a new commit changes it. Only manifest-listed assets
receive `public, max-age=31536000, immutable`; copied `public/` files, API, health
and errors retain `no-store`. Vite's development server is not the production
cache contract. Startup makes one bounded HEAD comparison; every application API
response is checked by the shared transport. API responses also carry the same
commit ETag as a release marker, remain no-store and never implement conditional304.
The client version state is exposed as
`document.documentElement.dataset.spaCommit` and `.spaUpdate` (`current`, `available`,
`unknown`). A valid mismatch triggers a full page reload, intentionally losing
unsaved answers. A sessionStorage guard limits reloads to once per target and at
most once per minute across targets. Missing/malformed tags and network failures
never trigger reload. Blocked storage suppresses automatic reload. Later valid
API observations supersede pending startup checks. No navigation HEADs or timer
polling are added; answers otherwise remain memory-only.
Old hashed assets are not retained across deployments by these headers alone.

After clean source publication and the locked build/tests, run
`bash tools/publish-payload.sh` from the repository root. It creates an isolated
API+resources+SPA payload under ignored `bin/payloads/`, with clean source SHA,
lock/corpus/file hashes, a deterministic archive and SHA256 sidecar. Serve it with
`dotnet VprTrainer.Api.dll` from its directory: the API then serves the SPA itself.
This is a framework-dependent .NET10 payload, not a self-contained image.

Trusted main/Plan0037 CI runs on the existing `aiaea` ARC pool in the pinned Aiaea
workspace container. It uses Aiaea Nexus dev dependency feeds, frozen/locked
restores, checksum-pinned Node, unit/API/browser checks and a GitHub qualification
artifact containing only the approved publication payload. Credentials are private temporary
files removed at job exit. The authored profile/export is tested with the actual
production reader/API, admitting all eight tests and rejecting `demo`. Trusted
Plan0037 pushes publish source-SHA-named Temp archives, main pushes Dev, and only
the explicitly selected main-commit tags `v0.1.0`, `v0.1.1` and `v0.1.2` may publish Prod
(next patch selected here: `v0.1.2`). Publication refuses occupied
destinations, performs one PUT and verifies readback; no overwrite/retry. No local
Prod upload, account/permission change, Kubernetes secret, image build or automatic
website deployment is part of this workflow. Runtime init separately checks
source/file/archive hashes and the exact eight-test publication profile.

`/health/live` is process liveness; `/health/ready` stays503 on any invalid corpus.
`GET /api/tests/{id}` returns one complete JSON item with no-store. API errors do
not become SPA HTML. Official sample rights/fidelity, hosting, ingress/TLS,
artifact promotion and public acceptance remain separate from source tests.
