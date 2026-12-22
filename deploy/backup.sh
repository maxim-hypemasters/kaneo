#!/usr/bin/env bash
# Saves the database to backups/ and keeps the newest 30 files. deploy.sh runs
# this before every new version, and cron every night.
set -euo pipefail
umask 077
cd "$(dirname "${BASH_SOURCE[0]}")/.."

file="backups/$(date -u +%Y%m%dT%H%M%SZ)-${1:-manual}.dump"
mkdir -p backups
trap 'rm -f "$file.part"' EXIT

docker compose exec -T postgres \
  sh -c 'pg_dump --format=custom -U "$POSTGRES_USER" "$POSTGRES_DB"' >"$file.part"
# Reads the whole file, so a damaged one never counts as a backup.
docker compose exec -T postgres pg_restore --file=/dev/null <"$file.part"
mv "$file.part" "$file"
echo "Saved $file"

find backups -name '*.dump' | sort -r | tail -n +31 | while read -r old; do
  rm -- "$old"
done
