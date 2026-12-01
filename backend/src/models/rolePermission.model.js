import { DataTypes } from 'sequelize';

// Table: role_permissions (migration 20261130120005). Insert/delete only: no updated_at.
export const defineRolePermission = (sequelize) => {
  const RolePermission = sequelize.define(
    'RolePermission',
    {
      roleId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
      permissionId: { type: DataTypes.INTEGER.UNSIGNED, allowNull: false, primaryKey: true },
    },
    { tableName: 'role_permissions', underscored: true, updatedAt: false },
  );

  RolePermission.associate = (models) => {
    RolePermission.belongsTo(models.Role, { foreignKey: 'roleId', as: 'role' });
    RolePermission.belongsTo(models.Permission, { foreignKey: 'permissionId', as: 'permission' });
  };

  return RolePermission;
};
