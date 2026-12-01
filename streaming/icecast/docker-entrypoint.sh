#!/usr/bin/env bash
set -euo pipefail

: "${ICECAST_SOURCE_PASSWORD:?ICECAST_SOURCE_PASSWORD is required}"
: "${ICECAST_RELAY_PASSWORD:?ICECAST_RELAY_PASSWORD is required}"
: "${ICECAST_ADMIN_PASSWORD:?ICECAST_ADMIN_PASSWORD is required}"
ICECAST_ADMIN_USER="${ICECAST_ADMIN_USER:-admin}"
ICECAST_HOSTNAME="${ICECAST_HOSTNAME:-localhost}"
ICECAST_PORT="${ICECAST_PORT:-8000}"

xml() { printf '%s' "$1" | sed -e 's/[&/\]/\\&/g'; }

sed -e "s/@ICECAST_SOURCE_PASSWORD@/$(xml "$ICECAST_SOURCE_PASSWORD")/" \
    -e "s/@ICECAST_RELAY_PASSWORD@/$(xml "$ICECAST_RELAY_PASSWORD")/" \
    -e "s/@ICECAST_ADMIN_USER@/$(xml "$ICECAST_ADMIN_USER")/" \
    -e "s/@ICECAST_ADMIN_PASSWORD@/$(xml "$ICECAST_ADMIN_PASSWORD")/" \
    -e "s/@ICECAST_HOSTNAME@/$(xml "$ICECAST_HOSTNAME")/" \
    -e "s/@ICECAST_PORT@/$(xml "$ICECAST_PORT")/" \
    /etc/icecast2/icecast.xml.template > /etc/icecast2/icecast.xml

chown icecast2:icecast /etc/icecast2/icecast.xml
chmod 640 /etc/icecast2/icecast.xml

exec "$@"
