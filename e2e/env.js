import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const here = path.dirname(fileURLToPath(import.meta.url));

// Ports and URLs for this folder (see docs/execution/README.md). Defaults = first folder row.
dotenv.config({ path: path.resolve(here, '../.env.worktree'), quiet: true });

export const E2E_WEB_URL = process.env.E2E_WEB_URL || 'http://localhost:5174';
export const E2E_API_URL = process.env.E2E_API_URL || 'http://localhost:5100';
export const repoRoot = path.resolve(here, '..');
