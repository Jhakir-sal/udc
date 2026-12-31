/**
 * Whether campaigns and bulk messages may reach real people. Fails closed: it
 * needs production mode and the explicit UDC_LIVE_DELIVERY=true setting. Azure
 * reserves WEBSITE_SLOT_NAME, so it cannot be the switch, but a deployment that
 * Azure names as another slot (such as staging) never sends.
 */
export function isProductionDeployment(): boolean {
  const slot = process.env.WEBSITE_SLOT_NAME;
  return process.env.NODE_ENV === "production" &&
    process.env.UDC_LIVE_DELIVERY === "true" &&
    (!slot || slot.toLowerCase() === "production");
}
