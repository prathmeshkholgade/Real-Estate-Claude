import { DataTypes, QueryTypes } from 'sequelize';
import { USER_STATUSES } from '@real-estate/shared';
import { asciiChar } from './types.js';

// Table: users (migration 20261130120000): every account (DEC-003). schoolId is NULL only for a
// super admin. The generated columns school_key and scope are not declared, so the model never
// writes them. passwordHash is excluded from every query unless the "withPassword" scope is used.
export const defineUser = (sequelize) => {
  const User = sequelize.define(
    'User',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      schoolId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: true },
      fullName: { type: DataTypes.STRING(100), allowNull: false },
      email: { type: DataTypes.STRING(254), allowNull: true },
      staffId: { type: DataTypes.STRING(20), allowNull: true },
      mobile: { type: DataTypes.STRING(16), allowNull: true },
      passwordHash: { type: asciiChar(60), allowNull: true },
      status: {
        type: DataTypes.ENUM(...USER_STATUSES),
        allowNull: false,
        defaultValue: 'active',
      },
      failedLoginCount: { type: DataTypes.TINYINT.UNSIGNED, allowNull: false, defaultValue: 0 },
      lockedUntil: { type: DataTypes.DATE, allowNull: true },
      lastLoginAt: { type: DataTypes.DATE, allowNull: true },
      passwordChangedAt: { type: DataTypes.DATE, allowNull: true },
    },
    {
      tableName: 'users',
      underscored: true,
      defaultScope: { attributes: { exclude: ['passwordHash'] } },
      // withPassword: every column (no default-scope exclusion). Not `include: ['passwordHash']`,
      // which adds the column a second time (duplicate select, MySQL error with an include).
      scopes: { withPassword: {} },
    },
  );

  // The only way services may find an account by what a person typed (login, forgot password,
  // invitation): filters on the generated school_key so MySQL uses uq_users_school_key_email /
  // uq_users_school_key_staff_id (a filter on school_id would scan the whole school). schoolKey is
  // the portal's school id, or 0 on the platform portal. Exactly one of email / staffId is given.
  // A regular function on purpose: `this` is the (possibly scoped) model, so
  // User.scope('withPassword').findByIdentifier(...) returns the password hash for the login check.
  User.findByIdentifier = function findByIdentifier(schoolKey, { email, staffId }, options = {}) {
    if (!Number.isInteger(schoolKey) || schoolKey < 0) throw new TypeError('schoolKey');
    if (Boolean(email) === Boolean(staffId)) throw new TypeError('email xor staffId');
    const column = email ? 'email' : 'staff_id';
    return this.findOne({
      ...options,
      where: sequelize.and(
        // Qualified with the model alias so a later `include` cannot make the columns ambiguous.
        sequelize.where(sequelize.col('User.school_key'), schoolKey),
        sequelize.where(sequelize.col(`User.${column}`), email ?? staffId),
      ),
    });
  };

  // The only way to give an account a role: user_roles.scope must equal the role's scope (and the
  // account's, enforced by the composite FKs), which the belongsToMany mixins below cannot set.
  // Throws when the role code is unknown (the INSERT ... SELECT would otherwise insert nothing).
  User.assignRole = async (userId, roleCode, { transaction } = {}) => {
    const [, affectedRows] = await sequelize.query(
      `INSERT INTO user_roles (user_id, role_id, scope)
       SELECT ?, r.id, r.scope FROM roles r WHERE r.code = ?`,
      { replacements: [userId, roleCode], transaction, type: QueryTypes.INSERT },
    );
    if (affectedRows !== 1) throw new Error(`assignRole: unknown role "${roleCode}"`);
  };

  User.associate = (models) => {
    User.belongsTo(models.School, { foreignKey: 'schoolId', as: 'school' });
    User.hasMany(models.UserRole, { foreignKey: 'userId', as: 'userRoles' });
    // Read-only (include: 'roles'). Never use user.addRole / setRoles: they omit scope and fail;
    // use User.assignRole.
    User.belongsToMany(models.Role, {
      through: models.UserRole,
      foreignKey: 'userId',
      otherKey: 'roleId',
      as: 'roles',
    });
    User.hasMany(models.SignInSession, { foreignKey: 'userId', as: 'signInSessions' });
    User.hasMany(models.LoginChallenge, { foreignKey: 'userId', as: 'loginChallenges' });
    User.hasMany(models.PasswordResetToken, { foreignKey: 'userId', as: 'passwordResetTokens' });
    User.hasMany(models.AuthEvent, { foreignKey: 'userId', as: 'authEvents' });
  };

  return User;
};
