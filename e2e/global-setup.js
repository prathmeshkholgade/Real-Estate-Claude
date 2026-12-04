// Playwright globalSetup: prepares the *_test database for the e2e run, every run, idempotently.
//   1. refuses anything but a *_test database (backend/src/test/testDbGuard.cjs)
//   2. creates it if missing and runs the migrations (sequelize-cli, NODE_ENV=test)
//   3. reference seed (roles, permissions): sequelize-cli skips it once recorded in sequelize_data
//   4. the sign-in leftovers of every fixture school (Greenfield and e2e-no-session: auth events,
//      refresh tokens, sign-in sessions, challenges, password links) are deleted
//      (fixtures/reset-greenfield-activity.cjs), so the undo below never fails on a foreign key
//   5. the e2e fixtures (Greenfield staff accounts, school without a session) and the Greenfield
//      sample seed: undone, then seeded again (sample first, its fixtures after), so every run
//      starts from the same known rows whatever earlier runs (or later tickets' tests) changed.
// Only the sample school, its accounts and the fixture rows are reset; nothing else is touched.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { repoRoot } from './env.js';

export const backendRoot = path.join(repoRoot, 'backend');
const SAMPLE_SEEDERS = 'src/seeders/sample';
const SAMPLE_SEEDS = [
  '20261203170000-students-dev-sample.cjs', // needs the auth sample: undone before it
  '20261130130002-auth-dev-sample.cjs',
];
const E2E_SEEDERS = '../e2e/fixtures/seeders';
const E2E_SEEDS = [
  '20261201130000-e2e-greenfield-staff.cjs', // needs Greenfield: undone before the sample
  '20261201120000-e2e-no-session-school.cjs',
];

export const run = (command) =>
  execSync(command, {
    cwd: backendRoot,
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: ['ignore', 'ignore', 'inherit'],
  });

/** Removes the fixtures and the sample data with their files (UPLOAD_DIR of the tests). */
export function undoSeeds() {
  run('node ../e2e/fixtures/reset-greenfield-activity.cjs');
  for (const seed of E2E_SEEDS) {
    run(`npx sequelize-cli db:seed:undo --seed ${seed} --seeders-path ${E2E_SEEDERS}`);
  }
  for (const seed of SAMPLE_SEEDS) {
    run(`npx sequelize-cli db:seed:undo --seed ${seed} --seeders-path ${SAMPLE_SEEDERS}`);
  }
}

export default function globalSetup() {
  run(`node -e "require('./src/test/testDbGuard.cjs').assertTestDb()"`);
  run('npx sequelize-cli db:create');
  run('npx sequelize-cli db:migrate');
  run('npx sequelize-cli db:seed:all');
  undoSeeds();
  run(`npx sequelize-cli db:seed:all --seeders-path ${SAMPLE_SEEDERS}`);
  run(`npx sequelize-cli db:seed:all --seeders-path ${E2E_SEEDERS}`);
}
