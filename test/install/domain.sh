#!/usr/bin/env bash
# Runs domain.js next to Pebble, the test server for certificates by Let's Encrypt. Needs Go, and root for the port of name servers.
set -euo pipefail
cd "$(dirname "$0")"
PEBBLE=v2.10.3

work=$(mktemp -d)
GOBIN=$work go install "github.com/letsencrypt/pebble/v2/cmd/pebble@$PEBBLE"
GOBIN=$work go install "github.com/letsencrypt/pebble/v2/cmd/pebble-challtestsrv@$PEBBLE"
source=$(go env GOMODCACHE)/github.com/letsencrypt/pebble/v2@$PEBBLE

started=()
trap 'sudo kill "${started[@]}" 2> /dev/null || true; rm -rf "$work"' EXIT
# shellcheck disable=SC2024 # The log belongs to whoever runs this
sudo "$work/pebble-challtestsrv" -dnsserver 127.0.0.1:53 -http01 "" -https01 "" -tlsalpn01 "" -doh "" > "$work/names.log" 2>&1 &
started+=($!)
(cd "$source" && PEBBLE_VA_NOSLEEP=1 exec "$work/pebble" -config test/config/pebble-config.json -dnsserver 127.0.0.1:53) > "$work/pebble.log" 2>&1 &
started+=($!)

NODE_EXTRA_CA_CERTS=$source/test/certs/pebble.minica.pem node --test domain.js || { cat "$work/names.log" "$work/pebble.log" | tail -n 60; exit 1; }
