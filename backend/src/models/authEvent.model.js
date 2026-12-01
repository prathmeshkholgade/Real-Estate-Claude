import { DataTypes } from 'sequelize';

// Table: auth_events (migration 20261130120000): append-only security log (AUTH-BR-36). Never store
// passwords, codes, tokens, hashes or the identifier typed in a failed login. No updated_at.
export const AUTH_EVENT_TYPES = [
  'login_succeeded',
  'login_failed',
  'login_refused_locked',
  'login_refused_disabled',
  'login_refused_not_staff',
  'login_refused_no_mobile',
  'account_locked',
  'two_step_code_sent',
  'two_step_code_resent',
  'two_step_code_wrong',
  'two_step_passed',
  'two_step_attempt_ended',
  'logout',
  'refresh_token_reused',
  'password_reset_requested',
  'password_reset_limited',
  'password_reset_completed',
  'invitation_sent',
  'invitation_accepted',
];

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
