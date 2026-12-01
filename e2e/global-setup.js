// Playwright globalSetup: prepares the *_test database for the e2e run, every run, idempotently.
//   1. refuses anything but a *_test database (backend/src/test/testDbGuard.cjs)
//   2. creates it if missing and runs the migrations (sequelize-cli, NODE_ENV=test)
//   3. reference seed (roles, permissions): sequelize-cli skips it once recorded in sequelize_data
//   4. Greenfield sample seed and the e2e fixture school: undone, then seeded again, so every run
//      starts from the same known rows whatever earlier runs (or later tickets' tests) changed.
// Only the sample school, its accounts and the fixture school are reset; nothing else is touched.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { repoRoot } from './env.js';

const backendRoot = path.join(repoRoot, 'backend');
const SAMPLE_SEEDERS = 'src/seeders/sample';
const SAMPLE_SEED = '20261130130002-auth-dev-sample.cjs';
const E2E_SEEDERS = '../e2e/fixtures/seeders';
const E2E_SEED = '20261201120000-e2e-no-session-school.cjs';

const run = (command) =>
  execSync(command, {
    cwd: backendRoot,
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

export default function globalSetup() {
  run(`node -e "require('./src/test/testDbGuard.cjs').assertTestDb()"`);
  run('npx sequelize-cli db:create');
  run('npx sequelize-cli db:migrate');
  run('npx sequelize-cli db:seed:all');
  run(`npx sequelize-cli db:seed:undo --seed ${SAMPLE_SEED} --seeders-path ${SAMPLE_SEEDERS}`);
  run(`npx sequelize-cli db:seed:all --seeders-path ${SAMPLE_SEEDERS}`);
  run(`npx sequelize-cli db:seed:undo --seed ${E2E_SEED} --seeders-path ${E2E_SEEDERS}`);
  run(`npx sequelize-cli db:seed:all --seeders-path ${E2E_SEEDERS}`);
}
