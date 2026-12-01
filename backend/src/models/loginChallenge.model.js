import { DataTypes } from 'sequelize';
import { asciiChar } from './types.js';

// Table: login_challenges (migration 20261130120000): one two-step attempt. codeHash is an
// HMAC-SHA-256 of the latest code with a server secret; tokenHash is the hash of the challenge
// token returned to the browser. Neither the code nor the token is ever stored. The generated
// column pending_user_id (one pending attempt per account) is not declared, so it is never written.
export const LOGIN_CHALLENGE_STATUSES = ['pending', 'passed', 'failed', 'expired', 'superseded'];

export const defineLoginChallenge = (sequelize) => {
  const LoginChallenge = sequelize.define(
    'LoginChallenge',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      tokenHash: { type: asciiChar(64), allowNull: false },
      codeHash: { type: asciiChar(64), allowNull: false },
      codeSentAt: { type: DataTypes.DATE, allowNull: false },
      codeExpiresAt: { type: DataTypes.DATE, allowNull: false },
      wrongCodeCount: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      resendCount: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      keepLoggedIn: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      status: {
        type: DataTypes.ENUM(...LOGIN_CHALLENGE_STATUSES),
        allowNull: false,
        defaultValue: 'pending',
      },
      endedAt: { type: DataTypes.DATE, allowNull: true },
    },
    { tableName: 'login_challenges', underscored: true },
  );

  LoginChallenge.associate = (models) => {
    LoginChallenge.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
  };

  return LoginChallenge;
};
