# Deploying PhytoSense

PhytoSense is **two deployables**, and the web one is useless without the other:

| Piece | What it is | Where it can go |
|---|---|---|
| `apps/web` | Next.js 16, fully static (4 routes) | Vercel — `vercel.json` is already here |
| `services/api` | FastAPI + the SQLite catalogue | Any Docker host — `services/api/Dockerfile` |

## Why you cannot deploy only the web app

Every feature in the dashboard and the demo calls `/v1/...`. That is not a
Next.js route — it is a rewrite, defined in `apps/web/next.config.ts`:

```ts
const apiBase = process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://127.0.0.1:8000";
```

Deploy the web app without setting `API_URL` and that default is what ships.
`127.0.0.1` on Vercel means Vercel's own machine, where nothing is listening.
The landing page would still render — it degrades honestly when the API is
unreachable — but search, recommendation, agronomy, diagnosis and photo ID
would all fail. Deploy the API **first**, then point the web app at it.

## 1. The API

`render.yaml` in the repository root is a ready blueprint. On Render: **New →
Blueprint**, pick this repository, and it reads that file. It asks for the three
API keys as it creates the service; paste them there, never into the file.

Any other host that takes a Dockerfile works too. The image copies `data/` in,
so the catalogue ships with it and there is no database to provision.

Build context is the **repository root**, not `services/api`:

```bash
docker build -f services/api/Dockerfile -t phytosense-api .
```

The container honours `$PORT` if the host injects one, and falls back to 8000.

### Environment variables

Set these on the host. They are the same keys as in your local `.env`:

```
GEMINI_API_KEY=...        # free tier, aistudio.google.com
GROQ_API_KEY=...          # free tier, console.groq.com
PLANTNET_API_KEY=...      # free tier, my.plantnet.org
GEMINI_MODEL=gemini-3.5-flash-lite
```

None is strictly required. Without them the app still runs and each affected
feature reports itself unavailable rather than inventing an answer — that is
the behaviour the whole catalogue of honesty fixes is built on, and it is worth
confirming after deploy by opening `/v1/capabilities`.

**Do not commit these.** `.env` is git-ignored; put them in the host's own
secrets UI.

### Check it

```bash
curl https://<your-api-host>/v1/health
curl https://<your-api-host>/v1/capabilities
```

`capabilities` tells you exactly which features are live and which are missing a
key — it is the fastest way to see whether the environment took.

## 2. The web app

```bash
npm i -g vercel
vercel link          # pick or create the project
vercel env add API_URL production      # paste the API's https:// URL
vercel --prod
```

`vercel.json` already sets the build command, the output directory and the
monorepo install, so nothing else needs configuring.

Set `API_URL` **before** the production build. It is read at request time by the
rewrite, but a deploy without it has no route to the API at all.

### Check it

Open the dashboard and run one search. If results come back, the rewrite is
reaching the API. If the page loads but search returns nothing, `API_URL` is
wrong or unset — check it with `vercel env ls`.

## 3. The APK

Built locally, not by CI — see [BUILD_ANDROID.md](BUILD_ANDROID.md).

```bash
bash scripts/build_apk.sh
```

Then attach `apps/mobile/android/app/build/outputs/apk/release/app-release.apk`
to a GitHub release. The landing page's download button points at the release
asset URL, so the link only changes when the tag does.

**Bump the version first.** `apps/mobile/app.config.ts` holds both `version`
(what people see) and `android.versionCode` (what Android compares). Publishing
twice at the same `versionCode` means every existing install refuses the update.

## What the APK does not get from a deploy

The mobile app bundles its own copy of the catalogue
(`apps/mobile/src/lib/db/plants_seed.json`) so it works offline. Deploying a new
API does **not** update it. When the catalogue changes:

```bash
python3 data/pipelines/08_export_mobile_seed.py
bash scripts/build_apk.sh
```

and publish a new APK. Until then, phones keep serving the snapshot they shipped
with — which is honest, but stale.
