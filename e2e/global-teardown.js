// Playwright globalTeardown: leaves no synthetic school, student or file behind. If a run is stopped
// before this, the next global-setup.js (or the migration test of the backend) does it.
import { rmSync } from 'node:fs';
import path from 'node:path';
import { backendRoot, run, undoSeeds } from './global-setup.js';

export default function globalTeardown() {
  run(`node -e "require('./src/test/testDbGuard.cjs').assertTestDb()"`);
  undoSeeds();
  // The folder of NODE_ENV=test (backend/src/config/loadEnv.cjs), never the development one.
  rmSync(path.join(backendRoot, 'uploads-test'), { recursive: true, force: true });
}
