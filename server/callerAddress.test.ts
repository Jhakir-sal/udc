import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test } from "node:test";
import express from "express";
import { createPasswordLoginHandler } from "./auth/passwordLogin";
import { normalizeForwardedAddress, withoutPort } from "./callerAddress";

test("ports are removed from IPv4 and IPv6 addresses only", () => {
  assert.equal(withoutPort("203.0.113.7:51234"), "203.0.113.7");
  assert.equal(withoutPort("203.0.113.7"), "203.0.113.7");
  assert.equal(withoutPort("[2001:db8::1]:443"), "2001:db8::1");
  assert.equal(withoutPort("2001:db8::1"), "2001:db8::1");
});

test("wrong passwords are limited even when every attempt uses a new port", async (t) => {
  const app = express();
  app.set("trust proxy", 1);
  app.use(normalizeForwardedAddress, express.json());
  app.post("/login", createPasswordLoginHandler({ getUserByEmail: async () => undefined }));
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });

  const attempt = async (forwardedFor: string) => (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/login`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Forwarded-For": forwardedFor },
    body: JSON.stringify({ email: "port-test@example.test", password: "wrong" }),
  })).status;

  // The first entry is whatever the caller claims; only the last is Azure's.
  for (let i = 0; i < 10; i++) assert.equal(await attempt(`198.51.100.${i}, 203.0.113.7:${50000 + i}`), 401);
  assert.equal(await attempt("198.51.100.99, 203.0.113.7:50999"), 429);
  assert.equal(await attempt("203.0.113.8:50000"), 401);
});
