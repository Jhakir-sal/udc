#!/usr/bin/env bash
# Imports the Replit production data into the private Azure database.
#
#   bash script/replit-import/azure-import.sh             rehearse, ask, then import
#   bash script/replit-import/azure-import.sh --cleanup   only remove leftovers
#
# Needs: az (signed in to the UDC subscription), node 22+, npm install done.
# The database has no public access, so this creates a small temporary VM in the
# UDC network, reachable by SSH from this computer's address only, and tunnels
# through it. The VM and its network pieces are deleted when the script ends.
set -euo pipefail

RG="${UDC_RG:-UDC-Production}"
APP="${UDC_APP:-udc-prd-eus2-web01}"
VNET="${UDC_VNET:-udc-prd-eus2-vnet01}"
VM_SIZE="${UDC_VM_SIZE:-Standard_B1s}"
SUBNET_RANGE="${UDC_IMPORT_SUBNET:-10.231.250.0/28}"
PORT="${UDC_TUNNEL_PORT:-55432}"
NAME=udc-import-tmp
HERE="$(cd "$(dirname "$0")" && pwd)"

say() { printf '\n%s\n' "$*"; }
die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }

remove_azure_pieces() {
  local failed=0
  if [ -n "$(az vm list -g "$RG" --query "[?name=='$NAME'].id" -o tsv)" ]; then
    az vm delete -g "$RG" -n "$NAME" --yes -o none || failed=1
  fi
  if [ -n "$(az network nic list -g "$RG" --query "[?name=='${NAME}VMNic'].id" -o tsv)" ]; then
    az network nic delete -g "$RG" -n "${NAME}VMNic" -o none || failed=1
  fi
  if [ -n "$(az network public-ip list -g "$RG" --query "[?name=='$NAME-ip'].id" -o tsv)" ]; then
    az network public-ip delete -g "$RG" -n "$NAME-ip" -o none || failed=1
  fi
  if [ -n "$(az network vnet subnet list -g "$RG" --vnet-name "$VNET" --query "[?name=='$NAME'].id" -o tsv)" ]; then
    az network vnet subnet delete -g "$RG" --vnet-name "$VNET" -n "$NAME" -o none || failed=1
  fi
  if [ -n "$(az network nsg list -g "$RG" --query "[?name=='$NAME-nsg'].id" -o tsv)" ]; then
    az network nsg delete -g "$RG" -n "$NAME-nsg" -o none || failed=1
  fi
  return $failed
}

WORK="" TUNNEL="" APP_STOPPED="" CREATED=""
finish() {
  local code=$?
  trap - EXIT INT TERM
  set +e
  if [ -n "$TUNNEL" ]; then kill "$TUNNEL" 2>/dev/null; fi
  if [ -n "$APP_STOPPED" ]; then
    say "Starting the app again..."
    az webapp start -g "$RG" -n "$APP" -o none || echo "Could not start it. Run: az webapp start -g $RG -n $APP" >&2
  fi
  if [ -n "$CREATED" ]; then
    say "Removing the temporary VM..."
    if remove_azure_pieces; then echo "Removed."; else
      echo "Some pieces remain and may cost money. Run: bash $0 --cleanup" >&2
      if [ "$code" -eq 0 ]; then code=1; fi
    fi
  fi
  if [ -n "$WORK" ]; then rm -rf "$WORK"; fi
  exit "$code"
}

command -v az >/dev/null || die "Install the Azure CLI first: brew install azure-cli"
command -v node >/dev/null || die "node is not installed"
az account show -o none 2>/dev/null || die "Sign in first: az login"

if [ "${1:-}" = "--cleanup" ]; then
  remove_azure_pieces || die "Some pieces could not be removed"
  echo "Nothing temporary remains."
  exit 0
fi
[ $# -eq 0 ] || die "Unknown option: $1"

[ "$(az webapp show -g "$RG" -n "$APP" --query tags.application -o tsv)" = "udc" ] || die "$APP is not tagged as the UDC app"
MY_IP="$(curl -fsS --max-time 15 https://api.ipify.org)"
[[ "$MY_IP" =~ ^[0-9]+\.[0-9]+\.[0-9]+\.[0-9]+$ ]] || die "Could not find this computer's public IPv4 address"

say "Subscription: $(az account show --query name -o tsv)"
echo "Resource group: $RG"
echo "Will create a temporary $VM_SIZE VM ($NAME), reachable by SSH only from $MY_IP."
printf 'Continue? Type yes: '
read -r answer
[ "$answer" = "yes" ] || die "Cancelled. Nothing was created."

# The app's DATABASE_URL setting points at a Key Vault secret.
setting="$(az webapp config appsettings list -g "$RG" -n "$APP" --query "[?name=='DATABASE_URL'].value | [0]" -o tsv)"
if [[ "$setting" =~ SecretUri=([^\;\)]+) ]]; then
  TARGET="$(az keyvault secret show --id "${BASH_REMATCH[1]%/}" --query value -o tsv)"
elif [[ "$setting" =~ VaultName=([^\;\)]+)\;SecretName=([^\;\)]+) ]]; then
  TARGET="$(az keyvault secret show --vault-name "${BASH_REMATCH[1]}" -n "${BASH_REMATCH[2]}" --query value -o tsv)"
else
  TARGET="$setting"
fi
DB_HOST="$(TARGET="$TARGET" node -e 'try { console.log(new URL(process.env.TARGET).hostname) } catch {}')"
[[ "$DB_HOST" == *.postgres.database.azure.com ]] || die "The app's DATABASE_URL is not an Azure PostgreSQL address"

printf 'Replit PRODUCTION connection string (hidden): '
read -rs SOURCE
echo
[ -n "$SOURCE" ] || die "No connection string supplied"

trap finish EXIT
trap 'exit 130' INT TERM
WORK="$(mktemp -d)"
ssh-keygen -q -t ed25519 -N "" -f "$WORK/key"
CREATED=1

say "Creating the temporary VM (a few minutes)..."
az network nsg create -g "$RG" -n "$NAME-nsg" --tags application=udc purpose=temporary-import -o none
az network nsg rule create -g "$RG" --nsg-name "$NAME-nsg" -n ssh --priority 100 --access Allow --direction Inbound \
  --protocol Tcp --source-address-prefixes "$MY_IP/32" --destination-port-ranges 22 -o none
az network vnet subnet create -g "$RG" --vnet-name "$VNET" -n "$NAME" --address-prefixes "$SUBNET_RANGE" \
  --network-security-group "$NAME-nsg" -o none
az vm create -g "$RG" -n "$NAME" --image Ubuntu2404 --size "$VM_SIZE" --admin-username importer \
  --ssh-key-values "$WORK/key.pub" --vnet-name "$VNET" --subnet "$NAME" --nsg "" \
  --public-ip-address "$NAME-ip" --public-ip-sku Standard --os-disk-delete-option Delete --nic-delete-option Delete \
  --tags application=udc purpose=temporary-import -o none
VM_IP="$(az network public-ip show -g "$RG" -n "$NAME-ip" --query ipAddress -o tsv)"

say "Opening the private connection..."
for attempt in 1 2 3 4 5 6 7 8 9 10 11 12; do
  ssh -N -i "$WORK/key" -o IdentitiesOnly=yes -o StrictHostKeyChecking=accept-new -o UserKnownHostsFile="$WORK/known_hosts" \
    -o ConnectTimeout=10 -o ExitOnForwardFailure=yes -o ServerAliveInterval=20 \
    -L "127.0.0.1:$PORT:$DB_HOST:5432" "importer@$VM_IP" 2>"$WORK/ssh.log" &
  TUNNEL=$!
  for _ in 1 2 3 4 5 6 7 8 9 10 11 12; do
    sleep 1
    kill -0 "$TUNNEL" 2>/dev/null || break
    if nc -z 127.0.0.1 "$PORT" 2>/dev/null; then break 2; fi
  done
  kill "$TUNNEL" 2>/dev/null || true
  wait "$TUNNEL" 2>/dev/null || true
  TUNNEL=""
  [ "$attempt" -lt 12 ] || { cat "$WORK/ssh.log" >&2; die "Could not connect to the temporary VM"; }
  sleep 5
done

import() {
  SOURCE_DATABASE_URL="$SOURCE" TARGET_DATABASE_URL="$TARGET" TARGET_TUNNEL_PORT="$PORT" node "$HERE/import.mjs" "$@" 2>&1 | tee -a "$HERE/import-result.txt"
}
: > "$HERE/import-result.txt"

say "REHEARSAL (nothing is kept)"
import || die "The rehearsal failed. See the message above."

say "The rehearsal passed. The real import stops the app for a few minutes."
echo "If the Replit app is still taking sign-ups, stop it before continuing."
printf 'Type IMPORT to keep the data, or anything else to finish here: '
read -r answer
if [ "$answer" != "IMPORT" ]; then
  echo "Finished without importing."
  exit 0
fi

echo "Azure backup point just before the import (UTC): $(date -u +%Y-%m-%dT%H:%M:%SZ)" | tee -a "$HERE/import-result.txt"
APP_STOPPED=1
az webapp stop -g "$RG" -n "$APP" -o none
echo "App stopped. Waiting for it to disconnect..."
sleep 60
import --commit || die "The import did not finish. See the message above."
