import { DataTypes } from 'sequelize';
import { SIGN_IN_SESSION_REVOKE_REASONS } from '@real-estate/shared';

// Table: sign_in_sessions (migration 20261130120000): one login on one device. expiresAt is the
// absolute end (12 h, or 30 days with "Keep me logged in") and is never extended.

export const defineSignInSession = (sequelize) => {
  const SignInSession = sequelize.define(
    'SignInSession',
    {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false },
      keepLoggedIn: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      expiresAt: { type: DataTypes.DATE, allowNull: false },
      // The DB default (migration: CURRENT_TIMESTAMP), not the app clock; services set it anyway.
      lastUsedAt: {
        type: DataTypes.DATE,
        allowNull: false,
        defaultValue: sequelize.literal('CURRENT_TIMESTAMP'),
      },
      ipAddress: { type: DataTypes.STRING(45), allowNull: false },
      userAgent: { type: DataTypes.STRING(512), allowNull: true },
      revokedAt: { type: DataTypes.DATE, allowNull: true },
      revokeReason: { type: DataTypes.ENUM(...SIGN_IN_SESSION_REVOKE_REASONS), allowNull: true },
    },
    { tableName: 'sign_in_sessions', underscored: true },
  );

  SignInSession.associate = (models) => {
    SignInSession.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
    SignInSession.hasMany(models.RefreshToken, {
      foreignKey: 'signInSessionId',
      as: 'refreshTokens',
    });
  };

  return SignInSession;
};
