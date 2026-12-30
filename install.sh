#!/usr/bin/env bash
# Turns a Linux server into a DevDrop server, with HTTPS. Running it again updates DevDrop and keeps everything.
#
#   curl -fsSL https://raw.githubusercontent.com/KevinSiddhpura/devdrop/main/install.sh | sudo bash
#
# Without a domain, it uses the server's IP address. With one that points to the server:
#
#   curl -fsSL https://raw.githubusercontent.com/KevinSiddhpura/devdrop/main/install.sh | sudo bash -s -- files.example.com
#
# On a machine that already has a web server, or without ports 80 and 443, DevDrop can do HTTPS itself on another port:
#
#   curl -fsSL https://raw.githubusercontent.com/KevinSiddhpura/devdrop/main/install.sh | sudo bash -s -- --port 8443
set -euo pipefail

SOURCE=https://codeload.github.com/KevinSiddhpura/devdrop/tar.gz/refs/heads/main
NODE_LINE=latest-v24.x
CADDY=2.11.9 # With a new version, change both checksums in check() too

HOME_DIR=/opt/devdrop
DATA=/var/lib/devdrop
WEB=/var/lib/devdrop-web # Keys of the certificates. Only the web server can read them.
SETTINGS=/etc/devdrop
PORT=3210
OWN_PORT= # Set when DevDrop does HTTPS itself, without Caddy

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
fail() { printf '\n\033[31m%s\033[0m\n' "$1" >&2; shift; for line in "$@"; do echo "$line" >&2; done; exit 1; }
get() { curl -fsSL --proto '=https' --retry 3 --connect-timeout 20 "$@"; }
random() { od -An -tx1 -N32 /dev/urandom | tr -d ' \n'; }
is_ip() { [[ $1 =~ ^([0-9]{1,3}\.){3}[0-9]{1,3}$ ]]; }
is_private() { [[ $1 =~ ^(10|127|0)\. || $1 =~ ^192\.168\. || $1 =~ ^169\.254\. || $1 =~ ^172\.(1[6-9]|2[0-9]|3[01])\. || $1 =~ ^100\.(6[4-9]|[7-9][0-9]|1[01][0-9]|12[0-7])\. ]]; }

current() { [[ ! -f $SETTINGS/devdrop.env ]] || sed -n "s/^$1=//p" "$SETTINGS/devdrop.env"; }

# Sets GIVEN to the address, if there is one, and OWN_PORT. An update keeps the port from last time.
options() {
    GIVEN=
    while (($#)); do
        case $1 in
            --port) [[ $# -gt 1 ]] || fail "The port is missing." "Such as: --port 8443"; OWN_PORT=$2; shift ;;
            --port=*) OWN_PORT=${1#*=} ;;
            -*) fail "\"$1\" isn't something this can do." "It only takes an address and --port." ;;
            *) GIVEN=$1 ;;
        esac
        shift
    done
    if [[ -z $OWN_PORT && $(current HTTPS) == true ]]; then OWN_PORT=$(current PORT); fi
    [[ -n $OWN_PORT ]] || return 0
    if ! [[ $OWN_PORT =~ ^[1-9][0-9]{3,4}$ ]] || ((OWN_PORT < 1024 || OWN_PORT > 65535)); then
        fail "\"$OWN_PORT\" can't be the port." "Choose a number from 1024 to 65535, such as 8443."
    fi
    PORT=$OWN_PORT
}

check() {
    [[ $(id -u) == 0 ]] || fail "This has to run as root." 'Put "sudo" in front of "bash", as in the line you copied.'
    [[ $(uname -s) == Linux && -d /run/systemd/system ]] || fail "This only works on a Linux server with systemd, such as Ubuntu or Debian."
    case $(uname -m) in
        x86_64) NODE_ARCH=x64 CADDY_ARCH=amd64 CADDY_SHA512=0e85544340290a16ce4bfb76fe7d65e9de1bf3a6e67f5ccfff30b30d27ea4c73e078077b7bf3e58ae60b6b12e44327705287059c775bca5782e8ee85ea7edd75 ;;
        aarch64) NODE_ARCH=arm64 CADDY_ARCH=arm64 CADDY_SHA512=9e5e76d7888542924de2c25353ae87c5f77e2a22c5b1198633cae13688922282e05383d142599205c88d8d80eee5e967d291214d7abce4835329a191b20dd6e0 ;;
        *) fail "This kind of processor isn't supported: $(uname -m)" ;;
    esac
    local tool
    for tool in curl tar xz ss sha256sum sha512sum; do
        command -v "$tool" > /dev/null || fail "\"$tool\" is missing on this server." "On Ubuntu and Debian: apt-get update && apt-get install -y curl tar xz-utils iproute2 coreutils"
    done
    # Something else, such as Nginx, may be using the web already. That isn't touched.
    local taken
    if [[ -n $OWN_PORT ]]; then
        taken=$(ss -Hltn "( sport = :$OWN_PORT )")
        if [[ -n $taken && $(current PORT) != "$OWN_PORT" ]]; then fail "Another program on this server already uses port $OWN_PORT." "Nothing was changed. Choose another one after --port."; fi
        return
    fi
    taken=$(ss -Hltnp '( sport = :80 or sport = :443 )')
    if [[ -n $taken ]] && ! systemctl is-active --quiet devdrop-web; then
        fail "Another program on this server already uses port 80 or 443: $(grep -o '(("[^"]*' <<< "$taken" | cut -c4- | sort -u | paste -sd ' ' || true)" "Nothing was changed. To give DevDrop a port of its own instead, add this to the end of the line you pasted: -s -- --port 8443" "Or set it up behind your web server: https://github.com/KevinSiddhpura/devdrop/blob/main/docs/server.md#behind-nginx"
    fi
}

# Sets ADDRESS to the domain that was given, the one from last time, or this server's public IP address.
choose_address() {
    ADDRESS=${1:-}
    ADDRESS=${ADDRESS#https://}
    ADDRESS=${ADDRESS%/}
    if [[ -z $ADDRESS && -f $SETTINGS/devdrop.env ]]; then ADDRESS=$(current DOMAIN); ADDRESS=${ADDRESS#https://}; ADDRESS=${ADDRESS%:*}; fi
    if [[ -z $ADDRESS ]]; then
        ADDRESS=$(ip -4 route get 1.1.1.1 2> /dev/null | sed -n 's/.* src \([0-9.]*\).*/\1/p' || true)
        # Many hosts give a server a private address, and only know the public one outside.
        if [[ -z $ADDRESS ]] || is_private "$ADDRESS"; then ADDRESS=$(get -4 https://api.ipify.org || true); fi
        is_ip "$ADDRESS" || fail "This server's public address couldn't be found." 'Add a domain that points to it at the end of the line: ... | sudo bash -s -- files.example.com'
    fi
    [[ $ADDRESS =~ ^[A-Za-z0-9]([A-Za-z0-9.-]*[A-Za-z0-9])?$ ]] || fail "\"$ADDRESS\" isn't a domain or an IPv4 address."
    # Connected computers and links that were given away use the addresses of before, so those keep working.
    ADDRESSES=("$ADDRESS")
    local one
    while read -r one; do
        [[ -z $one || " ${ADDRESSES[*]} " == *" $one "* ]] || ADDRESSES+=("$one")
    done < <(sed -E 's|^https://||; s|:[0-9]+$||' <<< "$(current DOMAIN)"; cat "$SETTINGS/addresses" 2> /dev/null || true)
}

# Everything is put together next to the old version first, so a failed download changes nothing.
download() {
    WORK=$(mktemp -d)
    trap 'rm -rf "$WORK"' EXIT
    mkdir -p "$WORK/new/app" "$WORK/new/node"

    say "Downloading DevDrop"
    if [[ -n ${DEVDROP_SOURCE:-} ]]; then
        # For trying out a copy that isn't on GitHub yet
        tar -C "$DEVDROP_SOURCE" --exclude=node_modules --exclude=.git --exclude=./app -cf - . | tar -C "$WORK/new/app" -xf -
    else
        get "$SOURCE" -o "$WORK/devdrop.tar.gz"
        tar -C "$WORK/new/app" --strip-components=1 --exclude='devdrop-*/app' -xzf "$WORK/devdrop.tar.gz"
    fi

    local sums file
    sums=$(get "https://nodejs.org/dist/$NODE_LINE/SHASUMS256.txt")
    file=$(awk -v arch="linux-$NODE_ARCH.tar.xz" 'index($2, arch) { print $2 }' <<< "$sums")
    get "https://nodejs.org/dist/$NODE_LINE/$file" -o "$WORK/$file"
    (cd "$WORK" && grep -F "  $file" <<< "$sums" | sha256sum -c --quiet -) || fail "The download of Node.js is damaged." "Try again."
    tar -C "$WORK/new/node" --strip-components=1 -xJf "$WORK/$file"

    [[ -n $OWN_PORT ]] || download_caddy
    (cd "$WORK/new/app" && PATH="$WORK/new/node/bin:$PATH" npm ci --omit=dev --no-audit --no-fund --loglevel=error)
    chown -R root:root "$WORK/new"
    chmod -R u=rwX,go=rX "$WORK/new"
}

download_caddy() {
    get "https://github.com/caddyserver/caddy/releases/download/v$CADDY/caddy_${CADDY}_linux_$CADDY_ARCH.tar.gz" -o "$WORK/caddy.tar.gz"
    echo "$CADDY_SHA512  $WORK/caddy.tar.gz" | sha512sum -c --quiet - || fail "The download of Caddy is damaged." "Try again."
    tar -C "$WORK/new" -xzf "$WORK/caddy.tar.gz" caddy
}

# Changes one setting, and leaves the others and the comments alone.
put() {
    if grep -q "^$1=" "$SETTINGS/devdrop.env"; then sed -i "s|^$1=.*|$1=$2|" "$SETTINGS/devdrop.env"; else echo "$1=$2" >> "$SETTINGS/devdrop.env"; fi
}

settings() {
    local place=https://$ADDRESS${OWN_PORT:+:$OWN_PORT}
    say "Setting it up for $place"
    id devdrop > /dev/null 2>&1 || useradd --system --home-dir "$DATA" --shell /usr/sbin/nologin devdrop
    id devdrop-web > /dev/null 2>&1 || useradd --system --home-dir "$WEB" --shell /usr/sbin/nologin devdrop-web
    install -d -m 755 "$SETTINGS"
    install -d -m 700 -o devdrop -g devdrop "$DATA" "$DATA/uploads" "$DATA/logs"
    install -d -m 700 -o devdrop-web -g devdrop-web "$WEB"

    if [[ ! -f $SETTINGS/devdrop.env ]]; then
        (umask 077 && cat > "$SETTINGS/devdrop.env") << EOF
# After a change: sudo systemctl restart devdrop
# What each one does: https://github.com/KevinSiddhpura/devdrop/blob/main/docs/server.md#settings
DOMAIN=$place
AUTH_TOKEN=$(random)
UPLOAD_TOKEN=$(random)
RANDOM_NAMES=true
MAX_FILE_SIZE=10GB
TRASH_DAYS=30
UPLOAD_DIR=$DATA/uploads
LOG_DIR=$DATA/logs
EOF
    fi
    put DOMAIN "$place"
    put PORT "$PORT"
    if [[ -n $OWN_PORT ]]; then
        put HTTPS true
        put HOST 0.0.0.0
        put TRUST_PROXY 0
    else
        put HTTPS false
        put HOST 127.0.0.1
        put TRUST_PROXY 1
        web_settings
    fi
    services
}

web_settings() {
    # Let's Encrypt only gives certificates for IP addresses that last six days. Caddy renews them by itself.
    local one tls global="" sites=""
    for one in "${ADDRESSES[@]}"; do
        tls=
        if is_ip "$one"; then
            # Who asks for an IP address doesn't say which one
            [[ -n $global ]] || global="default_sni $one"
            is_private "$one" || tls=$'\ttls {\n\t\tissuer acme {\n\t\t\tprofile shortlived\n\t\t}\n\t}\n'
        fi
        sites+="$one {"$'\n'"$tls"$'\t'"reverse_proxy 127.0.0.1:$PORT"$'\n}\n'
    done
    printf '%s\n' "${ADDRESSES[@]}" > "$SETTINGS/addresses"
    cat > "$SETTINGS/Caddyfile" << EOF
# Made by install.sh, which writes it anew at each update.
{
	admin off
	skip_install_trust
	on_demand_tls {
		ask http://127.0.0.1:$PORT/.well-known/devdrop-domain
	}
	$global
}
$sites# A domain that somebody sets for links in the app. DevDrop is asked before a certificate is made.
https:// {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:$PORT
}
EOF
    "$WORK/new/caddy" validate --config "$SETTINGS/Caddyfile" --adapter caddyfile > "$WORK/caddy.log" 2>&1 || { cat "$WORK/caddy.log" >&2; fail "The web server doesn't accept its settings."; }
}

services() {
    local shared="Restart=always
RestartSec=3
NoNewPrivileges=yes
ProtectSystem=strict
ProtectHome=yes
PrivateTmp=yes
PrivateDevices=yes
ProtectKernelTunables=yes
ProtectKernelModules=yes
ProtectControlGroups=yes
RestrictSUIDSGID=yes
RestrictAddressFamilies=AF_INET AF_INET6 AF_UNIX AF_NETLINK"
    cat > /etc/systemd/system/devdrop.service << EOF
[Unit]
Description=DevDrop
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=$HOME_DIR/node/bin/node server.js
WorkingDirectory=$HOME_DIR/app
EnvironmentFile=$SETTINGS/devdrop.env
User=devdrop
ReadWritePaths=$DATA
UMask=0077
CapabilityBoundingSet=
$shared

[Install]
WantedBy=multi-user.target
EOF
    [[ -n $OWN_PORT ]] || cat > /etc/systemd/system/devdrop-web.service << EOF
[Unit]
Description=HTTPS for DevDrop
After=network-online.target devdrop.service
Wants=network-online.target

[Service]
ExecStart=$HOME_DIR/caddy run --config $SETTINGS/Caddyfile --adapter caddyfile
User=devdrop-web
ReadWritePaths=$WEB
Environment=XDG_DATA_HOME=$WEB XDG_CONFIG_HOME=$WEB HOME=$WEB
AmbientCapabilities=CAP_NET_BIND_SERVICE
CapabilityBoundingSet=CAP_NET_BIND_SERVICE
LimitNOFILE=1048576
$shared

[Install]
WantedBy=multi-user.target
EOF
    cat > /usr/local/bin/devdrop << 'EOF'
#!/usr/bin/env bash
# Made by DevDrop's install.sh
set -euo pipefail
[[ $(id -u) == 0 ]] || exec sudo "$0" "$@"
script() { cd /opt/devdrop/app; exec /opt/devdrop/node/bin/node --env-file=/etc/devdrop/devdrop.env "scripts/$1.js" "${@:2}"; }
case ${1:-} in
    connect) script connect ;;
    connections | unlink) script connections "$@" ;;
    update | upgrade) curl -fsSL https://raw.githubusercontent.com/KevinSiddhpura/devdrop/main/install.sh | bash ;;
    log) exec journalctl -u devdrop -u devdrop-web -n "${2:-100}" --no-pager ;;
    *) echo 'sudo devdrop connect       a link that connects one more computer
sudo devdrop connections   all connected computers
sudo devdrop unlink 1      disconnects a computer, by its number or name
sudo devdrop update        the newest version
sudo devdrop log           what went wrong' ;;
esac
EOF
    chmod 755 /usr/local/bin/devdrop
}

start() {
    say "Starting DevDrop"
    mkdir -p "$HOME_DIR"
    rm -rf "$HOME_DIR.old"
    mv "$HOME_DIR" "$HOME_DIR.old"
    mv "$WORK/new" "$HOME_DIR"
    if command -v ufw > /dev/null && [[ $(ufw status) == *"Status: active"* ]]; then ufw allow "${OWN_PORT:-80,443}/tcp" > /dev/null; fi
    local programs=(devdrop devdrop-web) here=("http://127.0.0.1:$PORT/")
    if [[ -n $OWN_PORT ]]; then
        programs=(devdrop)
        here=(--insecure "https://127.0.0.1:$PORT/") # Its own certificate, and it's this very machine
        if [[ -f /etc/systemd/system/devdrop-web.service ]]; then
            systemctl disable --quiet --now devdrop-web
            rm /etc/systemd/system/devdrop-web.service
        fi
    fi
    systemctl daemon-reload
    systemctl enable --quiet "${programs[@]}"
    systemctl restart "${programs[@]}"

    for _ in {1..30}; do
        if curl -fs "${here[@]}" > /dev/null; then rm -rf "$HOME_DIR.old"; return; fi
        sleep 1
    done
    journalctl -u devdrop -n 20 --no-pager >&2 || true
    if [[ -f $HOME_DIR.old/app/server.js ]]; then
        rm -rf "$HOME_DIR" && mv "$HOME_DIR.old" "$HOME_DIR"
        systemctl restart "${programs[@]}"
        fail "The new version doesn't start, so the one before is back."
    fi
    fail "DevDrop doesn't start. Its last messages are above."
}

finish() {
    if [[ -n $OWN_PORT ]]; then
        say "DevDrop is ready"
        /usr/local/bin/devdrop connect
        echo "If your hosting provider has a firewall, allow port $OWN_PORT there."
        echo 'For another computer, run "sudo devdrop connect" again.'
        return
    fi
    say "Getting a certificate for HTTPS"
    local secure="" trust=()
    # Caddy makes its own for an address that's only reachable at home or in an office.
    if is_ip "$ADDRESS" && is_private "$ADDRESS"; then trust=(--cacert "$WEB/caddy/pki/authorities/local/root.crt"); fi
    for _ in {1..45}; do
        if curl -fs --max-time 5 "${trust[@]}" "https://$ADDRESS/" > /dev/null 2>&1; then secure=yes; break; fi
        sleep 2
    done
    if [[ -z $secure ]]; then
        fail "DevDrop is running, but https://$ADDRESS can't be reached yet." \
            "1. Allow ports 80 and 443 in the firewall of your hosting provider. Many have one on their website." \
            "2. If you use a domain, check that it points to this server." \
            "Then run: sudo devdrop connect" \
            "To see what went wrong: sudo devdrop log"
    fi
    say "DevDrop is ready"
    /usr/local/bin/devdrop connect
    echo 'For another computer, run "sudo devdrop connect" again.'
}

main() {
    options "$@"
    check
    choose_address "$GIVEN"
    download
    settings
    start
    finish
}

# Last, so that a download that was cut off does nothing.
main "$@"
