import { DataTypes } from 'sequelize';
import { AUTH_EVENT_TYPES } from '@real-estate/shared';

// Table: auth_events (migration 20261130120000): append-only security log (AUTH-BR-36). Never store
// passwords, codes, tokens, hashes or the identifier typed in a failed login. No updated_at.

export const defineAuthEvent = (sequelize) => {
  const AuthEvent = sequelize.define(
    'AuthEvent',
    {
      id: { type: DataTypes.BIGINT.UNSIGNED, autoIncrement: true, primaryKey: true },
      eventType: { type: DataTypes.ENUM(...AUTH_EVENT_TYPES), allowNull: false },
      userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      reason: { type: DataTypes.STRING(40), allowNull: true },
      ipAddress: { type: DataTypes.STRING(45), allowNull: false },
      userAgent: { type: DataTypes.STRING(512), allowNull: true },
    },
    { tableName: 'auth_events', underscored: true, updatedAt: false },
  );

  AuthEvent.associate = (models) => {
    AuthEvent.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
    AuthEvent.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
  };

  return AuthEvent;
};
