import { createRequire } from 'node:module';
import { Sequelize } from 'sequelize';
import { env } from '../config/env.js';
import { defineAcademicSession } from './academicSession.model.js';
import { defineAuthEvent } from './authEvent.model.js';
import { defineLoginChallenge } from './loginChallenge.model.js';
import { definePasswordResetToken } from './passwordResetToken.model.js';
import { definePermission } from './permission.model.js';
import { defineRefreshToken } from './refreshToken.model.js';
import { defineRole } from './role.model.js';
import { defineRolePermission } from './rolePermission.model.js';
import { defineSchool } from './school.model.js';
import { defineSignInSession } from './signInSession.model.js';
import { defineUser } from './user.model.js';
import { defineUserRole } from './userRole.model.js';

const require = createRequire(import.meta.url);
const dbConfig = require('../config/database.cjs')[env.NODE_ENV];

export const sequelize = new Sequelize(
  dbConfig.database,
  dbConfig.username,
  dbConfig.password,
  dbConfig,
);

// Register models here, one line each (shared file: keep edits small and additive).
// auth module (docs/modules/auth/db.md)
export const models = {
  School: defineSchool(sequelize),
  AcademicSession: defineAcademicSession(sequelize),
  Role: defineRole(sequelize),
  Permission: definePermission(sequelize),
  RolePermission: defineRolePermission(sequelize),
  User: defineUser(sequelize),
  UserRole: defineUserRole(sequelize),
  SignInSession: defineSignInSession(sequelize),
  RefreshToken: defineRefreshToken(sequelize),
  LoginChallenge: defineLoginChallenge(sequelize),
  PasswordResetToken: definePasswordResetToken(sequelize),
  AuthEvent: defineAuthEvent(sequelize),
};

for (const model of Object.values(models)) {
  model.associate?.(models);
}

const MIN_MYSQL = [8, 0, 16];

// Throws unless the server is MySQL 8.0.16+ (MariaDB and MySQL 5.7 are not supported).
export const assertMysqlVersion = async () => {
  const [[row]] = await sequelize.query('SELECT VERSION() AS version');
  const version = String(row.version);
  if (/mariadb/i.test(version)) {
    throw new Error(`MariaDB is not supported (found ${version}); use MySQL 8.0.16+`);
  }
  const parts = version.split(/[.-]/).slice(0, 3).map(Number);
  for (let i = 0; i < MIN_MYSQL.length; i += 1) {
    if (parts[i] > MIN_MYSQL[i]) return version;
    if (parts[i] < MIN_MYSQL[i]) {
      throw new Error(`MySQL ${MIN_MYSQL.join('.')}+ is required (found ${version})`);
    }
  }
  return version;
};
