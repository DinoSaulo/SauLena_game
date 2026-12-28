import { loadConfig, loadEnvFiles } from './config.js';
import { createGameServer } from './gameServer.js';
import { openDatabase } from './persistence/database.js';
import { loadGameModes } from './questions/gameModes.js';
import { loadQuestionBank } from './questions/questionBank.js';

const envFiles = loadEnvFiles();
const config = loadConfig();
if (process.env.NODE_ENV === 'production' && !config.databaseUrl) {
  console.warn(
    '[server] DATABASE_URL is not set: using the embedded database. On hosts with an ephemeral disk (Render free) all data is lost on restart.',
  );
}
const questionBank = loadQuestionBank(config.questionsDir);
const gameModes = loadGameModes(config.gameModesFile, questionBank);
const db = await openDatabase(
  config.databaseUrl
    ? { url: config.databaseUrl, ssl: config.databaseSsl }
    : { dataDir: config.localDatabaseDir },
);
const server = createGameServer({
  db,
  questionBank,
  gameModes,
  roomRateLimitPerMinute: config.roomRateLimitPerMinute,
  clientDistDir: config.clientDistDir,
  trustProxy: config.trustProxy,
});

server.httpServer.listen(config.port, () => {
  const questionCount = questionBank.levels.reduce((sum, l) => sum + l.questions.length, 0);
  console.log(`[server] ${questionBank.levels.length} levels, ${questionCount} questions loaded`);
  console.log(`[server] game modes: ${gameModes.modes.map((m) => `${m.id} (${m.totalQuestions})`).join(', ')}`);
  console.log(`[server] database: ${config.databaseUrl ? 'PostgreSQL (DATABASE_URL)' : `embedded PGlite at ${config.localDatabaseDir}`}`);
  if (envFiles.length > 0) console.log(`[server] env files: ${envFiles.join(', ')}`);
  console.log(`[server] listening on http://localhost:${config.port}`);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down...`);
  await server.close();
  await db.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
