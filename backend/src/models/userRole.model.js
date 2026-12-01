import { DataTypes } from 'sequelize';

// Table: user_roles (migration 20261130120000). scope must equal both the account's scope and the
// role's scope (composite FKs, DEC-004): set it from the role when inserting. Insert/delete only.
export const defineUserRole = (sequelize) => {
  const UserRole = sequelize.define(
    'UserRole',
    {
      userId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
      roleId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
      scope: { type: DataTypes.ENUM('school', 'platform'), allowNull: false },
    },
    { tableName: 'user_roles', underscored: true, updatedAt: false },
  );

  UserRole.associate = (models) => {
    UserRole.belongsTo(models.User, { foreignKey: 'userId', as: 'user' });
    UserRole.belongsTo(models.Role, { foreignKey: 'roleId', as: 'role' });
  };

  return UserRole;
};
