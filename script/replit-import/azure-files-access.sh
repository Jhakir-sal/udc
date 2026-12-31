#!/usr/bin/env bash
# Runs on your Mac. Creates a one-hour address that lets the Replit Shell add
# files to UDC's private Azure container, and withdraws the access afterwards.
# The address cannot list or delete files. Needs: az, signed in.
set -euo pipefail

RG="${UDC_RG:-UDC-Production}"
ACCOUNT="${UDC_STORAGE:-udcprdeus2app01}"
CONTAINER="${UDC_CONTAINER:-private}"
ROLE="Storage Blob Data Contributor"

die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }
az account show -o none 2>/dev/null || die "Sign in first: az login"

SCOPE="$(az storage account show -g "$RG" -n "$ACCOUNT" --query id -o tsv)"
ME="$(az ad signed-in-user show --query id -o tsv)"
GRANTED=""
finish() {
  local code=$?
  trap - EXIT INT TERM
  if [ -n "$GRANTED" ]; then
    if az role assignment delete --ids "$GRANTED" -o none; then echo "Temporary access removed."
    else echo "Could not remove the temporary role. Run: az role assignment delete --ids $GRANTED" >&2; code=1; fi
  fi
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT TERM

if [ -z "$(az role assignment list --assignee "$ME" --scope "$SCOPE" --include-inherited --query "[?roleDefinitionName=='$ROLE'].id" -o tsv)" ]; then
  echo "Your account needs '$ROLE' on $ACCOUNT for this. It will be removed when this script ends."
  printf 'Grant it to yourself for now? Type yes: '
  read -r answer
  [ "$answer" = "yes" ] || die "Cancelled. Nothing was changed."
  GRANTED="$(az role assignment create --assignee-object-id "$ME" --assignee-principal-type User --role "$ROLE" --scope "$SCOPE" --query id -o tsv)"
fi

echo "Waiting for Azure to accept the access (can take a few minutes)..."
EXPIRY="$(node -e 'console.log(new Date(Date.now() + 3600e3).toISOString().slice(0, 16) + "Z")')"
BASE="https://$ACCOUNT.blob.core.windows.net/$CONTAINER"
SAS=""
for _ in $(seq 1 30); do
  SAS="$(az storage container generate-sas --account-name "$ACCOUNT" --name "$CONTAINER" --permissions rcw --expiry "$EXPIRY" --https-only --as-user --auth-mode login -o tsv 2>/dev/null || true)"
  # Asking for a file that does not exist: 404 means access works, 403 means not yet.
  if [ -n "$SAS" ] && [ "$(printf 'url = "%s/access-check?%s"\n' "$BASE" "$SAS" | curl -s -o /dev/null -I -w '%{http_code}' -K -)" = "404" ]; then break; fi
  SAS=""
  sleep 15
done
[ -n "$SAS" ] || die "Azure did not accept the access in time. Try again in a few minutes."

if command -v pbcopy >/dev/null; then
  printf '%s' "$BASE?$SAS" | pbcopy
  echo "The temporary Azure address is on your clipboard. It works for one hour."
else
  echo "Temporary Azure address (works for one hour):"
  echo "$BASE?$SAS"
fi
echo "Paste it into the Replit Shell when asked. Keep this window open."
printf 'When the Replit copy has finished, press Enter here: '
read -r _
