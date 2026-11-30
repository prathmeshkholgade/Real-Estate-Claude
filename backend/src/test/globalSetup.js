// Jest globalSetup: create the *_test database if needed and migrate it, once per run.
import { execSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';
import guard from './testDbGuard.cjs';

const backendRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export default async function globalSetup() {
  const dbName = guard.assertTestDb();
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
  });
  try {
    await conn.query(
      `CREATE DATABASE IF NOT EXISTS \`${dbName}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
    );
  } finally {
    await conn.end();
  }
  execSync('npx sequelize-cli db:migrate', {
    cwd: backendRoot,
    env: { ...process.env, NODE_ENV: 'test' },
    stdio: 'pipe',
  });
}
