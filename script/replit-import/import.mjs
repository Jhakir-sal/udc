// Copies the Replit production database into the Azure database.
//
//   node script/replit-import/import.mjs            rehearsal: imports, verifies, then undoes everything
//   node script/replit-import/import.mjs --commit   the same, but keeps the result
//
// Normally started by azure-import.sh, which opens the private connection.
// SOURCE_DATABASE_URL  Replit production (asked for at a hidden prompt if unset)
// TARGET_DATABASE_URL  Azure database
// TARGET_TUNNEL_PORT   optional local port that forwards to the Azure server;
//                      TLS is still verified against the real server name
//
// Everything happens in one transaction, so a failure leaves Azure unchanged.
// Output contains table names, counts and row IDs only.
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import pg from "pg";

const commit = process.argv.includes("--commit");
const REMINDER_HOLD_DAYS = 14;

// Login sessions belong to the old site; everyone signs in again.
const SKIP = new Set(["sessions"]);
// One-row configuration: the Replit row replaces a default row in Azure.
const REPLACE = new Set(["orsa_email_warmup_settings", "orsa_email_campaign_compliance"]);
// If Azure already has the same person or company, keep the Azure row and point
// the imported data at it.
const MERGE = { users: "email", company_directory: "official_domain" };
// Columns that hold a user ID without a foreign key. Older user IDs are plain
// numbers, so they are only replaced in columns like these.
const USER_COLUMN = /(^|_)(user|admin|actor)_id$|_by$|_user_id$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const q = name => `"${name.replaceAll('"', '""')}"`;
const fail = message => { throw new Error(message); };

function promptHidden(question) {
  const muted = new Writable({ write: (_chunk, _enc, done) => done() });
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true });
  process.stdout.write(question);
  return new Promise(resolve => rl.question("", answer => { rl.close(); process.stdout.write("\n"); resolve(answer.trim()); }));
}

function targetConfig() {
  const connectionString = process.env.TARGET_DATABASE_URL || fail("TARGET_DATABASE_URL is not set");
  const port = process.env.TARGET_TUNNEL_PORT;
  if (!port) return { connectionString };
  const url = new URL(connectionString);
  return {
    host: "127.0.0.1", port: Number(port), database: decodeURIComponent(url.pathname.slice(1)),
    user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
    ssl: { servername: url.hostname, rejectUnauthorized: true },
  };
}

async function describe(client) {
  const tables = new Map();
  const { rows } = await client.query(`
    SELECT c.relname AS "table", a.attname AS "column", format_type(a.atttypid, a.atttypmod) AS type,
           a.attidentity <> '' AS identity, a.attgenerated <> '' AS generated
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1, a.attnum`);
  for (const row of rows) {
    if (!tables.has(row.table)) tables.set(row.table, []);
    tables.get(row.table).push(row);
  }
  return tables;
}

async function insertOrder(client, names) {
  const { rows } = await client.query(`
    SELECT s.relname AS child, p.relname AS parent FROM pg_constraint k
    JOIN pg_class s ON s.oid = k.conrelid JOIN pg_class p ON p.oid = k.confrelid
    JOIN pg_namespace n ON n.oid = s.relnamespace
    WHERE k.contype = 'f' AND n.nspname = 'public' AND s.oid <> p.oid`);
  const left = new Set(names), order = [];
  while (left.size) {
    const ready = [...left].filter(t => !rows.some(r => r.child === t && left.has(r.parent)));
    if (!ready.length) fail(`Circular references between: ${[...left].join(", ")}`);
    for (const t of ready.sort()) { left.delete(t); order.push(t); }
  }
  return order;
}

const asText = columns => columns.map(c => `${q(c.column)}::text AS ${q(c.column)}`).join(", ");
const count = async (client, table) => Number((await client.query(`SELECT count(*) AS n FROM public.${q(table)}`)).rows[0].n);

const held = {};
const hold = label => { held[label] = (held[label] || 0) + 1; };

// Changes made on the way in so that nothing starts sending by itself.
function quiet(table, row, context) {
  if (table === "orsa_email_campaign_runs" && ["confirmed", "retry_confirmed"].includes(row.status)) {
    row.status = "paused"; hold("email campaign runs paused");
  }
  if (table === "orsa_bulk_sms_runs" && !["draft", "paused", "completed", "cancelled"].includes(row.status)) {
    row.status = "paused"; row.pause_reason = "Paused by the Replit import; review before resuming."; hold("text campaign runs paused");
  }
  if (table === "orsa_email_warmup_settings" && (row.enabled === "true" || row.paused !== "true")) {
    row.enabled = "false"; row.paused = "true"; row.pause_reason = "Paused by the Replit import; review before resuming."; hold("campaign email sending switched off");
  }
  if (table === "heart_plan_intakes" && !row.completed_at && context.activePlans.has(row.plan_id)
      && !(row.reminder_retry_at > context.reminderHold)) {
    row.reminder_retry_at = context.reminderHold; hold(`HeartPlan reminders held for ${REMINDER_HOLD_DAYS} days`);
  }
}

async function run(source, target) {
  for (const client of [source, target]) await client.query("SET datestyle = 'ISO, YMD'; SET timezone = 'UTC'; SET extra_float_digits = 1");
  await source.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  await target.query("BEGIN");
  await target.query("SET LOCAL lock_timeout = '10s'");

  const identity = "SELECT current_database() AS db, (SELECT system_identifier FROM pg_control_system()) AS id";
  const ids = await Promise.all([source, target].map(async client => {
    await client.query("SAVEPOINT id");
    try { return JSON.stringify((await client.query(identity)).rows[0]); }
    catch { await client.query("ROLLBACK TO SAVEPOINT id"); return null; }
  }));
  if (ids[0] && ids[0] === ids[1]) fail("Source and target are the same database");

  if (commit) {
    const { rows: [{ n }] } = await target.query("SELECT count(*) AS n FROM pg_stat_activity WHERE datname = current_database() AND usename = current_user AND pid <> pg_backend_pid()");
    if (Number(n)) fail(`The Azure app still has ${n} open database connection(s). Stop the app first.`);
  }

  const from = await describe(source), to = await describe(target);
  const names = [];
  for (const [table, columns] of from) {
    if (SKIP.has(table) || !(await count(source, table))) continue;
    const wanted = new Map((to.get(table) || fail(`Azure has no table ${table}`)).map(c => [c.column, c]));
    for (const c of columns) {
      if (wanted.get(c.column)?.type !== c.type) fail(`${table}.${c.column} differs between Replit and Azure`);
    }
    names.push(table);
  }

  const { rows: [{ at: reminderHold }] } = await target.query(`SELECT (now() + interval '${REMINDER_HOLD_DAYS} days')::timestamp(0)::text AS at`);
  const activePlans = new Set((await source.query("SELECT id FROM heart_plans WHERE status::text = 'active'")).rows.map(r => r.id));
  const { rows: [facts] } = await source.query(`SELECT
    (SELECT max(created_at)::text FROM case_events) AS event, (SELECT max(created_at)::text FROM plan_events) AS plan, (SELECT max(created_at)::text FROM users) AS "user",
    (SELECT count(*) FROM users WHERE is_demo_account) AS demo, (SELECT count(*) FROM users WHERE password_hash IS NULL) AS nopassword`);
  console.log("Replit activity (UTC)");
  console.log(`  newest case event: ${facts.event}\n  newest HeartPlan event: ${facts.plan}\n  newest account: ${facts.user}`);
  console.log(`  demo accounts: ${facts.demo}; accounts without a password: ${facts.nopassword}`);

  // Decide which Replit rows already have a counterpart in Azure.
  const remap = new Map();
  for (const [table, key] of Object.entries(MERGE)) {
    if (!names.includes(table)) continue;
    const sql = `SELECT id, lower(btrim(${q(key)})) AS key FROM public.${q(table)} WHERE ${q(key)} IS NOT NULL`;
    const existing = new Map((await target.query(sql)).rows.map(r => [r.key, r.id]));
    const used = new Set();
    for (const row of (await source.query(sql)).rows) {
      const kept = existing.get(row.key);
      if (kept === undefined) continue;
      if (kept === row.id) fail(`${table} ${row.id} is already in Azure. Was this import already run?`);
      if (used.has(kept)) fail(`Two Replit ${table} rows match Azure row ${kept}`);
      used.add(kept);
      remap.set(row.id, { id: kept, table });
    }
  }

  const order = await insertOrder(target, names);
  console.log("\nCopying");
  let total = 0;
  for (const table of order) {
    const columns = from.get(table);
    const info = new Map(to.get(table).map(c => [c.column, c]));
    let rows = (await source.query(`SELECT ${asText(columns)} FROM public.${q(table)}`)).rows;
    const read = rows.length;
    if (MERGE[table]) rows = rows.filter(r => remap.get(r.id)?.table !== table);
    if (REPLACE.has(table)) await target.query(`DELETE FROM public.${q(table)} WHERE id = ANY($1)`, [rows.map(r => r.id)]);

    const textual = columns.filter(c => /^(text|character varying)/.test(c.type)).map(c => c.column);
    for (const row of rows) {
      for (const column of textual) {
        const hit = remap.get(row[column]);
        if (hit && (UUID.test(row[column]) || (hit.table === "users" && USER_COLUMN.test(column)))) row[column] = hit.id;
      }
      quiet(table, row, { reminderHold, activePlans });
    }

    // Numbered rows keep their number unless Azure already uses that table.
    const before = await count(target, table);
    const renumber = before > 0;
    const used = columns.filter(c => !info.get(c.column).generated && !(renumber && info.get(c.column).identity));
    const list = used.map(c => q(c.column)).join(", ");
    const values = used.map((c, i) => `v.c${i}::${c.type}`).join(", ");
    for (let start = 0; start < rows.length; start += 1000) {
      const batch = rows.slice(start, start + 1000);
      await target.query(
        `INSERT INTO public.${q(table)} (${list}) OVERRIDING SYSTEM VALUE SELECT ${values}
         FROM unnest(${used.map((_, i) => `$${i + 1}::text[]`).join(", ")}) AS v(${used.map((_, i) => `c${i}`).join(", ")})`,
        used.map(c => batch.map(r => r[c.column])),
      ).catch(error => fail(`${table}: ${error.message}${error.constraint ? ` [${error.constraint}]` : ""}`));
    }
    for (const c of columns.filter(c => info.get(c.column).identity && !renumber)) {
      await target.query(`SELECT setval(pg_get_serial_sequence($1, $2), (SELECT max(${q(c.column)}) FROM public.${q(table)}))`, [`public.${q(table)}`, c.column]);
    }

    // Read back and compare every value of every row that was sent.
    const found = new Map();
    for (const r of (await target.query(`SELECT ${asText(used)} FROM public.${q(table)}`)).rows) {
      const key = JSON.stringify(used.map(c => r[c.column]));
      found.set(key, (found.get(key) || 0) + 1);
    }
    let missing = 0;
    for (const r of rows) {
      const key = JSON.stringify(used.map(c => r[c.column]));
      if (found.get(key)) found.set(key, found.get(key) - 1); else missing++;
    }
    const after = await count(target, table);
    if (missing || after !== before + rows.length) fail(`${table}: verification failed (${missing} rows differ, ${after - before} of ${rows.length} added)`);
    total += rows.length;
    const notes = [read !== rows.length && `${read - rows.length} matched to existing Azure rows`, before && `${before} already in Azure`].filter(Boolean);
    console.log(`  ${table}: ${rows.length}${notes.length ? ` (${notes.join(", ")})` : ""}`);
  }
  // Force any deferred rules to be checked now rather than at the end.
  await target.query("SET CONSTRAINTS ALL IMMEDIATE");

  console.log(`\nVerified ${total} rows, value by value.`);
  for (const [label, n] of Object.entries(held)) console.log(`  ${label}: ${n}`);
  if (remap.size) {
    console.log("Merged IDs (needed when copying the uploaded files):");
    for (const [old, { id, table }] of remap) console.log(`  ${table} ${old} -> ${id}`);
  }
  await source.query("ROLLBACK");
  committing = commit;
  await target.query(commit ? "COMMIT" : "ROLLBACK");
  committing = false;
  console.log(commit ? "\nIMPORTED. The data is now in Azure." : "\nREHEARSAL ONLY. Everything was undone; Azure is unchanged.");
}

let source, target, committing = false;
try {
  const config = targetConfig();
  const sourceUrl = process.env.SOURCE_DATABASE_URL || await promptHidden("Replit production connection string (hidden): ");
  if (!sourceUrl) fail("No Replit connection string supplied");
  source = new pg.Client({ connectionString: sourceUrl, connectionTimeoutMillis: 15000 });
  target = new pg.Client({ ...config, connectionTimeoutMillis: 15000 });
  for (const client of [source, target]) client.on("error", () => {});
  await source.connect().catch(e => fail(`Replit connection: ${e.message}`));
  await target.connect().catch(e => fail(`Azure connection: ${e.message}`));
  await run(source, target);
} catch (error) {
  console.error(`\nSTOPPED: ${error.message}\n${committing
    ? "The connection failed while saving, so the result is unknown. Run the rehearsal: it reports \"already in Azure\" if the import was saved."
    : "Nothing was changed in Azure."}`);
  process.exitCode = 1;
} finally {
  await Promise.allSettled([source?.end(), target?.end()]);
}
