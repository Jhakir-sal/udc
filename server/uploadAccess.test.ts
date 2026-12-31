import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { test, type TestContext } from "node:test";
import express, { type Express, type RequestHandler } from "express";
import { registerObjectStorageRoutes } from "./integrations/object-storage/routes";
import { registerPartnerUploadRoute } from "./partnerUpload";

async function serve(t: TestContext, setup: (app: Express) => void): Promise<string> {
  const app = express();
  app.use(express.json());
  setup(app);
  const server = app.listen(0, "127.0.0.1");
  await new Promise((resolve) => server.once("listening", resolve));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}

function partnerStorage() {
  const saved: Array<{ path: string; bytes: number; type: string }> = [];
  return {
    saved,
    allocatePrivateObjectEntityPath: (directory: string) => `/objects/${directory}/id-${saved.length}`,
    writeObjectEntity: async (path: string, data: Buffer, type: string) => { saved.push({ path, bytes: data.length, type }); },
  };
}

const pdf = Buffer.from("%PDF-1.7\nsynthetic");
const send = (base: string, body: BodyInit, type = "application/pdf") =>
  fetch(`${base}/api/blockchain/upload`, { method: "POST", headers: { "Content-Type": type }, body });

test("upload addresses are refused without sign-in", async (t) => {
  const deny: RequestHandler = (_req, res) => { res.status(401).json({ message: "Unauthorized" }); };
  const base = await serve(t, (app) => registerObjectStorageRoutes(app, deny));
  const response = await fetch(`${base}/api/uploads/request-url`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "a.pdf" }),
  });
  assert.equal(response.status, 401);
  assert.equal("uploadURL" in await response.json(), false);
});

test("signed-in callers reach the upload address handler", async (t) => {
  const base = await serve(t, (app) => registerObjectStorageRoutes(app, (_req, _res, next) => next()));
  const response = await fetch(`${base}/api/uploads/request-url`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: "{}",
  });
  assert.equal(response.status, 400);
});

test("partner documents are stored privately without exposing a storage address", async (t) => {
  const storage = partnerStorage();
  const base = await serve(t, (app) => registerPartnerUploadRoute(app, storage));
  const response = await send(base, pdf);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { objectPath: "/objects/partner-uploads/id-0" });
  assert.deepEqual(storage.saved, [{ path: "/objects/partner-uploads/id-0", bytes: pdf.length, type: "application/pdf" }]);
});

test("partner uploads reject wrong types, disguised files and oversized files", async (t) => {
  const storage = partnerStorage();
  const base = await serve(t, (app) => registerPartnerUploadRoute(app, storage));
  assert.equal((await send(base, "<script>", "text/html")).status, 400);
  assert.equal((await send(base, "<script>")).status, 400);
  assert.equal((await send(base, Buffer.concat([pdf, Buffer.alloc(20 * 1024 * 1024)]))).status, 413);
  assert.equal(storage.saved.length, 0);
});

test("partner uploads are limited per caller and recover after the window", async (t) => {
  let time = 1_000;
  const base = await serve(t, (app) => registerPartnerUploadRoute(app, partnerStorage(), () => time));
  for (let i = 0; i < 10; i++) assert.equal((await send(base, pdf)).status, 201);
  const blocked = await send(base, pdf);
  assert.equal(blocked.status, 429);
  assert.equal(blocked.headers.get("retry-after"), "900");
  time += 15 * 60 * 1000;
  assert.equal((await send(base, pdf)).status, 201);
});
