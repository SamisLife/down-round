#!/bin/bash
# Every minute: is there something new on main? Build it, and only then swap it in. What does not build or start never replaces what runs.
set -euo pipefail
cd /srv/down-round
exec 9>.lock
flock -n 9 || exit 0
git -C app fetch -q origin main
new=$(git -C app rev-parse origin/main)
[ "$new" = "$(cat tried 2>/dev/null)" ] && exit 0 # running already, or known not to work
echo "$new" >tried
git -C app reset -q --hard "$new"
docker build -q -t down-round:next app >/dev/null
# A trial run first, out of sight and with no data.
trap 'docker rm -f down-round-trial >/dev/null 2>&1 || true' EXIT
docker rm -f down-round-trial >/dev/null 2>&1 || true
docker run -d --name down-round-trial down-round:next >/dev/null
ok=
for _ in $(seq 30); do
  docker exec down-round-trial node -e "fetch('http://localhost:8787/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))" 2>/dev/null && ok=1 && break
  sleep 1
done
if [ -z "$ok" ]; then
  echo "does not start, so the old one stays: ${new:0:7}"
  docker logs --tail 20 down-round-trial
  exit 1
fi
docker rm -f down-round-trial >/dev/null
docker tag down-round:next down-round:live
docker compose up -d --wait --wait-timeout 90
echo "live: ${new:0:7}"
docker image prune -f >/dev/null
docker builder prune -f --filter until=168h >/dev/null
