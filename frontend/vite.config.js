import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const here = path.dirname(fileURLToPath(import.meta.url));

// Reads ../.env.worktree (KEY=VALUE lines) when it exists; see docs/execution/README.md.
const readWorktreeEnv = () => {
  const file = path.resolve(here, '../.env.worktree');
  if (!fs.existsSync(file)) return {};
  return Object.fromEntries(
    fs
      .readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#') && line.includes('='))
      .map((line) => {
        const i = line.indexOf('=');
        return [line.slice(0, i).trim(), line.slice(i + 1).trim()];
      })
      .filter(([, value]) => value !== ''),
  );
};

const wt = readWorktreeEnv();
// Process env wins (Playwright sets these for the E2E servers).
const port = Number(process.env.WEB_PORT || wt.WEB_PORT || 5173);
const apiTarget = process.env.API_PROXY_TARGET || wt.API_PROXY_TARGET || 'http://localhost:5000';

export default defineConfig({
  plugins: [react()],
  server: {
    port,
    strictPort: true,
    // Vite's default allowedHosts accepts localhost and every *.localhost name, so school portals
    // open in development as http://<slug>.localhost:<port> (Chromium resolves *.localhost to
    // loopback). No allowedHosts change is needed.
    proxy: {
      // changeOrigin: false keeps the browser's Host (for example greenfield.localhost:5173), so
      // the API resolves the school from it (DEC-002; the backend ignores the port).
      '/api': { target: apiTarget, changeOrigin: false },
    },
  },
  preview: { port, strictPort: true },
});
