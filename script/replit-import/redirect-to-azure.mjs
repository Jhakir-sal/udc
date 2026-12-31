// Replaces the published Replit app. Sends every old saludc.replit.app link
// (unsubscribe, sign-in, invitations) to the same page on the Azure site.
// It has no database access and sends nothing. 307 keeps form submissions intact.
import { createServer } from "node:http";

const SITE = "https://app.stepsafterlife.com";

createServer((req, res) => {
  const path = req.url?.startsWith("/") ? req.url : "/";
  res.writeHead(307, { Location: SITE + path, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" });
  res.end();
}).listen(Number(process.env.PORT || 5000), "0.0.0.0");
