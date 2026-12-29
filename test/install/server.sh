#!/usr/bin/env bash
# Sets up a server with install.sh, updates it, moves it to a port of its own, and uses it each time like the desktop app does.
# The server is a container with systemd: an empty Ubuntu, where nothing else has ports 80 and 443.
# Usage: test/install/server.sh 24.04
set -euo pipefail
cd "$(dirname "$0")/../.."

docker build -q -t devdrop-server - << DOCKER
FROM ubuntu:$1
RUN apt-get update -q && apt-get install -qy --no-install-recommends systemd systemd-sysv ca-certificates curl xz-utils iproute2 sudo
CMD ["/sbin/init"]
DOCKER
docker rm -f devdrop-server > /dev/null 2>&1 || true
docker run -d --name devdrop-server --privileged --cgroupns=private --tmpfs /run --tmpfs /tmp:exec -v "$PWD:/source:ro" devdrop-server > /dev/null
trap 'docker rm -f devdrop-server > /dev/null' EXIT
inside() { docker exec -w /source "$@"; }
# It says "degraded" when something that a container can't have didn't start
for _ in {1..60}; do
    [[ $(docker exec devdrop-server systemctl is-system-running 2> /dev/null || true) =~ running|degraded ]] && break
    sleep 1
done

setup() { inside -e DEVDROP_SOURCE=/source devdrop-server bash install.sh "$@" || { docker exec devdrop-server journalctl -n 100 --no-pager; exit 1; }; }
use() { inside -e NODE_EXTRA_CA_CERTS=/var/lib/devdrop-web/caddy/pki/authorities/local/root.crt devdrop-server /opt/devdrop/node/bin/node test/install/use.js "$@"; }

setup 127.0.0.1
use first
setup
use again
# With another address, the one before keeps working
setup 127.0.0.2
for address in 127.0.0.1 127.0.0.2; do inside devdrop-server curl -fsS --cacert /var/lib/devdrop-web/caddy/pki/authorities/local/root.crt "https://$address/"; done
setup 127.0.0.1
# The files stay when it moves, and an update keeps the port
setup --port 8443
use again 8443
setup
use again 8443
