// Jest setupFiles: runs in every test worker before any test file.
import guard from './testDbGuard.cjs';

guard.assertTestDb();
