#!/bin/bash
# Installed as a reviewed root-owned forced command outside the release checkout.
set -euo pipefail
umask 077
cd /opt/ticket
exec 9>release.lock
flock -n 9
[[ ${1:-} =~ ^(deploy|rollback)\ ([a-f0-9]{40})$ ]] || exit 2
op=${BASH_REMATCH[1]}
sha=${BASH_REMATCH[2]}
cfg=/etc/ticket/staging.env
permit=/etc/ticket/approved-release
[[ $(stat -c '%u:%a' "$cfg") == 0:600 && $(stat -c '%u:%a' "$permit") == 0:600 ]]
[[ $(cat "$permit") == "$op $sha $(sha256sum "$cfg" | cut -d' ' -f1)" ]]
[[ $(uname -m) == x86_64 ]]
workers=$(sed -n 's/^WORKERS=//p' "$cfg")
mode=$(sed -n 's/^LIMIT_MODE=//p' "$cfg")
[[ "$workers:$mode" =~ ^(1:memory|1:redis|2:redis)$ ]]
grep -Eq '^STAGING_DATABASE_URL=postgres(ql)?://[^/@]+@ep-[a-z0-9-]+-pooler\.[a-z0-9.-]+\.neon\.tech/[^?]+\?sslmode=(require|verify-full)(&channel_binding=require)?$' "$cfg"
grep -Eq '^WEB_ORIGIN=https://[a-zA-Z0-9.-]+$' "$cfg"
domain=$(sed -n 's/^API_HOST=//p' "$cfg")
[[ "$domain" =~ ^[a-zA-Z0-9.-]+$ ]]
(( $(awk '/MemAvailable/ {print $2}' /proc/meminfo) >= 450000 + workers*320000 ))
(( $(df -Pk /opt/ticket | awk 'END{print $4}') > 2000000 ))
if [[ $workers == 2 ]]; then
  (( $(nproc) >= 2 ))
  (( $(awk '/MemTotal/ {print $2}' /proc/meminfo) >= 1750000 ))
fi
mv "$permit" "$permit.used"
compose() {
  RELEASE="$1" docker compose --env-file "$cfg" -f "releases/$1/infra/ec2/compose.yaml" "${@:2}"
}
activate() {
  compose "$1" config -q || return 1
  compose "$1" up -d --wait --wait-timeout 100 --force-recreate api || return 1
  for i in $(seq 1 "$workers"); do
    compose "$1" exec -T --index "$i" api node -e "Promise.all(['livez','readyz'].map(async p=>{if(!(await fetch('http://127.0.0.1:3000/'+p)).ok) process.exit(1)}))" || return 1
  done
  compose "$1" up -d --no-deps --wait --force-recreate gateway || return 1
  local code
  code=$(curl --max-time 10 --resolve "$domain:443:127.0.0.1" -sS -o /dev/null -w '%{http_code}' "https://$domain/api/events") || return 1
  [[ "$code" == 401 ]]
}
old=$(cat current 2>/dev/null || true)
if [[ $op == rollback ]]; then
  sha=$(cat previous)
  [[ $sha =~ ^[a-f0-9]{40}$ ]]
else
  git -C source.git fetch origin refs/heads/main
  git -C source.git merge-base --is-ancestor "$sha" FETCH_HEAD
  [[ $(git -C source.git rev-parse FETCH_HEAD) == "$sha" ]]
  mkdir -p "releases/$sha"
  git -C source.git archive "$sha" src package.json package-lock.json infra/scale infra/ec2 | tar -x -C "releases/$sha"
  docker build -f "releases/$sha/infra/scale/Dockerfile" -t "ticket-api:$sha" "releases/$sha"
fi
if ! activate "$sha"; then
  if [[ -n $old ]]; then activate "$old"; else compose "$sha" down; fi
  exit 1
fi
if [[ -n $old && "$old" != "$sha" ]]; then echo "$old" > previous; fi
echo "$sha" > current
