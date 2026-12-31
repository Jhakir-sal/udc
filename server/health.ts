import type { Express } from "express";
import { pool } from "./db";
import { isEmailDeliveryConfigured } from "./email";
import { ObjectStorageService } from "./integrations/object-storage/objectStorage";

type State = "ok" | "down" | "not_set_up";
type Check = { name: string; state: State; note: string };
export type HealthProbes = {
  database: () => Promise<unknown>;
  storage: { configured: () => boolean; check: () => Promise<unknown> };
  emailConfigured: () => boolean;
};

const CHECK_TIMEOUT_MS = 5_000;
const CACHE_MS = 10_000;

const liveProbes: HealthProbes = {
  database: () => pool.query("select 1"),
  storage: {
    configured: () => Boolean(process.env.AZURE_STORAGE_CONNECTION_STRING?.trim() || process.env.AZURE_STORAGE_ACCOUNT_URL?.trim()),
    check: () => new ObjectStorageService().checkConnection(),
  },
  emailConfigured: isEmailDeliveryConfigured,
};

async function probe(name: string, run: () => Promise<unknown>, timeoutMs: number): Promise<Check> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([
      run(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timed out")), timeoutMs); }),
    ]);
    return { name, state: "ok", note: "Responding" };
  } catch (error: any) {
    // The page is public, so the reason goes to the server log only.
    console.error(`[Health] ${name} check failed:`, error?.code || error?.name || "error", error?.message || "");
    return { name, state: "down", note: "Not responding" };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function runHealthChecks(probes: HealthProbes, timeoutMs = CHECK_TIMEOUT_MS) {
  const checks: Check[] = [
    { name: "Website", state: "ok", note: "Responding" },
    ...await Promise.all([
      probe("Database", probes.database, timeoutMs),
      probes.storage.configured()
        ? probe("File storage", probes.storage.check, timeoutMs)
        : Promise.resolve<Check>({ name: "File storage", state: "not_set_up", note: "Not set up" }),
    ]),
    // Only the setting is checked: a real test would have to send an email.
    probes.emailConfigured()
      ? { name: "Email", state: "ok", note: "Set up (sending is not tested)" }
      : { name: "Email", state: "not_set_up", note: "Not set up" },
  ];
  return {
    status: checks.every(check => check.state === "ok") ? "ok" as const : "problem" as const,
    revision: process.env.APP_REVISION || "unknown",
    checkedAt: new Date().toISOString(),
    checks,
  };
}

export function renderStatusPage(health: Awaited<ReturnType<typeof runHealthChecks>>) {
  const escape = (value: string) => value.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
  const ok = health.status === "ok";
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex"><meta http-equiv="refresh" content="30"><title>${ok ? "All systems running" : "Something needs attention"} | Steps After Life</title>
<style>
body{margin:0;background:#f3efe4;color:#2c4035;font:16px/1.5 system-ui,sans-serif}
main{max-width:560px;margin:0 auto;padding:64px 22px}
h1{font:500 2.3rem/1.1 Georgia,serif;margin:0 0 28px}
ul{list-style:none;margin:0;padding:0;background:#faf8f1;border:1px solid #d9d5c5}
li{display:flex;justify-content:space-between;gap:16px;padding:16px 20px;border-top:1px solid #e3dfd1}
li:first-child{border-top:0}strong{font-weight:600}
.ok{color:#2f6b45}.down,.not_set_up{color:#963d32;font-weight:600}
p{color:#59665c;font-size:.88rem;margin:18px 0 0}
</style></head><body><main>
<h1>${ok ? "All systems running" : "Something needs attention"}</h1>
<ul>${health.checks.map(check => `<li><strong>${escape(check.name)}</strong><span class="${check.state}">${check.state === "ok" ? "✓" : "✕"} ${escape(check.note)}</span></li>`).join("")}</ul>
<p>Version ${escape(health.revision.slice(0, 7))} · Checked ${escape(health.checkedAt.replace("T", " ").slice(0, 19))} UTC · Refreshes every 30 seconds</p>
</main></body></html>`;
}

export function registerHealthRoutes(app: Express, probes: HealthProbes = liveProbes) {
  // Quick probe for Azure and the deploy workflow. The server only starts
  // listening once startup has finished, so any response means it is ready.
  app.get("/healthz", (_req, res) => {
    res.set("Cache-Control", "no-store");
    res.json({ status: "ok", revision: process.env.APP_REVISION || "unknown" });
  });

  // Visitors share one result for a few seconds, so refreshing the public page
  // cannot flood the database or storage.
  let latest: { at: number; result: ReturnType<typeof runHealthChecks> } | undefined;
  app.get("/status", async (_req, res) => {
    if (!latest || Date.now() - latest.at > CACHE_MS) latest = { at: Date.now(), result: runHealthChecks(probes) };
    const health = await latest.result;
    res.status(health.status === "ok" ? 200 : 503).set({
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    }).type("html").send(renderStatusPage(health));
  });
}
