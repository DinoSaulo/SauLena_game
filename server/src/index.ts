import { loadConfig } from './config.js';
import { createGameServer } from './gameServer.js';
import { openDatabase } from './persistence/database.js';
import { loadGameModes } from './questions/gameModes.js';
import { loadQuestionBank } from './questions/questionBank.js';

const config = loadConfig();
const questionBank = loadQuestionBank(config.questionsDir);
const gameModes = loadGameModes(config.gameModesFile, questionBank);
const db = openDatabase(config.databasePath);
const server = createGameServer({
  db,
  questionBank,
  gameModes,
  roomRateLimitPerMinute: config.roomRateLimitPerMinute,
  clientDistDir: config.clientDistDir,
});

server.httpServer.listen(config.port, () => {
  const questionCount = questionBank.levels.reduce((sum, l) => sum + l.questions.length, 0);
  console.log(`[server] ${questionBank.levels.length} levels, ${questionCount} questions loaded`);
  console.log(`[server] game modes: ${gameModes.modes.map((m) => `${m.id} (${m.totalQuestions})`).join(', ')}`);
  console.log(`[server] listening on http://localhost:${config.port}`);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`[server] ${signal} received, shutting down...`);
  await server.close();
  db.close();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
