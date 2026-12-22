#!/bin/sh
# Nerdvark Hub server setup for Ubuntu with Docker Engine and the Docker Compose plugin.
# Usage:
#   sudo ./deploy.sh hub.example.com    first run: creates .env from .env.example
#   sudo ./deploy.sh                    later run: uses the existing .env
# The script never prints secret values.
set -eu

here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
cd "$here"

tmp=""
cleanup() {
  if [ -n "$tmp" ] && [ -f "$tmp" ]; then
    rm -f "$tmp"
  fi
}
trap cleanup 0 1 2 15

die() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

need_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "Required command not found: $1"
}

env_value() {
  awk -v key="$1" '
    index($0, key "=") == 1 {
      value = substr($0, length(key) + 2)
    }
    END { print value }
  ' .env
}

set_env() {
  key=$1
  value=$2
  tmp=".env.tmp.$$"
  awk -v key="$key" -v value="$value" '
    index($0, key "=") == 1 {
      print key "=" value
      found = 1
      next
    }
    { print }
    END {
      if (!found) print key "=" value
    }
  ' .env > "$tmp"
  chmod 600 "$tmp"
  mv "$tmp" .env
  tmp=""
}

own_env_file() {
  if [ -n "${SUDO_USER:-}" ] && [ "$SUDO_USER" != "root" ] && id "$SUDO_USER" >/dev/null 2>&1; then
    chown "$SUDO_USER" .env 2>/dev/null || true
  fi
}

generate_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 24
  else
    od -An -N24 -tx1 /dev/urandom | tr -d ' \n'
  fi
}

usage() {
  printf 'Usage: %s [hub-domain]\n' "$0"
  printf 'Example: sudo %s hub.example.com\n' "$0"
}

case "${1:-}" in
  -h|--help)
    usage
    exit 0
    ;;
esac

if [ "$#" -gt 1 ]; then
  usage >&2
  exit 1
fi

domain=${1:-}
if [ -n "$domain" ]; then
  case "$domain" in
    *://*|*/*|*" "*)
      die "Give only the Hub domain, for example hub.example.com (no https:// or path)."
      ;;
  esac
  printf '%s\n' "$domain" | grep -Eq '^[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]*[A-Za-z0-9])?)+$' || die "Hub domain must look like hub.example.com."
fi

need_cmd docker
need_cmd curl
need_cmd awk
need_cmd grep
need_cmd chmod
need_cmd od
need_cmd tr

docker info >/dev/null 2>&1 || die "Cannot reach the Docker daemon. Run this script with sudo, or add your user to the docker group."
docker compose version >/dev/null 2>&1 || die "Docker Compose v2 (the 'docker compose' plugin) is required."

umask 077
if [ ! -f .env ]; then
  [ -f .env.example ] || die ".env.example is not in $here."
  [ -n "$domain" ] || die ".env is missing. Run: sudo $0 hub.example.com"
  cp .env.example .env
  chmod 600 .env
  set_env HUB_DOMAIN "$domain"
  set_env HUB_ORIGIN "https://$domain"
  set_env RP_ID "$domain"
else
  chmod 600 .env 2>/dev/null || die "Cannot set permissions on $here/.env. Check ownership and run with sudo if needed."
  if [ -n "$domain" ]; then
    current_domain=$(env_value HUB_DOMAIN)
    if [ "$current_domain" != "$domain" ]; then
      if [ -z "$current_domain" ] || [ "$current_domain" = "hub.example.com" ]; then
        set_env HUB_DOMAIN "$domain"
        set_env HUB_ORIGIN "https://$domain"
        set_env RP_ID "$domain"
      else
        die ".env already sets HUB_DOMAIN=$current_domain, not $domain. Edit .env directly if you want to change the domain."
      fi
    fi
  fi
fi

hub_domain=$(env_value HUB_DOMAIN)
hub_origin=$(env_value HUB_ORIGIN)
rp_id=$(env_value RP_ID)
[ -n "$hub_domain" ] || die "HUB_DOMAIN is missing in .env."
[ "$hub_domain" != "hub.example.com" ] || die "HUB_DOMAIN in .env is still the placeholder hub.example.com. Run: sudo $0 hub.example.com"
[ -n "$hub_origin" ] || die "HUB_ORIGIN is missing in .env."
case "$hub_origin" in
  https://*) ;;
  *) die "HUB_ORIGIN must start with https:// and match https://$hub_domain." ;;
esac
[ "$hub_origin" = "https://$hub_domain" ] || die "HUB_ORIGIN must be exactly https://$hub_domain (no trailing slash)."
[ "$rp_id" = "$hub_domain" ] || die "RP_ID must be $hub_domain (the hostname only)."

owner_code=$(env_value NERDVARK_OWNER_SETUP_CODE)
owner_codes_alias=$(env_value NERDVARK_OWNER_SETUP_CODES)
generated_code=0
case "$owner_code" in
  ""|replace-with-a-long-random-setup-code)
    if [ -z "$owner_codes_alias" ]; then
      new_code=$(generate_secret)
      [ "${#new_code}" -ge 32 ] || die "Could not generate a random owner setup code."
      set_env NERDVARK_OWNER_SETUP_CODE "$new_code"
      new_code=""
      generated_code=1
    fi
    ;;
esac

own_env_file

docker compose config -q >/dev/null 2>&1 || die "Docker Compose could not read $here/.env or docker-compose.yml. Run 'docker compose config -q' in $here to see the error."

printf 'Pulling images and starting Nerdvark Hub for %s ...\n' "$hub_domain"
docker compose pull
docker compose up -d --remove-orphans

url="https://$hub_domain/healthz"
printf 'Waiting for %s ...\n' "$url"
attempt=1
max_attempts=60
while :; do
  if body=$(curl -fsS --max-time 5 "$url" 2>/dev/null) && printf '%s' "$body" | grep -q '"ok":true'; then
    break
  fi
  if [ "$attempt" -ge "$max_attempts" ]; then
    printf 'Error: %s did not return {"ok":true} after %s attempts.\n' "$url" "$max_attempts" >&2
    printf 'Check the DNS record and ports 80 and 443, then run in %s:\n  docker compose ps\n  docker compose logs --tail=50 caddy hub\n' "$here" >&2
    exit 1
  fi
  attempt=$((attempt + 1))
  sleep 2
done

printf '\nHub is healthy: %s\n' "$url"
if [ "$generated_code" -eq 1 ]; then
  printf 'A new random owner setup code was written to %s/.env (value hidden).\n' "$here"
fi

cat <<EOF

Next steps (do not paste secrets into chat or logs):
1. Read the owner setup code on the server:
   grep '^NERDVARK_OWNER_SETUP_CODE=' "$here/.env"
2. Open https://$hub_domain, choose "Create account", paste the code in "Owner setup code", and create the account with a passkey.
3. Open https://$hub_domain/admin and confirm the owner admin page loads.
4. Create a normal account without the code. Confirm https://$hub_domain/admin returns 403 and there is no Owner admin button.
5. Clear the setup code in .env, then restart the Hub from $here:
   sed -i 's/^NERDVARK_OWNER_SETUP_CODE=.*/NERDVARK_OWNER_SETUP_CODE=/' "$here/.env"
   docker compose up -d --force-recreate hub
6. Test a backup from $here:
   docker compose exec hub npm run backup
   docker compose exec hub ls -lh /app/data/backups
EOF
