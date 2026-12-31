#!/usr/bin/env bash
# Runs on your Mac. Gives the Azure app its RingCentral credentials, stored in
# Key Vault. Values are typed at hidden prompts and never shown or logged.
# Saving the settings restarts the app. Needs: az, signed in.
set -euo pipefail

RG="${UDC_RG:-UDC-Production}"
APP="${UDC_APP:-udc-prd-eus2-web01}"
VAULT="${UDC_VAULT:-udc-prd-eus2-kv01}"

die() { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }
az account show -o none 2>/dev/null || die "Sign in first: az login"

echo "RingCentral settings already in Azure:"
az webapp config appsettings list -g "$RG" -n "$APP" --query "[?starts_with(name, 'RINGCENTRAL_')].name" -o tsv | sed 's/^/  /'
printf 'Add or replace them now? Type yes: '
read -r answer
[ "$answer" = "yes" ] || die "Cancelled. Nothing was changed."

ask() {
  printf '%s (hidden): ' "$1" >&2
  read -rs REPLY
  echo >&2
  [ -n "$REPLY" ] || die "$1 is empty. Nothing was changed."
}
ask RINGCENTRAL_CLIENT_ID; CLIENT_ID="$REPLY"
ask RINGCENTRAL_CLIENT_SECRET; CLIENT_SECRET="$REPLY"
ask RINGCENTRAL_JWT_TOKEN; JWT="$REPLY"
ask RINGCENTRAL_PHONE_NUMBER; PHONE="$REPLY"

APP_IDENTITY="$(az webapp identity show -g "$RG" -n "$APP" --query principalId -o tsv)"
VAULT_ID="$(az keyvault show -n "$VAULT" --query id -o tsv)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

store() {
  local secret="$1" role="Key Vault Secrets User" scope="$VAULT_ID/secrets/$1"
  (umask 077; printf '%s' "$2" > "$WORK/value")
  az keyvault secret set --vault-name "$VAULT" -n "$secret" --file "$WORK/value" -o none
  rm -f "$WORK/value"
  if [ -z "$(az role assignment list --assignee "$APP_IDENTITY" --scope "$scope" --include-inherited --query "[?roleDefinitionName=='$role'].id" -o tsv)" ]; then
    az role assignment create --assignee-object-id "$APP_IDENTITY" --assignee-principal-type ServicePrincipal --role "$role" --scope "$scope" -o none
  fi
  echo "  saved $secret"
}
store ringcentral-client-id "$CLIENT_ID"
store ringcentral-client-secret "$CLIENT_SECRET"
store ringcentral-jwt-token "$JWT"
store ringcentral-phone-number "$PHONE"

echo "Giving Azure two minutes to apply the permissions..."
sleep 120
ref() { printf '@Microsoft.KeyVault(SecretUri=https://%s.vault.azure.net/secrets/%s)' "$VAULT" "$1"; }
az webapp config appsettings set -g "$RG" -n "$APP" -o none --settings \
  "RINGCENTRAL_ENVIRONMENT=production" \
  "RINGCENTRAL_CLIENT_ID=$(ref ringcentral-client-id)" \
  "RINGCENTRAL_CLIENT_SECRET=$(ref ringcentral-client-secret)" \
  "RINGCENTRAL_JWT_TOKEN=$(ref ringcentral-jwt-token)" \
  "RINGCENTRAL_PHONE_NUMBER=$(ref ringcentral-phone-number)"

echo "Checking that the app can read them..."
SITE_ID="$(az webapp show -g "$RG" -n "$APP" --query id -o tsv)"
READY=""
for _ in 1 2 3 4 5 6 7 8 9 10; do
  READY="$(az rest --method get --uri "https://management.azure.com$SITE_ID/config/configreferences/appsettings?api-version=2022-03-01" \
    --query "length(value[?starts_with(name, 'RINGCENTRAL_') && properties.status=='Resolved'])" -o tsv 2>/dev/null || true)"
  if [ "$READY" = "4" ]; then break; fi
  sleep 15
done
if [ "$READY" = "4" ]; then
  echo "Done. The app is restarting; wait two minutes, then request the phone code again."
else
  die "The settings are saved, but Azure has not confirmed the app can read them (${READY:-0} of 4). Restart with: az webapp restart -g $RG -n $APP"
fi
