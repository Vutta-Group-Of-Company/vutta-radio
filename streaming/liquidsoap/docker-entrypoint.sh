#!/usr/bin/env bash
# Generates liquidsoap secrets.liq from environment variables at container
# start, then execs liquidsoap. Never logs or echoes the passwords.
set -euo pipefail

: "${ICECAST_HOST:?ICECAST_HOST is required}"
: "${ICECAST_PORT:?ICECAST_PORT is required}"
: "${ICECAST_SOURCE_PASSWORD:?ICECAST_SOURCE_PASSWORD is required}"
: "${HARBOR_PASSWORD:?HARBOR_PASSWORD is required}"
ROTATION_MODE="${LIQUIDSOAP_MODE:-random}"

cat > /etc/liquidsoap/secrets.liq <<EOF
icecast_host = "${ICECAST_HOST}"
icecast_port = ${ICECAST_PORT}
icecast_source_password = "${ICECAST_SOURCE_PASSWORD}"
harbor_password = "${HARBOR_PASSWORD}"
rotation_mode = "${ROTATION_MODE}"
EOF
chmod 600 /etc/liquidsoap/secrets.liq

exec liquidsoap /etc/liquidsoap/liquidsoap.liq
