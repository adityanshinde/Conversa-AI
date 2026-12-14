// Restores the development demo database (conversa_dev) to its seeded fixture state.
// Only touches the dedicated demo database; neondb is never referenced.
//
// Env lookup matches the API: CONVERSA_ENV_FILE -> api/.env -> <repo>/.env -> ..\.env
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');

function readEnvFile(file) {
  const values = {};
  if (!fs.existsSync(file)) return values;

  for (const rawLine of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index <= 0) continue;
    const key = line.slice(0, index).trim();
    // First occurrence wins, matching the backend reader.
    if (!(key in values)) values[key] = line.slice(index + 1).trim().replace(/^"|"$/g, '');
  }

  return values;
}

const candidates = [
  process.env.CONVERSA_ENV_FILE,
  path.join(repoRoot, 'api', '.env'),
  path.join(repoRoot, '.env'),
  path.resolve(repoRoot, '..', '.env'),
].filter(Boolean);

// First file wins, matching the backend loader.
const env = {};
for (const file of candidates) {
  for (const [key, value] of Object.entries(readEnvFile(file))) {
    if (!(key in env)) env[key] = value;
  }
}

const databaseUrl = process.env.CONVERSA_DATABASE_URL || env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error('DATABASE_URL is required (api/.env, repo .env, parent .env, or the shell).');
}
if (/-pooler\./.test(databaseUrl)) {
  throw new Error('Use the direct (non-pooled) Neon URL.');
}

const database = process.env.CONVERSA_DB_NAME || env.CONVERSA_DB_NAME || 'conversa_dev';
if (['neondb', 'postgres', 'template0', 'template1'].includes(database)) {
  throw new Error(`Refusing to reset protected database '${database}'.`);
}

const target = new URL(databaseUrl);
target.pathname = `/${database}`;
// libpq-style query params are not understood by node-postgres; keep the connection string minimal.
target.search = 'sslmode=require';

const client = new Client({ connectionString: target.toString() });
await client.connect();

try {
  await client.query('BEGIN');
  await client.query('DELETE FROM "AnalysisRecords"');
  await client.query(`DELETE FROM "Messages" WHERE "ClientMessageId" NOT LIKE 'seed-%'`);
  // Seed marks the delivery case as already read; everything else is unread for the agent.
  await client.query(`
    UPDATE "Messages" SET "ReadByAgentAt" = CASE
      WHEN "ConversationId" = 'delivery-d208' AND "ReadByAgentAt" IS NULL THEN now()
      WHEN "ConversationId" <> 'delivery-d208' THEN NULL
      ELSE "ReadByAgentAt" END
  `);
  await client.query(`
    UPDATE "Conversations" c SET
      "Revision" = (SELECT COALESCE(MAX(m."Revision"), 0) FROM "Messages" m WHERE m."ConversationId" = c."Id"),
      "UnreadForAgent" = (SELECT COUNT(*) FROM "Messages" m
                          WHERE m."ConversationId" = c."Id" AND m."Role" = 'customer' AND m."ReadByAgentAt" IS NULL),
      "LastActivityAt" = COALESCE((SELECT MAX(m."CreatedAt") FROM "Messages" m WHERE m."ConversationId" = c."Id"), c."CreatedAt")
  `);
  await client.query('COMMIT');
} catch (error) {
  await client.query('ROLLBACK');
  throw error;
}

const { rows } = await client.query(
  'SELECT "Id", "Revision", "UnreadForAgent" FROM "Conversations" ORDER BY "Id"',
);
console.log(`Reset ${database}:`);
for (const row of rows) {
  console.log(`  ${row.Id} revision=${row.Revision} unread=${row.UnreadForAgent}`);
}

await client.end();

