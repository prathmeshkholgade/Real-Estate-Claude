import { DataTypes } from 'sequelize';
import { ROLE_SCOPES } from '@real-estate/shared';

// Table: roles (migration 20261130120000). Global system roles, seeded (AUTH-BR-32).
export const defineRole = (sequelize) => {
  const Role = sequelize.define(
    'Role',
    {
      id: { type: DataTypes.INTEGER.UNSIGNED, autoIncrement: true, primaryKey: true },
      code: { type: DataTypes.STRING(40), allowNull: false },
      name: { type: DataTypes.STRING(60), allowNull: false },
      scope: {
        type: DataTypes.ENUM(...ROLE_SCOPES),
        allowNull: false,
        defaultValue: 'school',
      },
      isStaffRole: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      requiresTwoStep: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
      isSystem: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    { tableName: 'roles', underscored: true },
  );

  Role.associate = (models) => {
    Role.belongsToMany(models.Permission, {
      through: models.RolePermission,
      foreignKey: 'roleId',
      otherKey: 'permissionId',
      as: 'permissions',
    });
    Role.hasMany(models.UserRole, { foreignKey: 'roleId', as: 'userRoles' });
  };

  return Role;
};
