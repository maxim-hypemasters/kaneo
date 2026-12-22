#!/usr/bin/env bash
# Has a server install a version, then checks that its site answers.
set -euo pipefail

version="$1"
keys="$(mktemp -d)"
trap 'rm -rf "$keys"' EXIT
umask 077
printf '%s\n' "$DEPLOY_SSH_KEY" >"$keys/key"
printf '%s\n' "$DEPLOY_KNOWN_HOSTS" >"$keys/known_hosts"

# The key always starts deploy/deploy.sh there, which reads the version.
ssh -i "$keys/key" -o IdentitiesOnly=yes -o BatchMode=yes \
  -o StrictHostKeyChecking=yes -o UserKnownHostsFile="$keys/known_hosts" \
  -o ServerAliveInterval=15 "deploy@${DEPLOY_URL#https://}" "$version"

curl --fail --silent --show-error --output /dev/null --max-time 10 \
  --retry 12 --retry-delay 5 --retry-all-errors "$DEPLOY_URL/api/health"
echo "$DEPLOY_URL answers"
