import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import express from "express";
import { pool } from "./db";
import { registerHealthRoutes, runHealthChecks, type HealthProbes } from "./health";

const healthy: HealthProbes = {
  database: async () => 1,
  storage: { configured: () => true, check: async () => 1 },
  emailConfigured: () => true,
};

test.after(() => pool.end());

test("status is ok only when every service is available", async () => {
  assert.equal((await runHealthChecks(healthy)).status, "ok");
  for (const broken of [
    { ...healthy, database: async () => { throw new Error("private-host refused"); } },
    { ...healthy, database: () => new Promise(() => {}) },
    { ...healthy, storage: { ...healthy.storage, check: async () => { throw new Error("denied"); } } },
    { ...healthy, storage: { ...healthy.storage, configured: () => false } },
    { ...healthy, emailConfigured: () => false },
  ]) assert.equal((await runHealthChecks(broken, 20)).status, "problem");
});

test("status page reports problems without exposing details, and shares results", async () => {
  let queries = 0;
  const serve = async (probes: HealthProbes) => {
    const app = express();
    registerHealthRoutes(app, probes);
    const server = createServer(app).listen(0, "127.0.0.1");
    await once(server, "listening");
    return { server, url: `http://127.0.0.1:${(server.address() as any).port}` };
  };
  const good = await serve({ ...healthy, database: async () => { queries++; } });
  const bad = await serve({ ...healthy, database: async () => { throw new Error("private-host refused"); } });
  try {
    const pages = await Promise.all([1, 2, 3].map(() => fetch(`${good.url}/status`)));
    assert.deepEqual(pages.map(page => page.status), [200, 200, 200]);
    assert.match(await pages[0].text(), /All systems running/);
    assert.equal(queries, 1);
    const failed = await fetch(`${bad.url}/status`);
    const html = await failed.text();
    assert.equal(failed.status, 503);
    assert.match(html, /Something needs attention/);
    assert(!html.includes("private-host"));
    assert.equal((await fetch(`${bad.url}/healthz`)).status, 200);
  } finally {
    good.server.close();
    bad.server.close();
  }
});
