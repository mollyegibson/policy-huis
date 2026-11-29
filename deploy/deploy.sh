#!/usr/bin/env bash
# Deploys one commit's images on the Droplet. It is the deploy key's forced command in root's authorized_keys, so the
# key can run nothing else: `ssh root@<droplet> <commit> < deploy/compose.yaml`. The commit arrives as the SSH
# command, and compose.yaml from that commit on standard input.
#
# Installed by hand as /opt/policyhuis/deploy.sh (see docs/plans/deployment.md#deploying); this copy is the source.
set -euo pipefail

commit="${SSH_ORIGINAL_COMMAND:-${1:-}}"
if [[ ! "$commit" =~ ^[0-9a-f]{40}$ ]]; then
  echo "Expected a 40-character commit hash, got: '$commit'" >&2
  exit 2
fi

cd /opt/policyhuis

# TAG is rewritten; other settings in .env, such as COMPOSE_PROFILES, are kept.
touch .env
grep -v '^TAG=' .env > .env.next || true
echo "TAG=$commit" >> .env.next

received=$(mktemp compose.yaml.XXXXXX)
trap 'rm -f "$received" .env.next' EXIT
cat > "$received"
docker compose --env-file .env.next -f "$received" config --quiet

mv "$received" compose.yaml
mv .env.next .env
docker compose pull --quiet
docker compose up -d --remove-orphans --wait --wait-timeout 180
docker image prune --all --force > /dev/null
echo "$(date -u +%Y-%m-%dT%H:%M:%SZ) $commit" >> deploys.log
docker compose ps --format '{{.Service}}: {{.Status}}'
