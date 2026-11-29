/* eslint-disable @typescript-eslint/no-require-imports */
// Applique une migration SQL sur la DB Supabase.
// 1) connexion directe db.<ref>.supabase.co (IPv6 uniquement)
// 2) repli : pooler régional IPv4 (utilise ici aws-1-ap-northeast-1, région du projet)
// Usage: node --env-file=.env.local scripts/apply-migration.mjs <fichier.sql>
import { readFileSync } from "node:fs";
import { Client } from "pg";

const file = process.argv[2];
if (!file) {
  console.error("Usage: node --env-file=.env.local scripts/apply-migration.mjs <fichier.sql>");
  process.exit(1);
}

const ref = new URL(process.env.SUPABASE_URL).hostname.split(".")[0];
const sql = readFileSync(file, "utf8");

const targets = [
  { host: `db.${ref}.supabase.co`, port: 5432, user: "postgres" },
  { host: "aws-1-ap-northeast-1.pooler.supabase.com", port: 5432, user: `postgres.${ref}` },
];

let applied = false;
for (const target of targets) {
  const client = new Client({
    ...target,
    password: process.env.SUPABASE_DB_PASSWORD,
    database: "postgres",
    ssl: { rejectUnauthorized: false },
    connectionTimeoutMillis: 10_000,
  });
  try {
    await client.connect();
    await client.query(sql);
    console.log(`Migration appliquée : ${file} (via ${target.host})`);
    applied = true;
  } catch (error) {
    console.error(`Échec via ${target.host} :`, error.message.slice(0, 120));
  } finally {
    await client.end().catch(() => {});
  }
  if (applied) break;
}

if (!applied) {
  console.error("Migration non appliquée.");
  process.exitCode = 1;
}
