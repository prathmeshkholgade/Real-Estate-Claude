// Loads env files once: the worktree file (ports, test DB) first, then backend/.env.
// Values already in process.env always win.
const path = require('node:path');
const dotenv = require('dotenv');

const backendRoot = path.resolve(__dirname, '../..');
const repoRoot = path.resolve(backendRoot, '..');

dotenv.config({ path: path.join(repoRoot, '.env.worktree'), quiet: true });
dotenv.config({ path: path.join(backendRoot, '.env'), quiet: true });

module.exports = { backendRoot, repoRoot };
