import { DataTypes } from 'sequelize';
import { asciiChar } from './types.js';

// Table: refresh_tokens (migration 20261130120000). Stores hashToken(token) only, never the token.
export const defineRefreshToken = (sequelize) => {
  const RefreshToken = sequelize.define(
    'RefreshToken',
    {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      signInSessionId: { type: DataTypes.BIGINT.UNSIGNED, allowNull: false },
      tokenHash: { type: asciiChar(64), allowNull: false },
      jti: { type: asciiChar(36), allowNull: false },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      usedAt: { type: DataTypes.DATE, allowNull: true },
      replacedById: { type: DataTypes.BIGINT.UNSIGNED, allowNull: true },
    },
    { tableName: 'refresh_tokens', underscored: true },
  );

  RefreshToken.associate = (models) => {
    RefreshToken.belongsTo(models.SignInSession, {
      foreignKey: 'signInSessionId',
      as: 'signInSession',
    });
    RefreshToken.belongsTo(models.RefreshToken, { foreignKey: 'replacedById', as: 'replacedBy' });
  };

  return RefreshToken;
};
