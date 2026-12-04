// Loads env files once: the worktree file (ports, test DB) first, then backend/.env.
// Values already in process.env always win.
const path = require('node:path');
const dotenv = require('dotenv');

const backendRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(backendRoot, '..');

// Jest and Playwright (NODE_ENV=test) keep their files apart from the development ones, whatever
// backend/.env or the shell says. The folder belongs to the *_test database of this checkout.
if (process.env.NODE_ENV === 'test') process.env.UPLOAD_DIR = 'uploads-test';

dotenv.config({ path: path.join(repoRoot, '.env.worktree'), quiet: true });
dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });

module.exports = { backendRoot, repoRoot };
