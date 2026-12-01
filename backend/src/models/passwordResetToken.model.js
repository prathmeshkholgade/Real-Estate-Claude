import { DataTypes } from 'sequelize';
import { asciiChar } from './types.js';

// Table: password_reset_tokens (migration 20261130120000): emailed single-use links, either a
// password reset or a new account's first-password invitation. Hash only. The generated column
// pending_user_id (one live link per account) is not declared, so the model never writes it.
export const PASSWORD_TOKEN_PURPOSES = ['reset', 'invitation'];
export const PASSWORD_TOKEN_STATUSES = ['pending', 'used', 'superseded'];

export const definePasswordResetToken = (sequelize) => {
  const PasswordResetToken = sequelize.define(
    'PasswordResetToken',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      purpose: {
        type: DataTypes.ENUM(...PASSWORD_TOKEN_PURPOSES),
        allowNull: false,
        defaultValue: 'reset',
      },
      tokenHash: { type: asciiChar(64), allowNull: false },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      status: {
        type: DataTypes.ENUM(...PASSWORD_TOKEN_STATUSES),
        allowNull: false,
        defaultValue: 'pending',
      },
      endedAt: { type: DataTypes.DATE, allowNull: true },
      requestedIp: { type: DataTypes.STRING(45), allowNull: false },
      requestedByUserId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
    },
    { tableName: 'password_reset_tokens', underscored: true },
  );

  PasswordResetToken.associate = (models) => {
    PasswordResetToken.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
    PasswordResetToken.belongsTo(models.User, {
      foreignKey: 'requestedByUserId',
      as: 'requestedBy',
    });
  };

  return PasswordResetToken;
};
