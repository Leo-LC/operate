/* eslint-disable @typescript-eslint/no-require-imports */
// Applique une migration SQL sur la DB Supabase (service role, connexions directes interdites côté client).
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

const client = new Client({
  host: `db.${ref}.supabase.co`,
  port: 5432,
  user: "postgres",
  password: process.env.SUPABASE_DB_PASSWORD,
  database: "postgres",
  ssl: { rejectUnauthorized: false },
});

try {
  await client.connect();
  await client.query(sql);
  console.log(`Migration appliquée : ${file}`);
} catch (error) {
  console.error("Échec de la migration :", error.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => {});
}
