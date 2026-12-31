// Runs in the REPLIT Shell. Copies every uploaded file that a database record
// points to from Replit storage straight to Azure, then reads each one back.
//
//   node copy-files-to-azure.mjs            copy files, then list changes since the import
//   node copy-files-to-azure.mjs --changes  only list changes since the import
//
// Asks for two values at hidden prompts: the Replit PRODUCTION connection
// string, and the temporary Azure address from azure-files-access.sh.
// Reads from Replit only. Never overwrites a file in Azure. Safe to run again.
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

const require = createRequire(`${process.cwd()}/package.json`);
const pg = require("pg");

// When the import was saved, and the accounts it merged (import-result.txt).
const IMPORTED_AT = "2026-12-30 19:25:02";
const MERGED_USERS = {
  "3b29d1cc-d198-4b8b-be98-562657182c6c": "f0aefac5-0ce9-40b5-ae77-82391849f429",
  "87912a63-93db-45b1-b526-7c907f9b1945": "82a4b8b8-1259-4a3d-bef3-89136fe207cc",
};
// Records of files that were deliberately deleted.
const SKIP_TABLES = new Set(["heart_plan_deletion_jobs", "sessions"]);
const changesOnly = process.argv.includes("--changes");

const q = name => `"${name.replaceAll('"', '""')}"`;
const fail = message => { throw new Error(message); };
const md5 = data => createHash("md5").update(data).digest("base64");

function promptHidden(question) {
  const muted = new Writable({ write: (_chunk, _enc, done) => done() });
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true });
  process.stdout.write(question);
  return new Promise(resolve => rl.question("", answer => { rl.close(); process.stdout.write("\n"); resolve(answer.trim()); }));
}

function replitStorage() {
  const { Storage } = require("@google-cloud/storage");
  const sidecar = "http://127.0.0.1:1106";
  const storage = new Storage({
    projectId: "",
    credentials: {
      audience: "replit", subject_token_type: "access_token", token_url: `${sidecar}/token`, type: "external_account",
      credential_source: { url: `${sidecar}/credential`, format: { type: "json", subject_token_field_name: "access_token" } },
      universe_domain: "googleapis.com",
    },
  });
  const dir = process.env.PRIVATE_OBJECT_DIR || fail("PRIVATE_OBJECT_DIR is not set. Run this in the Replit Shell of the UDC app.");
  const [bucket, ...prefix] = dir.split("/").filter(Boolean);
  return { bucket: storage.bucket(bucket), prefix: prefix.length ? `${prefix.join("/")}/` : "" };
}

async function columnsOf(client) {
  return (await client.query(`
    SELECT c.relname AS "table", a.attname AS "column", format_type(a.atttypid, a.atttypmod) AS type
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1, a.attnum`)).rows;
}

async function findFiles(client, columns) {
  const files = new Map();
  const odd = [];
  for (const { table, column, type } of columns) {
    if (SKIP_TABLES.has(table) || !/^(text|character varying|json)/.test(type)) continue;
    const from = `FROM public.${q(table)}`, value = `${q(column)}::text`;
    for (const { v } of (await client.query(`SELECT DISTINCT ${value} AS v ${from} WHERE ${value} LIKE '%/objects/%'`)).rows) {
      for (const [path] of v.matchAll(/\/objects\/[A-Za-z0-9_\-./]*[A-Za-z0-9_-]/g)) {
        if (!files.has(path)) files.set(path, new Set());
        files.get(path).add(`${table}.${column}`);
      }
    }
    const count = async where => Number((await client.query(`SELECT count(*) AS n ${from} WHERE ${where}`)).rows[0].n);
    const hosted = await count(`${value} ~* 'storage\\.googleapis\\.com|replit\\.(app|dev)|repl\\.co'`);
    if (hosted) odd.push(`${table}.${column}: ${hosted} row(s) contain a Replit web address`);
    if (/object_path$/.test(column)) {
      const other = await count(`${value} <> '' AND ${value} NOT LIKE '/objects/%'`);
      if (other) odd.push(`${table}.${column}: ${other} file path(s) in an unexpected format`);
    }
  }
  return { files, odd };
}

function translateAcl(raw) {
  if (!raw) return null;
  const policy = JSON.parse(raw);
  if (MERGED_USERS[policy.owner]) policy.owner = MERGED_USERS[policy.owner];
  return JSON.stringify(policy);
}

async function copyFiles(files, container) {
  const { bucket, prefix } = replitStorage();
  const address = name => {
    const url = new URL(container);
    url.pathname = `${url.pathname.replace(/\/$/, "")}/${name.split("/").map(encodeURIComponent).join("/")}`;
    return url;
  };
  const headers = { "x-ms-version": "2021-12-02" };
  const problems = [];
  let copied = 0, present = 0, bytes = 0;
  for (const [path, sources] of files) {
    const label = `${path} (${[...sources].join(", ")})`;
    try {
      const name = path.slice("/objects/".length);
      if (name.split("/").some(part => !part || part === "." || part === "..")) fail("unsafe path");
      const file = bucket.file(prefix + name);
      if (!(await file.exists())[0]) fail("missing from Replit storage");
      const [metadata] = await file.getMetadata();
      const [data] = await file.download();
      if (Number(metadata.size) !== data.length || (metadata.md5Hash && metadata.md5Hash !== md5(data))) fail("download did not match Replit's checksum");
      const acl = translateAcl(metadata.metadata?.["custom:aclPolicy"]);
      const type = metadata.contentType || "application/octet-stream";

      const put = await fetch(address(name), {
        method: "PUT", body: data,
        headers: {
          ...headers, "x-ms-blob-type": "BlockBlob", "If-None-Match": "*", "Content-MD5": md5(data),
          "x-ms-blob-content-md5": md5(data), "x-ms-blob-content-type": type, "x-ms-blob-cache-control": "private, no-store",
          ...(acl ? { "x-ms-meta-aclpolicy": acl } : {}),
        },
      });
      const code = put.headers.get("x-ms-error-code");
      if (!put.ok && code !== "BlobAlreadyExists") fail(`Azure refused the upload (${put.status} ${code || ""})`);

      const back = await fetch(address(name), { headers });
      if (!back.ok) fail(`could not read it back from Azure (${back.status})`);
      const stored = Buffer.from(await back.arrayBuffer());
      if (!stored.equals(data)) fail(put.ok ? "the Azure copy differs" : "a different file is already in Azure; left alone");
      if (put.ok && (back.headers.get("content-type") !== type || (back.headers.get("x-ms-meta-aclpolicy") || null) !== acl)) fail("file type or permissions were not kept");
      if (put.ok) copied++; else present++;
      bytes += data.length;
      console.log(`  ${put.ok ? "copied " : "already"} ${label}, ${data.length} bytes${acl ? "" : ", no permission record"}`);
    } catch (error) {
      problems.push(label);
      console.log(`  PROBLEM ${label}: ${error.message}`);
    }
  }
  console.log(`\n${copied} copied, ${present} already in Azure, ${problems.length} with problems, ${bytes} bytes checked`);
  try {
    const [all] = await bucket.getFiles({ prefix });
    const linked = new Set([...files.keys()].map(p => prefix + p.slice("/objects/".length)));
    const extra = all.filter(f => !f.name.endsWith("/") && !linked.has(f.name)).length;
    console.log(`Files in Replit storage that no record points to (not copied): ${extra}`);
  } catch { console.log("Could not list Replit storage to look for unlinked files."); }
  return problems.length;
}

async function listChanges(client, columns) {
  console.log(`\nChanged in Replit since the import (${IMPORTED_AT} UTC)`);
  let any = false;
  for (const { table, column, type } of columns) {
    if (table === "sessions" || !/^timestamp/.test(type) || /expir|lease|retry|next_/.test(column)) continue;
    const n = Number((await client.query(`SELECT count(*) AS n FROM public.${q(table)} WHERE ${q(column)} > $1::timestamp AND ${q(column)} <= now() + interval '1 minute'`, [IMPORTED_AT])).rows[0].n);
    if (n) { any = true; console.log(`  ${table}.${column}: ${n}`); }
  }
  if (!any) console.log("  nothing");
}

let client;
try {
  const connectionString = process.env.SOURCE_DATABASE_URL || await promptHidden("Replit PRODUCTION connection string (hidden): ");
  if (!connectionString) fail("No connection string supplied");
  const container = changesOnly ? "" : process.env.AZURE_CONTAINER_URL || await promptHidden("Temporary Azure address (hidden): ");
  if (!changesOnly && !/^https?:\/\/[^/]+\/.+\?.*sig=/.test(container)) fail("That is not the address printed by azure-files-access.sh");
  client = new pg.Client({ connectionString });
  client.on("error", () => {});
  await client.connect();
  await client.query("SET timezone = 'UTC'");
  await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const columns = await columnsOf(client);
  if (!changesOnly) {
    const { files, odd } = await findFiles(client, columns);
    console.log(`${files.size} linked files found`);
    if (await copyFiles(files, container)) process.exitCode = 1;
    console.log("\nLinks that would need changing in the database");
    console.log(odd.length ? odd.map(line => `  ${line}`).join("\n") : "  none");
  }
  await listChanges(client, columns);
} catch (error) {
  console.error(`STOPPED: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client?.end().catch(() => {});
}
