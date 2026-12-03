import { env } from './config/env.js';
import { logger } from './utils/logger.js';
import { sequelize, assertMysqlVersion } from './models/index.js';
import { createApp } from './app.js';
import { getSenders } from './modules/auth/auth.senders.js';

const start = async () => {
  // Fail fast: production refuses the log-only SMS and email senders (AUTH-001).
  getSenders();
  await sequelize.authenticate();
  const version = await assertMysqlVersion();
  logger.info({ database: env.DB_DATABASE, mysql: version }, 'Database connected');

  const server = createApp().listen(env.PORT, () => {
    logger.info(`API listening on http://localhost:${env.PORT} (${env.NODE_ENV})`);
  });

  let closing = false;
  const shutdown = (signal) => {
    if (closing) return;
    closing = true;
    logger.info({ signal }, 'Shutting down');
    const force = setTimeout(() => process.exit(1), 10_000);
    force.unref();
    server.close(async () => {
      await sequelize.close().catch(() => {});
      process.exit(0);
    });
  };
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
};

start().catch((err) => {
  logger.fatal({ err }, 'Failed to start');
  process.exit(1);
});
