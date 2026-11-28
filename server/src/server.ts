import './common/load-env';
import { createServer } from 'node:http';
import { createApp } from './app';
import { SystemClock } from './common/clock';
import { parseEnv } from './common/env';
import { createLogger } from './common/logger';
import { createPrismaClient } from './common/prisma';
import { buildContainer } from './container';
import { createSocketServer } from './realtime/socket';

const env = parseEnv(process.env);
const logger = createLogger(env);
const prisma = createPrismaClient(env.DATABASE_URL);
const container = buildContainer({ env, logger, clock: new SystemClock(), prisma });

const httpServer = createServer(createApp(container));
const io = createSocketServer(httpServer, container);
container.realtime.attach(io);
container.scheduler.start();

httpServer.listen(env.PORT, env.HOST, () => {
  logger.info(`API listening on http://${env.HOST}:${env.PORT} (${env.NODE_ENV})`);
});

let shuttingDown = false;
async function shutdown(signal: string): Promise<void> {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info(`${signal} received, shutting down`);
  await container.scheduler.stop();
  await io.close(); // also closes the HTTP server
  await prisma.$disconnect();
  process.exit(0);
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
