// Read-only check of the Replit source database before importing it into Azure.
// Prints table names, counts and schema differences only: no row contents.
//
//   node script/replit-import/inspect-source.mjs
//
// Paste the Replit connection string at the hidden prompt, or set
// SOURCE_DATABASE_URL. Every statement runs in one READ ONLY transaction.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import pg from "pg";

const here = new URL(".", import.meta.url);
const snapshotFile = [new URL("0001_snapshot.json", here), new URL("../../migrations/meta/0001_snapshot.json", here)].find(existsSync);
if (!snapshotFile) throw new Error("Cannot find migrations/meta/0001_snapshot.json");
const snapshot = JSON.parse(readFileSync(snapshotFile, "utf8"));

function promptHidden(question) {
  const muted = new Writable({ write: (_chunk, _enc, done) => done() });
  const rl = createInterface({ input: process.stdin, output: muted, terminal: true });
  process.stdout.write(question);
  return new Promise(resolve => rl.question("", answer => { rl.close(); process.stdout.write("\n"); resolve(answer.trim()); }));
}

const connectionString = process.env.SOURCE_DATABASE_URL || await promptHidden("Replit connection string (hidden): ");
if (!connectionString) throw new Error("No connection string supplied");

const q = name => `"${name.replaceAll('"', '""')}"`;
const normalize = type => type.replace(/^varchar/, "character varying").replace(/^char\(/, "character(")
  .replace(/^timestamp(\(\d\))?$/, "timestamp$1 without time zone")
  .replace(/^timestamp(\(\d\))? with time zone$/, "timestamp$1 with time zone")
  .replace(/^time$/, "time without time zone").replace(/^serial$/, "integer").replace(/^bigserial$/, "bigint")
  .replace(/^decimal/, "numeric").replace(/, /g, ",").replace(/"/g, "").replace(/^public\./, "");

const lines = [];
const out = (text = "") => { lines.push(text); console.log(text); };
const client = new pg.Client({ connectionString, connectionTimeoutMillis: 15000 });

async function main() {
  await client.connect();
  await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  const rows = async (sql, params) => (await client.query(sql, params)).rows;
  const count = async sql => Number((await rows(sql))[0].n);

  const [server] = await rows("SELECT current_setting('server_version') AS version, pg_size_pretty(pg_database_size(current_database())) AS size");
  const source = new Map();
  for (const c of await rows(`
    SELECT c.relname AS "table", a.attname AS "column", format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required
    FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
    WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p') ORDER BY 1, a.attnum`)) {
    if (!source.has(c.table)) source.set(c.table, new Map());
    source.get(c.table).set(c.column, c);
  }
  const target = new Map(Object.values(snapshot.tables).map(t => [t.name, t]));
  const has = (table, ...columns) => source.has(table) && columns.every(c => source.get(table).has(c));

  out(`PostgreSQL ${server.version}, ${server.size}, ${source.size} tables (Azure schema has ${target.size})`);

  out("\nROW COUNTS (non-empty tables)");
  const counts = new Map();
  for (const table of [...source.keys()].sort()) {
    counts.set(table, await count(`SELECT count(*) AS n FROM public.${q(table)}`));
    if (counts.get(table)) out(`  ${table}: ${counts.get(table)}`);
  }
  out(`  total: ${[...counts.values()].reduce((a, b) => a + b, 0)}`);

  // Every item here must be handled by the import; none is fixed by this script.
  out("\nBLOCKERS (source data that Azure would reject or lose)");
  let blockers = 0;
  const block = text => { blockers++; out(`  ${text}`); };
  for (const [name, columns] of source) {
    if (!counts.get(name)) continue;
    const t = target.get(name);
    if (!t) { block(`${name}: table does not exist in Azure (${counts.get(name)} rows)`); continue; }
    for (const [column, c] of columns) {
      const wanted = t.columns[column];
      if (!wanted) {
        const n = await count(`SELECT count(${q(column)}) AS n FROM public.${q(name)}`);
        if (n) block(`${name}.${column}: column does not exist in Azure (${n} values)`);
      } else if (normalize(wanted.type) !== normalize(c.type)) {
        block(`${name}.${column}: type is ${c.type}, Azure expects ${wanted.type}`);
      }
      if (wanted?.notNull && !c.required) {
        const n = await count(`SELECT count(*) AS n FROM public.${q(name)} WHERE ${q(column)} IS NULL`);
        if (n) block(`${name}.${column}: ${n} empty values, Azure requires a value`);
      }
      const values = wanted && Object.values(snapshot.enums).find(e => e.name === wanted.type)?.values;
      if (values) {
        const bad = await rows(`SELECT ${q(column)}::text AS v, count(*) AS n FROM public.${q(name)} WHERE ${q(column)} IS NOT NULL AND NOT (${q(column)}::text = ANY($1)) GROUP BY 1`, [values]);
        // Only counts: an unexpected text value could be personal data.
        if (bad.length) block(`${name}.${column}: ${bad.reduce((a, b) => a + Number(b.n), 0)} rows use ${bad.length} value(s) Azure does not allow`);
      }
    }
    for (const column of Object.values(t.columns)) {
      if (!columns.has(column.name) && column.notNull && column.default === undefined && !column.identity)
        block(`${name}.${column.name}: required by Azure, missing in Replit`);
    }
    for (const fk of Object.values(t.foreignKeys)) {
      if (!has(name, ...fk.columnsFrom)) continue;
      const present = fk.columnsFrom.map(c => `s.${q(c)} IS NOT NULL`).join(" AND ");
      const match = fk.columnsFrom.map((c, i) => `p.${q(fk.columnsTo[i])}::text = s.${q(c)}::text`).join(" AND ");
      const n = has(fk.tableTo, ...fk.columnsTo)
        ? await count(`SELECT count(*) AS n FROM public.${q(name)} s WHERE ${present} AND NOT EXISTS (SELECT 1 FROM public.${q(fk.tableTo)} p WHERE ${match})`)
        : await count(`SELECT count(*) AS n FROM public.${q(name)} s WHERE ${present}`);
      if (n) block(`${name}.${fk.columnsFrom.join("+")}: ${n} rows point to a missing ${fk.tableTo} row`);
    }
    const unique = [
      ...Object.values(t.uniqueConstraints).map(u => ({ keys: u.columns.map(q), label: u.columns.join("+") })),
      ...Object.values(t.indexes).filter(i => i.isUnique).map(i => ({
        keys: i.columns.map(c => c.isExpression ? `(${c.expression})` : q(c.expression)), label: i.name, where: i.where,
      })),
    ];
    for (const { keys, label, where } of unique) {
      // An index can use a column the source lacks; report it rather than stop.
      await client.query("SAVEPOINT unique_check");
      try {
        const n = await count(`SELECT count(*) AS n FROM (SELECT 1 FROM public.${q(name)} WHERE ${keys.map(k => `${k} IS NOT NULL`).join(" AND ")}${where ? ` AND (${where})` : ""} GROUP BY ${keys.join(", ")} HAVING count(*) > 1) d`);
        if (n) block(`${name}.${label}: ${n} duplicated value(s), Azure requires unique`);
      } catch (error) {
        await client.query("ROLLBACK TO SAVEPOINT unique_check");
        block(`${name}.${label}: uniqueness not checked (${error.code})`);
      }
    }
  }
  if (!blockers) out("  none");

  out("\nLIVE EFFECTS (what the running app would act on after import)");
  const effect = async (label, needs, sql) => out(`  ${label}: ${needs.every(n => has(...n)) ? await count(sql) : "not checked, columns differ"}`);
  await effect("trusted contacts who would be emailed", [["plan_contacts", "plan_id", "email", "can_request_activation", "info_email_sent_at", "info_email_attempts"], ["heart_plans", "id", "status"]],
    `SELECT count(*) AS n FROM plan_contacts c JOIN heart_plans p ON p.id = c.plan_id WHERE c.can_request_activation AND p.status::text = 'active' AND c.info_email_sent_at IS NULL AND btrim(c.email) <> '' AND c.info_email_attempts < 5`);
  await effect("advisors who would be emailed", [["plan_contacts", "plan_id", "email", "is_advisor", "advisor_notified_at"], ["heart_plans", "id", "status"]],
    `SELECT count(*) AS n FROM plan_contacts c JOIN heart_plans p ON p.id = c.plan_id WHERE c.is_advisor AND p.status::text = 'active' AND c.advisor_notified_at IS NULL AND btrim(c.email) <> ''`);
  await effect("planners with an unfinished intake (reminder emails)", [["heart_plan_intakes", "plan_id", "completed_at"], ["heart_plans", "id", "status"]],
    `SELECT count(*) AS n FROM heart_plan_intakes i JOIN heart_plans p ON p.id = i.plan_id WHERE p.status::text = 'active' AND i.completed_at IS NULL`);
  await effect("pending file-deletion jobs", [["heart_plan_deletion_jobs", "status"]], `SELECT count(*) AS n FROM heart_plan_deletion_jobs WHERE status::text = 'pending'`);
  await effect("bulk SMS runs marked running", [["orsa_bulk_sms_runs", "status"]], `SELECT count(*) AS n FROM orsa_bulk_sms_runs WHERE status::text = 'running'`);
  await effect("identities encrypted with Replit's SESSION_SECRET", [["next_of_kin_private_identities", "encrypted_identity"]], `SELECT count(*) AS n FROM next_of_kin_private_identities`);
  await effect("admin accounts", [["users", "role"]], `SELECT count(*) AS n FROM users WHERE role::text = 'admin'`);

  out("\nSTORED FILES (references to files that are not in the database)");
  let files = 0;
  for (const [table, columns] of source) {
    if (!counts.get(table)) continue;
    for (const [column, c] of columns) {
      if (!/^(text|character varying|jsonb?|text\[\])/.test(c.type)) continue;
      const n = await count(`SELECT count(*) AS n FROM public.${q(table)} WHERE ${q(column)}::text LIKE '%/objects/%'`);
      if (n) { files += n; out(`  ${table}.${column}: ${n}`); }
    }
  }
  if (!files) out("  none");
  await client.query("ROLLBACK");

  const report = new URL("source-report.txt", here);
  writeFileSync(report, lines.join("\n") + "\n");
  console.log(`\nSaved to ${report.pathname}`);
}

try {
  await main();
} catch (error) {
  console.error(`Check failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
