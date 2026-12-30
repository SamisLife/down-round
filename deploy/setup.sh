#!/bin/bash
# Once, as root, on a fresh Ubuntu server: sudo DOMAIN=play.example.com REPO=git@github.com:you/repo.git ./setup.sh
# The first run prints a key. Add it to the repository as a read-only deploy key, then run this again.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
export DEBIAN_FRONTEND=noninteractive
if ! command -v docker >/dev/null; then
  apt-get update -q
  apt-get install -yq docker.io docker-compose-v2 docker-buildx git
fi
if ! swapon --show | grep -q /swapfile; then # building needs more than 1 GB
  fallocate -l 2G /swapfile
  chmod 600 /swapfile
  mkswap /swapfile
  swapon /swapfile
  echo '/swapfile none swap sw 0 0' >>/etc/fstab
fi
mkdir -p /srv/down-round
cd /srv/down-round
cp "$here/compose.yaml" "$here/Caddyfile" "$here/update.sh" .
chmod 755 update.sh
echo "DOMAIN=$DOMAIN" >.env
[ -f /root/.ssh/id_ed25519 ] || ssh-keygen -q -t ed25519 -N '' -C down-round-server -f /root/.ssh/id_ed25519
# GitHub's own published key, https://docs.github.com/en/authentication/keeping-your-account-and-data-secure/githubs-ssh-key-fingerprints
echo 'github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl' >/root/.ssh/known_hosts
if [ ! -d app/.git ] && ! git clone -q --branch main "$REPO" app; then
  echo 'Add this as a read-only deploy key, then run this again:'
  cat /root/.ssh/id_ed25519.pub
  exit 1
fi
cat >/etc/systemd/system/down-round.service <<'U'
[Unit]
Description=Down Round: put what is on main live
After=docker.service network-online.target
[Service]
Type=oneshot
ExecStart=/srv/down-round/update.sh
U
cat >/etc/systemd/system/down-round.timer <<'U'
[Unit]
Description=Down Round: look for updates every minute
[Timer]
OnBootSec=30s
OnUnitInactiveSec=60s
[Install]
WantedBy=timers.target
U
[ -z "$(docker compose ps -q web)" ] || docker compose restart web
systemctl daemon-reload
systemctl enable -q --now down-round.timer
echo ready
