# 📷 Camera Store

A full-stack camera shop on **AWS Amplify Gen 3**: Express serving the catalog out of
managed Postgres, email/password sign-in, and per-user orders protected by row level
security.

## Structure

```
server.js                  Express server (API + static frontend)
routes/api.js              /api/products, /api/products/:id, /api/config, /api/health
data/products.js           Catalog source used to seed the first migration
migrations/*.sql           The schema: products (public read), orders + order_items (owner only)
src/client.js              Browser app: sign-in, cart, checkout, "your orders"
src/backend.js             Builds the backend client from GET /api/config at runtime
scripts/build-client.mjs   esbuild bundle -> public/app.js (committed; holds no secrets)
public/                    index.html, styles.css, app.js (built)
```

## Data model

| Table | Who can read | Who can write |
|---|---|---|
| `products` | `anon` + `authenticated`, every row (`using (true)`) | nobody through the Data API |
| `orders` | only rows where `owner_id = auth.uid()` | the owner |
| `order_items` | only rows where `owner_id = auth.uid()` | the owner |

Every table has RLS enabled with one policy per operation, written in the same
migration as the table. Nothing in the browser bundle grants more than `anon`.

## Command reference

Every command, in demo order. Run them from the project root.

### Setup and first deploy

| # | Command | What it does |
|---|---|---|
| 1 | `aws amplifygen3 local init --type fullstack` | Activates the `backend` block in `amplify.jsonc`, scaffolds `migrations/` and `.secrets/`, installs the client SDK. Without `--type` you get `frontend-only` |
| 2 | `aws amplifygen3 app list` | Verifies AWS credentials before anything is created |
| 3 | `npm run build:client` | Rebuilds `public/app.js` from `src/` — sanity check, not required for deploy |
| 4 | `aws amplifygen3 deploy` | Creates the app and backend, applies both migrations, builds and uploads the site, to the `preview` environment |
| 5 | `aws amplifygen3 deployment list` | Watches the first deploy leave `Queued` while the branch database is created |
| 6 | `aws amplifygen3 backend info -e preview --output json` | Reads `BackendUrl` and `PublishableKey` back |

### Local stack (needs Docker running)

| Command | What it does |
|---|---|
| `aws amplifygen3 local run` | Starts Postgres + auth in Docker, applies pending migrations, starts Express with both backend variables set |
| `aws amplifygen3 local migration list` | Confirms nothing is pending |
| `aws amplifygen3 local db lint --level error` | Flags a `public` table reachable with RLS off |
| `aws amplifygen3 local stop` | Stops the stack and keeps the data |

### Connect GitHub

| # | Command | What it does |
|---|---|---|
| 1 | `aws amplifygen3 app edit --git https://github.com/iam-veeramalla/camera-store --git-branch main` | Connects the repo **and** sets tracking: `production` → `main`, `preview` → every other branch |
| 2 | `aws amplifygen3 app get --app camera-store` | Reads the connection back (`Repository:` and `Branch:` rows) |
| 3 | `aws amplifygen3 env get --env preview --output json` | Shows `BranchMatchPatterns` and `DeploymentTriggerEvents` |

If step 1 reports the GitHub account is not connected, open the console link it prints,
approve the Amplify Gen 3 GitHub App, then run step 1 again. No CLI-only path exists.

### Branch preview demo

| # | Command | What it does |
|---|---|---|
| 1 | `git checkout -b feat/wishlist` | A branch `preview` tracks (anything but `main`) |
| 2 | `git commit -am "feat: new hero copy"` | A visible change, e.g. the hero line in `public/index.html` |
| 3 | `git push -u origin feat/wishlist` | The push triggers a `preview` deployment |
| 4 | `aws amplifygen3 deployment list -e preview` | The deployment and its own URL |

### Pull request previews

| Command | What it does |
|---|---|
| `aws amplifygen3 env edit --deploy-on-pull-request enable --deploy-on-push disable --env preview` | One build per PR commit. Connecting turns **both** triggers on, and both check the same branch, so each commit would otherwise build twice (the loser ends `CANCELLED` / `COLLAPSED`) |
| `aws amplifygen3 env edit --deploy-on-push enable --deploy-on-pull-request disable --env preview` | The other way round: every push to a tracked branch builds, PRs add no second build |
| `aws amplifygen3 deployment get --id <deployment-id> -e preview` | A deployment's commit — proves whether two builds hit the same one |
| `aws amplifygen3 env edit --deploy-on-pull-request disable --env preview` | Stops all PR builds for the environment, keeping the repo and tracking intact |

### Fork pull requests — refused on this app

| Command | What it does |
|---|---|
| `aws amplifygen3 env edit --deploy-on-fork-pull-request enable --env preview` | **Fails here (exit 248):** an app with a backend never builds a fork PR |
| `gh pr view <pr-number> --json headRefOid --jq .headRefOid` | The PR's full 40-char head SHA (backend-less apps) |
| `aws amplifygen3 deployment authorize <commit-hash>` | Authorizes that exact commit; every new commit needs it again (backend-less apps) |

### Production

| Command | What it does |
|---|---|
| `aws amplifygen3 deploy -e production` | Deploys production by hand. Also applies `migrations/` to production's database. A web rollback does **not** roll back the database |
| `aws amplifygen3 rollback -e production` | Reverts the site to the previous deployment |

### Schema changes

| # | Command | What it does |
|---|---|---|
| 1 | `aws amplifygen3 local migration create --description "add wishlist"` | New file in `migrations/`. Never edit an applied one — `checksum_mismatch` |
| 2 | `aws amplifygen3 local migration apply` | Applies it to the local stack |
| 3 | `aws amplifygen3 deploy` | Applies it to `preview` |

### Frontend bundle

| Command | What it does |
|---|---|
| `npm run build:client` | Bundles `src/client.js` → `public/app.js` (committed; holds no environment values) |
| `npm run build:client -- --watch` | Same, rebuilding on change |
| `npm start` | Express alone on `http://localhost:3000`; without a backend, `/api/config` and the catalog answer `503` |

## Notes and gotchas

**`--type fullstack` is the whole difference.** Plain `local init` writes a
`frontend-only` app with the `backend` block commented out. Re-running it later without
the type comments the block back out again — it warns when it does.

**No manual edits to `amplify.jsonc` are needed.** Email/password sign-in is on by
default, a deployed backend trusts its own Amplify URLs without a `trustedOrigins`
entry, and the browser gets the backend address from `/api/config` at runtime rather
than from a build-time inline, so the generated build line works untouched. The only
thing the defaults cost is cosmetic: sign-in emails say "App" instead of
"Camera Store" until an `appName` is added under `backend.auth`.

**The first deploy waits in `Queued`** while the branch's database is created — minutes
in practice; one hour is the failure ceiling, after which it fails with
`INTERNAL_SERVICE_ERROR`. Later deploys skip this: the database already exists.

**What decides a PR build is the branch it merges from,** not the branch it targets. A
PR from `feat/wishlist` into `main` builds because `preview` tracks every branch except
`main`.

**A PR shares its source branch's database.** Outside `production`, a PR's deployment
runs on the backend branch of its source git branch, so the PR and that branch share one
database and one backend URL. The branch's first deployment creates that database empty
and applies `migrations/`; nothing is copied from `main`. For a database of its own,
give the work its own environment with `aws amplifygen3 env create`.

**Fork PRs cannot build on this app.** An app with a backend never deploys one,
whatever the triggers — the fork's code would otherwise run against the backend's
database with the environment's role. Fork contributors get a review, not a preview; a
maintainer can pull the branch, read the diff (install scripts, the lock file,
`amplify.jsonc`) and deploy it by hand.

**Requiring a green preview before merge:** add the
`Amplify Gen 3: camera-store (preview)` check to a branch protection rule, with its
source set to the GitHub App listed as "AWS Amplify Gen 3", so a workflow job of the
same name can't satisfy it.

**Never edit an applied migration.** Each is recorded by name and sha256; editing one
makes the next apply refuse with `checksum_mismatch` and apply nothing. Write a new
migration that reverses the change — there are no down migrations.

**A web rollback does not roll back the database.** These migrations are additive (no
drops), so nothing existing is deleted, but keep it in mind before deploying a
destructive one: `deploy` applies `drop table`, `drop column` and `truncate` to the
target environment without asking.
