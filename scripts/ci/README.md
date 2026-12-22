# CI checks

`ci.yml` runs on PRs and main, and is reused by Nightly. It checks formatting,
translations, OpenAPI, types, unit/integration tests, site links, workflow syntax,
real S3 uploads, and all three Dockerfiles. The bundled image is loaded and run
against disposable PostgreSQL and MinIO services for browser, realtime and
upgrade tests. Runtime failures retain container logs, a browser screenshot and
a Playwright trace for seven days.

Every job uses GitHub's own runners, which are free for a public repository. The
integration tests are split over four jobs, each with its own PostgreSQL. The
last job, **CI passed**, waits for all the others and fails if one of them
fails, so it is the only CI check that branch rules need to require.

The disposable S3 fixture pins Bitnami's archived MinIO 2025.7.23 image by its
multi-platform digest because the upstream public registries no longer serve
the previous image. It runs the MinIO binary directly with temporary test data.

- `browser.mjs`: real sign-in, project/task creation, status changes, another
  tab's realtime cache update, reload persistence and cross-workspace denial.
- `realtime.mjs`: authenticated clients receive the same mutation with no Redis,
  and when connected to separate API instances sharing Redis.
- `upgrade.sh` / `upgrade.mjs`: resolve the latest stable GitHub release to an
  image digest, seed it through public APIs, then replace it with the candidate
  image on the same database. Verify account credentials, owner membership,
  project/task fields, comments, private image bytes and subsequent writes.
  The test is skipped, with a notice, until the first release exists.
- `deploy-over-ssh.sh`: has a server install a version, then checks its site.
- `require-ci.mjs`: release publication requires the latest CI run for the exact
  main SHA to succeed. It accepts push and manual CI runs, waits up to 30 minutes,
  and rejects failed, cancelled and skipped runs. If no push run exists (for
  example a release commit containing `[skip ci]`), dispatch **CI** on main before
  dispatching **Release**. Dry runs don't wait or publish.

The separate PR title check uses the base branch's commitlint policy and reruns
when the title changes. Helm validation also executes the existing secret and
upgrade-rendering regression checks. Require **CI passed**, the PR title check
and the browser tests in GitHub if they should block merging; editing workflows
alone does not change branch protection.

## Releases

Start **Release** by hand from `main`. A dry run only shows the version and the
notes. A real run waits for CI on that commit, builds the images for amd64 and
arm64, creates the tag and the GitHub release, moves `latest` to the new images
and publishes the Helm chart. Then it requests the approval to install the version
on the production server; see [the server guide](../../deploy/README.md).

Our versions start at 3.0.0, because upstream Kaneo uses the lower ones; the
release stops if it would pick one of those. The first release needs two things:

1. Upstream's `v2.46.2` tag, the last upstream release in our history, so that
   the version and the notes start there:

   ```sh
   git push https://github.com/maxim-hypemasters/kaneo.git v2.46.2
   ```

2. The `major` version bump.

GitHub creates new packages as private. Until the images and the chart are made
public in their package settings, servers have to log in to `ghcr.io` to pull
them.

## Dependency security fixes

Commit a dependency fix together with its lockfile. The application and the
BrowserStack runner have separate pnpm workspaces, so validate frozen installs
in both. Keep Vite+ and the aliased Vite core on the same release.

Run `pnpm test:security:dependencies` against the installed application, and
`pnpm --dir tests/e2e test:security` for the BrowserStack runner. Its
cache-policy patch, and when to remove it, are documented in
[the test workspace](../../tests/e2e/patches/README.md).

## Local runtime checks

Use disposable services only. The HTTP helpers refuse non-loopback origins.
No root `.env`, production credentials or cloud storage are needed. You need
Docker, Node, pnpm, the API workspace dependencies and the existing browser
runner's dependencies (`npm ci --ignore-scripts --prefix scripts/ui-review-bot`).

After building a candidate image tagged `kaneo:ci`:

```sh
docker compose --env-file /dev/null -p kaneo-ci -f scripts/ci/compose.yml up -d --wait postgres minio app
node scripts/ci/browser.mjs http://127.0.0.1:55173
node scripts/ci/realtime.mjs http://127.0.0.1:55173
KANEO_CI_REDIS_URL=redis://redis:6379 docker compose --env-file /dev/null -p kaneo-ci -f scripts/ci/compose.yml --profile realtime up -d --wait app second redis
node scripts/ci/realtime.mjs http://127.0.0.1:55173 http://127.0.0.1:55174
GITHUB_REPOSITORY=maxim-hypemasters/kaneo GITHUB_REPOSITORY_OWNER=maxim-hypemasters bash scripts/ci/upgrade.sh
```

Install Chromium once using
`scripts/ui-review-bot/node_modules/.bin/playwright install chromium`.
Stop only this stack and remove its disposable data afterwards:

```sh
docker compose --env-file /dev/null -p kaneo-ci -f scripts/ci/compose.yml --profile realtime --profile upgrade down -v
```

The stack reserves loopback ports 55173–55175, 59040, 59379 and 59432. It uses
fixed synthetic credentials and test databases; do not expose it to the network.

For a local worktree on a copy-on-write filesystem, reuse the pnpm store without
copying dependency data:

```sh
pnpm install --offline --frozen-lockfile --ignore-scripts --package-import-method=clone
```

This preserves independent workspace links. The logical `node_modules` size
still includes shared blocks; it is not the additional physical disk cost.
