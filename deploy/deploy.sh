#!/usr/bin/env bash
# Installs a published version on this server:
#   deploy.sh 3.0.0            a release
#   deploy.sh main-<commit>    a build of main
# GitHub Actions starts it over SSH, with a key that can't run anything else.
set -Eeuo pipefail
umask 077
exec 3>&1

# These lines end up in GitHub's logs, which are public. Everything else goes to
# deploy.log. If the connection breaks, the deploy still has to finish.
trap '' HUP PIPE
say() { echo "$*" >&3 || true; }

fail() {
  say "$* See deploy.log on the server."
  exit 1
}
trap 'fail "The deploy stopped unexpectedly."' ERR

# Until the new version starts, the old one can simply go on.
stay_on_old() {
  git checkout --quiet --detach "$old_commit" || true
  docker compose start kaneo || true
  fail "$version was not installed: $1."
}

# In a function, so that bash has read all of it before git replaces this file.
main() {
  version="${SSH_ORIGINAL_COMMAND:-${1:-}}"
  if [[ $version =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
    ref="refs/tags/v$version"
  elif [[ $version =~ ^main-([0-9a-f]{40})$ ]]; then
    ref="${BASH_REMATCH[1]}"
  else
    say "Expected a version such as 3.0.0 or main-<full commit>."
    exit 2
  fi

  # One deploy at a time. The folder itself is the lock.
  exec 9<.
  flock 9
  exec >>deploy.log 2>&1
  echo "=== $(date -u) $version"

  grep -q '^KANEO_IMAGE_TAG=' .env || fail "Set up .env first."
  old_commit="$(git rev-parse HEAD)"
  # By force, because a release that failed halfway may have moved its tag.
  git fetch --quiet --force --tags origin main ||
    fail "The repository can't be reached."
  commit="$(git rev-parse --verify "$ref^{commit}")" ||
    fail "$version doesn't exist."
  git merge-base --is-ancestor "$commit" origin/main ||
    fail "$version isn't on main."

  say "Downloading $version"
  # Its own compose files too, so that they always match its images.
  git checkout --quiet --detach "$commit" ||
    fail "Files on the server were changed by hand."
  export KANEO_IMAGE_TAG="$version"
  docker compose config --quiet || stay_on_old "a setting in .env is missing"
  docker compose pull --quiet || stay_on_old "its images can't be downloaded"

  say "Saving the database"
  docker compose stop kaneo || stay_on_old "the old version didn't stop"
  docker compose up --detach --wait postgres ||
    stay_on_old "the database didn't start"
  deploy/backup.sh "before-$version" ||
    stay_on_old "the database couldn't be saved"

  say "Starting $version"
  sed "s/^KANEO_IMAGE_TAG=.*/KANEO_IMAGE_TAG=$version/" .env >.env.new ||
    stay_on_old ".env can't be written"
  mv .env.new .env
  if ! docker compose up --detach --wait --remove-orphans; then
    # Installing another version deletes these messages, so the log keeps them.
    docker compose logs --tail 100 || true
    fail "$version didn't start."
  fi
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile ||
    fail "$version is running, but Caddy refused its Caddyfile."

  docker image prune --all --force --filter \
    label=org.opencontainers.image.source=https://github.com/maxim-hypemasters/kaneo ||
    true
  say "$version is running"
}

cd "$(dirname "${BASH_SOURCE[0]}")/.."
main "$@"
exit
